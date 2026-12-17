// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The demo route of an Afinion 2 result into eduLIMS (S5): one HL7 v2.4 ORU^R01 from the host's
// MLLP receiver (scripts/dev/afinion-listener.py) becomes a measurement of the requested test.
// TODO(#160): the FerroBRIDGE route replaces this direct path.
import type { Kysely } from "kysely";
import { isLabNumber } from "../../lib/lab-number.ts";
import type { DB } from "../db/schema.gen.ts";
import { insertMeasurement } from "./measurements.ts";

/** One OBX of an Afinion 2 result: the analyte of OBX-3 and the value of OBX-5. */
export interface AfinionObservation {
  analyte: string;
  value: string;
}

/** The parts of an ORU^R01 the demo route reads (Afinion 2 HL7 Connectivity Protocol v4.0, §3). */
export interface AfinionOru {
  /** MSH-11: `P` for a patient result, `Q` for quality control. */
  processingId: string;
  /** The entered patient ID: PID-3, or PV1-19 when PID-3 is empty (protocol §3.5, §3.6). */
  patientId: string | null;
  observations: AfinionObservation[];
}

/** The outcome of one OBX: stored with its measurement id, or skipped with a reason code. */
export type AfinionObservationOutcome =
  | { analyte: string; outcome: "stored"; measurementId: string }
  | { analyte: string; outcome: "skipped"; reason: string };

/** The outcome of one message. */
export type AfinionIngestOutcome =
  | {
      kind: "ignored";
      reason: "not_oru" | "quality_control" | "no_patient_id" | "unknown_lab_number";
    }
  | {
      kind: "ingested";
      labId: string;
      requestId: string;
      observations: AfinionObservationOutcome[];
    };

/** Returns field `index` of a segment split on `|`, MSH counted from MSH-1 as HL7 does. */
function fieldOf(segment: readonly string[], index: number): string {
  const offset = segment[0] === "MSH" ? 1 : 0;
  return segment[index - offset] ?? "";
}

/** Returns the first component of a field. */
function firstComponent(value: string): string {
  return (value.split("^")[0] ?? "").trim();
}

/** Parses the segments of an Afinion 2 ORU^R01, or returns `null` for another message. */
export function parseAfinionOru(message: string): AfinionOru | null {
  const segments = message
    .split(/\r\n|\r|\n/)
    .filter((line) => line.length > 0)
    .map((line) => line.split("|"));
  const msh = segments.find((segment) => segment[0] === "MSH");
  if (!msh || !fieldOf(msh, 9).startsWith("ORU")) return null;
  const pid = segments.find((segment) => segment[0] === "PID");
  const pv1 = segments.find((segment) => segment[0] === "PV1");
  const fromPid = pid ? firstComponent(fieldOf(pid, 3)) : "";
  const fromPv1 = pv1 ? firstComponent(fieldOf(pv1, 19)) : "";
  const patientId = fromPid || fromPv1 || null;
  const observations = segments
    .filter((segment) => segment[0] === "OBX")
    .map((segment) => ({
      analyte: firstComponent(fieldOf(segment, 3)),
      value: fieldOf(segment, 5).trim(),
    }))
    .filter((observation) => observation.analyte.length > 0);
  return { processingId: firstComponent(fieldOf(msh, 11)), patientId, observations };
}

/**
 * Stores each OBX of an Afinion 2 patient result as a measurement of the sample whose lab number
 * the team entered as the patient ID (maintainer on #270), through {@link insertMeasurement}, so
 * the same checks as for every other route apply. A value outside the range (`<`, `>`) or no value
 * (`---`) is skipped: a measurement holds a number.
 */
export async function ingestAfinionMessage(
  db: Kysely<DB>,
  message: string,
): Promise<AfinionIngestOutcome> {
  const oru = parseAfinionOru(message);
  if (!oru) return { kind: "ignored", reason: "not_oru" };
  if (oru.processingId !== "P") return { kind: "ignored", reason: "quality_control" };
  const labNumber = oru.patientId?.replace(/\s/g, "") ?? "";
  if (labNumber === "") return { kind: "ignored", reason: "no_patient_id" };
  if (!isLabNumber(labNumber)) return { kind: "ignored", reason: "unknown_lab_number" };
  const sample = await db
    .selectFrom("samples")
    .select(["id", "request_id", "lab_id"])
    .where("lab_number", "=", labNumber)
    .executeTakeFirst();
  if (!sample) return { kind: "ignored", reason: "unknown_lab_number" };
  const observations: AfinionObservationOutcome[] = [];
  for (const observation of oru.observations) {
    observations.push(await ingestObservation(db, sample, observation));
  }
  return { kind: "ingested", labId: sample.lab_id, requestId: sample.request_id, observations };
}

async function ingestObservation(
  db: Kysely<DB>,
  sample: { id: string; request_id: string; lab_id: string },
  observation: AfinionObservation,
): Promise<AfinionObservationOutcome> {
  const { analyte } = observation;
  const test = await db
    .selectFrom("request_tests")
    .innerJoin("catalogue_tests", "catalogue_tests.id", "request_tests.test_id")
    .select("catalogue_tests.id")
    .where("request_tests.request_id", "=", sample.request_id)
    .where("catalogue_tests.source", "=", "afinion")
    .where((eb) =>
      eb(eb.fn("lower", ["catalogue_tests.afinion_analyte"]), "=", analyte.toLowerCase()),
    )
    .executeTakeFirst();
  if (!test) return { analyte, outcome: "skipped", reason: "not_requested" };
  if (!/^\d+(\.\d+)?$/.test(observation.value)) {
    return { analyte, outcome: "skipped", reason: "no_number" };
  }
  const stored = await db.transaction().execute((trx) =>
    insertMeasurement(trx, {
      labId: sample.lab_id,
      requestId: sample.request_id,
      testId: test.id,
      sampleId: sample.id,
      value: observation.value,
      source: "afinion",
      recordedBy: null,
      auditActor: { type: "system" },
    }),
  );
  return stored.ok
    ? { analyte, outcome: "stored", measurementId: stored.value.measurementId }
    : { analyte, outcome: "skipped", reason: stored.error };
}
