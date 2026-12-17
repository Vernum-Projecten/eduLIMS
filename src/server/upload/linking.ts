// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Linking a stored upload (S4, S10, S14, #278): the team names the test the plate measures and
// marks its blanks, standards and samples; eduLIMS calculates each sample's concentration from
// those marks. The checks run first, then the marks, the test, the measurements and the
// activity-log row are written in one transaction, or nothing is.
import "@tanstack/react-start/server-only";
import { type Kysely, sql, type Transaction } from "kysely";
import { parseRequestId, parseSampleId } from "../../lib/lab-records.ts";
import { plateWells } from "../../lib/plate.ts";
import { parseLabId } from "../../lib/simulations.ts";
import { parseUploadId, type UploadId } from "../../lib/uploads.ts";
import { recordAudit } from "../audit/record.ts";
import type { DB } from "../db/schema.gen.ts";
import { assertStudent, logRecordsProbe } from "../lab-records/access.ts";
import { insertMeasurement } from "../results/measurements.ts";
import { logSecurityEvent } from "../security-log.ts";
import {
  findStudentLab,
  findWorkingStudentLab,
  type StudentLab,
} from "../simulations/student-access.ts";
import { checkCalibration } from "./calibration-check.ts";
import { toPlateWells } from "./gen5-layout.ts";
import {
  type CheckedWell,
  checkPlateLinks,
  DuplicateLabNumberError,
  ForeignSampleError,
  type WellLinkInput,
} from "./plate-links.ts";
import { loadUploadView } from "./reads.ts";
import {
  logUploadProbe,
  type OwnSample,
  recordUploadRefusal,
  refusedUpload,
  type UploadActor,
  type UploadOutcome,
  type UploadView,
} from "./uploads.ts";

/** What a student sends to link one upload: the plate's test and the wells the team marked. */
export interface LinkRequest {
  readonly labId: string;
  readonly uploadId: string;
  readonly testId: string;
  readonly wells: readonly WellLinkInput[];
}

/**
 * Thrown when the plate check finds a sample of another lab or a lab number twice in the
 * caller's own query: a defect, so the client gets a generic 500 and no detail (V16.5.1).
 */
export class UploadIntegrityError extends Error {
  override readonly name = "UploadIntegrityError";
  readonly kind = "upload_integrity";
}

/**
 * Returns the samples of the actor's own lab. The lab comes from the actor's `lab_members` row
 * in this same query, so a lab id from the client selects nothing of another lab (security
 * review of #372; V8.2.2).
 */
async function ownSamples(
  trx: Transaction<DB>,
  actorId: string,
  lab: StudentLab,
): Promise<OwnSample[]> {
  const rows = await trx
    .selectFrom("samples")
    .innerJoin("lab_members", (join) =>
      join
        .onRef("lab_members.lab_id", "=", "samples.lab_id")
        .onRef("lab_members.simulation_id", "=", "samples.simulation_id"),
    )
    .select([
      "samples.id",
      "lab_members.lab_id",
      "samples.lab_number",
      "samples.sample_number",
      "samples.request_id",
    ])
    .where("lab_members.user_id", "=", actorId)
    .where("lab_members.lab_id", "=", lab.labId)
    .orderBy("samples.id")
    .execute();
  return rows.map((row) => {
    const id = parseSampleId(row.id);
    const labId = parseLabId(row.lab_id);
    const requestId = parseRequestId(row.request_id);
    if (id === null || labId === null || requestId === null) {
      throw new Error("the database returned a malformed sample row");
    }
    return {
      id,
      labId,
      labNumber: row.lab_number,
      sampleNumber: row.sample_number,
      requestId,
    };
  });
}

/** Returns the stored wells of an upload as the plate check takes them. */
async function storedPlate(trx: Transaction<DB>, lab: StudentLab, uploadId: UploadId) {
  const rows = await trx
    .selectFrom("upload_wells")
    .select(["well", sql<string | null>`absorbance::text`.as("absorbance")])
    .where("upload_id", "=", uploadId)
    .where("lab_id", "=", lab.labId)
    .execute();
  const byWell = new Map(rows.map((row) => [row.well, row.absorbance]));
  const wells = toPlateWells(
    plateWells().map(({ well, row, column }) => {
      const text = byWell.get(well);
      if (text === undefined) throw new Error("a stored upload lacks a well");
      return {
        well,
        row,
        column,
        absorbance: text === null ? null : { text, value: Number(text) },
      };
    }),
  );
  if (wells === undefined) throw new Error("a stored upload is not a full plate");
  return { wells };
}

/** Returns the key that groups the wells one update writes: their role and its value. */
function markKey(well: CheckedWell): string | null {
  switch (well.mark?.role) {
    case undefined:
      return null;
    case "blank":
      return "blank";
    case "standard":
      return `standard ${well.mark.concentration}`;
    case "sample":
      return `sample ${well.mark.sample.id}`;
    default: {
      const unknown: never = well.mark;
      throw new RangeError(`unknown well role: ${String(unknown)}`);
    }
  }
}

/** Writes the wells' marks, one update per role and value, then links the upload with its test. */
async function storeMarks(
  trx: Transaction<DB>,
  actorId: string,
  lab: StudentLab,
  uploadId: UploadId,
  testId: string,
  wells: readonly CheckedWell[],
): Promise<void> {
  const groups = new Map<string, CheckedWell[]>();
  for (const well of wells) {
    const key = markKey(well);
    if (key !== null) groups.set(key, [...(groups.get(key) ?? []), well]);
  }
  for (const group of groups.values()) {
    const mark = group[0]?.mark;
    if (mark === undefined || mark === null) continue;
    await trx
      .updateTable("upload_wells")
      .set({
        role: mark.role,
        concentration: mark.role === "standard" ? mark.concentration : null,
        sample_id: mark.role === "sample" ? mark.sample.id : null,
      })
      .where("upload_id", "=", uploadId)
      .where("lab_id", "=", lab.labId)
      .where(
        "well",
        "in",
        group.map(({ well }) => well),
      )
      .execute();
  }
  await trx
    .updateTable("uploads")
    .set({ linked_at: sql`now()`, linked_by: actorId, test_id: testId })
    .where("id", "=", uploadId)
    .where("lab_id", "=", lab.labId)
    .execute();
}

/** Logs a defect of the plate check with ids only, and returns the generic error to throw. */
function integrityFailure(actorId: string, lab: StudentLab, error: Error): UploadIntegrityError {
  logSecurityEvent("error", "upload_integrity_fail", {
    outcome: "failure",
    actor_type: "user",
    actor_id: actorId,
    target_type: "lab",
    target_id: lab.labId,
    reason: error instanceof ForeignSampleError ? "foreign_sample" : "duplicate_lab_number",
  });
  return new UploadIntegrityError("the upload could not be linked");
}

/**
 * Links one upload of the student's own lab (S4, S14, #278): the wells the team marked as blanks,
 * standards and samples, and the one test the plate measures. eduLIMS fits the line through the
 * standards and turns the concentration of each sample inside their range into a measurement of
 * source `epoch_upload`; a sample outside the range gets none. All in one transaction with an
 * `upload_linked` row. The marks of an upload are set once (`already_linked`).
 *
 * Refused as a whole, with every item in error: a well or a mark the plate check refuses
 * (`plate_refused`), or a test that is no Epoch 2 upload test, a sample whose request lacks it,
 * no sample, no blank, fewer than two different standard concentrations, or standards that all
 * read the same (`calibration_refused`). A refusal stores nothing but its `upload_validation_fail`
 * row.
 *
 * @throws AuthError 403 without the app role student.
 * @throws UploadIntegrityError when the samples query returns a sample of another lab or a lab
 * number twice: a defect, logged with the user and lab ids.
 */
export async function linkGen5Upload(
  db: Kysely<DB>,
  actor: UploadActor,
  input: LinkRequest,
): Promise<UploadOutcome<UploadView>> {
  assertStudent(actor);
  const uploadId = parseUploadId(input.uploadId);
  if (parseLabId(input.labId) === null) {
    logRecordsProbe(actor.id, "lab", input.labId);
    return refusedUpload("not_found");
  }
  if (uploadId === null) {
    logUploadProbe(actor.id, input.uploadId);
    return refusedUpload("upload_not_found");
  }
  return db.transaction().execute(async (trx): Promise<UploadOutcome<UploadView>> => {
    const lab = await findWorkingStudentLab(trx, actor.id, input.labId);
    if (lab === null) {
      const member = await findStudentLab(trx, actor.id, input.labId);
      if (member === null) {
        logRecordsProbe(actor.id, "lab", input.labId);
        return refusedUpload("not_found");
      }
      await recordUploadRefusal(trx, actor, member, "not_running", uploadId);
      return refusedUpload("not_running");
    }
    const upload = await trx
      .selectFrom("uploads")
      .select("linked_at")
      .where("id", "=", uploadId)
      .where("lab_id", "=", lab.labId)
      .forUpdate()
      .executeTakeFirst();
    if (!upload) {
      logUploadProbe(actor.id, uploadId);
      return refusedUpload("upload_not_found");
    }
    if (upload.linked_at !== null) {
      await recordUploadRefusal(trx, actor, lab, "already_linked", uploadId);
      return refusedUpload("already_linked");
    }
    const samples = await ownSamples(trx, actor.id, lab);
    let checked: ReturnType<typeof checkPlateLinks>;
    try {
      checked = checkPlateLinks({
        labId: lab.labId,
        plate: await storedPlate(trx, lab, uploadId),
        links: input.wells,
        samples,
      });
    } catch (error) {
      if (error instanceof ForeignSampleError || error instanceof DuplicateLabNumberError) {
        throw integrityFailure(actor.id, lab, error);
      }
      throw error;
    }
    if (!checked.ok) {
      await recordUploadRefusal(trx, actor, lab, "plate_refused", uploadId);
      return { ok: false, error: "plate_refused", refusals: checked.refusals };
    }
    const calculated = await checkCalibration(trx, input.testId, checked.wells, samples);
    if (!calculated.ok) {
      await recordUploadRefusal(trx, actor, lab, "calibration_refused", uploadId);
      return { ok: false, error: "calibration_refused", refusals: calculated.refusals };
    }
    await storeMarks(trx, actor.id, lab, uploadId, input.testId, checked.wells);
    let stored = 0;
    for (const { sample, concentration } of calculated.samples) {
      // NOTE: #278; a sample outside the range of the standards gets no number.
      if (concentration === null) continue;
      const measurement = await insertMeasurement(trx, {
        labId: lab.labId,
        requestId: sample.requestId,
        testId: input.testId,
        sampleId: sample.id,
        value: concentration,
        source: "epoch_upload",
        recordedBy: actor.id,
        auditActor: { type: "user", id: actor.id },
        uploadId,
      });
      // NOTE: every precondition of `insertMeasurement` was checked above under the same locks,
      // so a refusal here is a defect; throwing rolls the marks and the measurements back.
      if (!measurement.ok) throw new Error(`a calculated result was refused: ${measurement.error}`);
      stored += 1;
    }
    await recordAudit(trx, {
      action: "upload_linked",
      actor: { type: "user", id: actor.id },
      outcome: "success",
      target: { type: "upload", id: uploadId },
      metadata: {
        simulation_id: lab.simulationId,
        lab_id: lab.labId,
        count: stored,
      },
    });
    return { ok: true, value: await loadUploadView(trx, lab.labId, uploadId) };
  });
}
