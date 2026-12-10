// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Plans a lab's measurements and releases in the demo work (#383): measurements by hand, some
// requested tests measured more than once, each release after its measurement with the tolerance
// in force at that moment (S13, S15), and the state of its write to FerroEHR as eduLIMS keeps it.
// The values are the invented correct value with a lab's bias and some noise (Q-PRIV-4).
import { demoUuid } from "./simulations.ts";
import { after, type LabContext, memberAt } from "./work-context.ts";
import { DEMO_DECIMALS, DEMO_FORMS } from "./work-forms.ts";
import type {
  DemoWork,
  PlannedMeasurement,
  PlannedRecordWrite,
  PlannedRequest,
  PlannedTolerance,
} from "./work-types.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** How far a requested test got in the plan (`docs/lims-workflow.md`). */
export type PlannedState = "requested" | "measured" | "released";

/** How many requested tests of a running simulation's lab are released and measured only. */
export const RUNNING_RELEASED = 6;
export const RUNNING_MEASURED_ONLY = 2;

/**
 * Returns the state of the `index`-th requested test of a lab: everything released in a finished
 * simulation; in a running one the first {@link RUNNING_RELEASED} (one more per lab after the
 * first), then {@link RUNNING_MEASURED_ONLY} measured, and the rest only requested.
 */
export function plannedState(index: number, labIndex: number, finished: boolean): PlannedState {
  if (finished) return "released";
  const released = RUNNING_RELEASED + labIndex;
  if (index < released) return "released";
  return index < released + RUNNING_MEASURED_ONLY ? "measured" : "requested";
}

/** Returns how many times the `index`-th requested test is measured: a few more than once. */
export function measurementCount(index: number, state: PlannedState): number {
  if (state === "requested") return 0;
  if (index === 3) return 3;
  return index % 4 === 1 ? 2 : 1;
}

/** Returns the tolerance of `testId` in force at `at`: the newest row set by then (S13). */
export function toleranceAt(
  tolerances: readonly PlannedTolerance[],
  testId: string,
  at: Date,
): PlannedTolerance | undefined {
  let found: PlannedTolerance | undefined;
  for (const row of tolerances) {
    if (row.testId !== testId || row.at > at) continue;
    if (found === undefined || row.at >= found.at) found = row;
  }
  return found;
}

/** What {@link planLabResults} needs besides the lab: its records and the simulation's facts. */
export interface LabResultsInput {
  requests: readonly PlannedRequest[];
  tolerances: readonly PlannedTolerance[];
  /** The simulation's shift of the correct values. */
  factor: number;
  /** When the simulation finished, or `null` while it runs. */
  finished: Date | null;
}

/** Plans the measurements and releases of one lab's requested tests. */
export function planLabResults(context: LabContext, input: LabResultsInput, work: DemoWork): void {
  const { random, simulation, lab, labIndex } = context;
  // NOTE: #383, Q-PRIV-4; each lab measures a little high or low, so the labs differ.
  const bias = random.int(-5, 5) / 100;
  let index = 0;
  input.requests.forEach((request, formIndex) => {
    const form = DEMO_FORMS[formIndex];
    if (form === undefined) throw new Error("a demo request has no form");
    form.tests.forEach((analyte, testIndex) => {
      const testId = context.tests[analyte];
      const state = plannedState(index, labIndex, input.finished !== null);
      const base = form.base[analyte];
      if (base === undefined) throw new Error(`form ${form.sampleNumber} has no ${analyte} value`);
      const correct = Number((base * input.factor).toFixed(DEMO_DECIMALS[analyte]));
      const measurements: PlannedMeasurement[] = [];
      let at = after(request.enteredAt, 10 * MINUTE + testIndex * 3 * MINUTE);
      for (let n = 0; n < measurementCount(index, state); n += 1) {
        at = after(at, (n === 0 ? 0 : 6 * MINUTE) + random.int(0, 120) * SECOND);
        const noise = random.int(-3, 3) / 100;
        measurements.push({
          id: demoUuid(random),
          simulationId: simulation.id,
          labId: lab.id,
          requestId: request.id,
          testId,
          sampleId: request.sample.id,
          value: (correct * (1 + bias + noise)).toFixed(DEMO_DECIMALS[analyte]),
          by: memberAt(lab, index + n),
          at,
        });
      }
      work.measurements.push(...measurements);
      const released = measurements.at(-1);
      if (state === "released" && released !== undefined) {
        const releasedAt = after(released.at, 3 * MINUTE + random.int(0, 180) * SECOND);
        const tolerance = toleranceAt(input.tolerances, testId, releasedAt);
        if (tolerance === undefined) throw new Error("a demo release has no tolerance in force");
        work.releases.push({
          requestId: request.id,
          testId,
          measurementId: released.id,
          toleranceId: tolerance.id,
          by: memberAt(lab, index + 1),
          at: releasedAt,
          record: request.kind === "patient" ? recordWrite(context, releasedAt) : null,
        });
      }
      index += 1;
    });
  });
}

/**
 * Returns a written write with a made-up version id (#148).
 *
 * Every seeded write is `written`: a pending one would send the app's retry schedule at the dev
 * FerroEHR with an EHR id it does not hold (owner, 2026-12-10, #383).
 */
function recordWrite(context: LabContext, releasedAt: Date): PlannedRecordWrite {
  return {
    state: "written",
    versionUid: `${demoUuid(context.random)}::demo.ferroehr.example::1`,
    writtenAt: after(releasedAt, 40 * SECOND),
  };
}
