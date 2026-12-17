// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The calculation of a marked plate on the server (S4, #278): the test must be an Epoch 2 upload
// test that every marked sample's request names, and the line comes from `calibrate`, the same
// function the screen runs. The values the screen showed are never trusted: they are calculated
// again here from the stored plate and the marks.
import "@tanstack/react-start/server-only";
import type { Transaction } from "kysely";
import { type Calibration, calibrate } from "../../lib/calibration.ts";
import type { SampleId } from "../../lib/lab-records.ts";
import type { WellId } from "../../lib/plate.ts";
import type { UploadCalibrationRefusal } from "../../lib/uploads.ts";
import type { DB } from "../db/schema.gen.ts";
import type { CheckedWell } from "./plate-links.ts";
import type { OwnSample } from "./uploads.ts";

/** One sample of the plate with the concentration the line gave it, or none outside the range. */
export interface CalculatedSample {
  readonly sample: OwnSample;
  readonly concentration: string | null;
}

/** The outcome of {@link checkCalibration}. */
export type CalibrationCheck =
  | {
      readonly ok: true;
      readonly calibration: Calibration<WellId, SampleId>;
      readonly samples: readonly CalculatedSample[];
    }
  | {
      readonly ok: false;
      readonly refusals: readonly [UploadCalibrationRefusal, ...UploadCalibrationRefusal[]];
    };

/** Returns the absorbance of a marked well; a marked overflow never passes the plate check. */
function markedValue(well: CheckedWell): string {
  if (well.absorbance === null) throw new Error("a marked well holds no value");
  return well.absorbance;
}

/** Returns the marked samples in the order of their first well, each with its wells' values. */
function sampleGroups(
  wells: readonly CheckedWell[],
  samples: readonly OwnSample[],
): { readonly sample: OwnSample; readonly absorbances: string[] }[] {
  const byId = new Map(samples.map((sample) => [sample.id, sample]));
  const groups = new Map<SampleId, { sample: OwnSample; absorbances: string[] }>();
  for (const well of wells) {
    if (well.mark?.role !== "sample") continue;
    const sample = byId.get(well.mark.sample.id);
    if (sample === undefined) throw new Error("a marked sample is not of the lab");
    const group = groups.get(sample.id) ?? { sample, absorbances: [] };
    group.absorbances.push(markedValue(well));
    groups.set(sample.id, group);
  }
  return [...groups.values()];
}

/**
 * Checks the test of a marked plate and calculates the concentration of each marked sample (S4,
 * #278). Refused alone when the test is no Epoch 2 upload test; otherwise with every sample whose
 * request lacks the test, no sample at all, and why no line can be drawn, together.
 */
export async function checkCalibration(
  trx: Transaction<DB>,
  testId: string,
  wells: readonly CheckedWell[],
  samples: readonly OwnSample[],
): Promise<CalibrationCheck> {
  const test = await trx
    .selectFrom("catalogue_tests")
    .select("id")
    .where("id", "=", testId)
    .where("source", "=", "epoch_upload")
    .executeTakeFirst();
  if (!test) return { ok: false, refusals: [{ code: "test_not_upload" }] };
  const groups = sampleGroups(wells, samples);
  const requestIds = [...new Set(groups.map(({ sample }) => sample.requestId))];
  const requested = new Set(
    requestIds.length === 0
      ? []
      : (
          await trx
            .selectFrom("request_tests")
            .select("request_id")
            .where("request_id", "in", requestIds)
            .where("test_id", "=", testId)
            .execute()
        ).map((row) => row.request_id),
  );
  const refusals: UploadCalibrationRefusal[] = groups
    .filter(({ sample }) => !requested.has(sample.requestId))
    .map(({ sample }) => ({ code: "test_not_requested", labNumber: sample.labNumber }));
  if (groups.length === 0) refusals.push({ code: "no_samples" });
  const result = calibrate<WellId, SampleId>({
    blanks: wells.filter((well) => well.mark?.role === "blank").map(markedValue),
    standards: wells.flatMap((well) =>
      well.mark?.role === "standard"
        ? [
            {
              well: well.well,
              concentration: well.mark.concentration,
              absorbance: markedValue(well),
            },
          ]
        : [],
    ),
    samples: groups.map(({ sample, absorbances }) => ({ key: sample.id, absorbances })),
  });
  if (!result.ok) refusals.push({ code: result.error });
  const [first, ...rest] = refusals;
  if (first !== undefined) return { ok: false, refusals: [first, ...rest] };
  if (!result.ok) throw new Error("a refused calibration has no refusal");
  const bySample = new Map(result.calibration.samples.map((s) => [s.key, s.concentration]));
  return {
    ok: true,
    calibration: result.calibration,
    samples: groups.map(({ sample }) => ({
      sample,
      concentration: bySample.get(sample.id) ?? null,
    })),
  };
}
