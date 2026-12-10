// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The rows of the demo work (#383) as the plan produces them and the writer stores them: ids
// fixed per seed, every time an instant the plan chose, decimals as text. Relative imports only.
import type { LimitKind } from "../../../lib/correct-values.ts";
import type { RequestKind } from "../../../lib/lab-records.ts";
import type { AuditEvent } from "../../audit/events.ts";
import type { CorrectionChange } from "../../lab-records/corrections.ts";

/** A correct value of a simulation (D10), keyed by sample number and test. */
export interface PlannedCorrectValue {
  id: string;
  simulationId: string;
  testId: string;
  sampleNumber: string;
  value: string;
  by: string;
  at: Date;
}

/** The accuracy limits of one test in a simulation (D13). */
export interface PlannedLimit {
  simulationId: string;
  testId: string;
  kind: LimitKind;
  yellow: string;
  red: string;
  by: string;
  at: Date;
}

/** One row of a lab's tolerance history (S13). */
export interface PlannedTolerance {
  id: string;
  simulationId: string;
  labId: string;
  testId: string;
  lower: string;
  upper: string;
  by: string;
  at: Date;
}

/** A fictional patient a lab registered from a form (S11). */
export interface PlannedPatient {
  id: string;
  simulationId: string;
  labId: string;
  name: string;
  dateOfBirth: string;
  sex: "female" | "male";
  identifier: string;
  /** A made-up EHR id: the seed writes nothing to FerroEHR. */
  ehrId: string;
  by: string;
  at: Date;
  /** The last change, the time of registration when none followed. */
  updatedAt: Date;
}

/** A request a lab entered from a form (S12, S16), with its samples and tests. */
export interface PlannedRequest {
  id: string;
  simulationId: string;
  labId: string;
  kind: RequestKind;
  patientId: string | null;
  requester: string | null;
  phoneThrough: boolean;
  remarks: string | null;
  by: string;
  enteredAt: Date;
  updatedBy: string;
  updatedAt: Date;
  testIds: string[];
  notOffered: string[];
  sample: {
    id: string;
    sampleNumber: string;
    material: string;
    labNumber: string;
  };
}

/** One measurement entered by hand (S14). */
export interface PlannedMeasurement {
  id: string;
  simulationId: string;
  labId: string;
  requestId: string;
  testId: string;
  sampleId: string;
  value: string;
  by: string;
  at: Date;
}

/** The release of one measurement as the result of its requested test (S15). */
export interface PlannedRelease {
  requestId: string;
  testId: string;
  measurementId: string;
  toleranceId: string;
  by: string;
  at: Date;
  /** The write to the patient's record; `null` for a control request (S16). */
  record: PlannedRecordWrite | null;
}

/** The state of a release's write to FerroEHR, kept in eduLIMS only (#148). */
export type PlannedRecordWrite =
  | { state: "pending" }
  | { state: "written"; versionUid: string; writtenAt: Date };

/** One row of the correction log (S11, S12). */
export interface PlannedCorrection {
  id: string;
  simulationId: string;
  labId: string;
  target: { kind: "patient"; patientId: string } | { kind: "request"; requestId: string };
  by: string;
  at: Date;
  changes: CorrectionChange[];
}

/** Everything the demo work of the dev-account simulations adds. */
export interface DemoWork {
  correctValues: PlannedCorrectValue[];
  limits: PlannedLimit[];
  tolerances: PlannedTolerance[];
  patients: PlannedPatient[];
  requests: PlannedRequest[];
  measurements: PlannedMeasurement[];
  releases: PlannedRelease[];
  corrections: PlannedCorrection[];
  activity: AuditEvent[];
}

/** Returns an empty {@link DemoWork}, for the plan to fill. */
export function emptyWork(): DemoWork {
  return {
    correctValues: [],
    limits: [],
    tolerances: [],
    patients: [],
    requests: [],
    measurements: [],
    releases: [],
    corrections: [],
    activity: [],
  };
}
