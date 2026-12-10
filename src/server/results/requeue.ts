// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Puts failed result writes back to pending (#442): the operator's recovery after a fix of the
// mapping or the configuration that made FerroEHR refuse them. The retry schedule takes each one
// within a minute. Relative imports and no server-only marker: the host CLI loads this in plain
// Node.
import { type Kysely, sql } from "kysely";
import { recordAudit } from "../audit/record.ts";
import type { DB } from "../db/schema.gen.ts";

/** Which failed writes to requeue: one by its measurement id, or every failed one. */
export type RequeueTarget = { measurementId: string } | { allFailed: true };

/** The outcome of a requeue of one measurement's write. */
export type RequeueOutcome =
  | { kind: "requeued"; count: number }
  | { kind: "not_failed" }
  | { kind: "not_found" };

interface RequeuedWrite {
  measurementId: string;
  labId: string;
  simulationId: string;
  requestId: string;
  testId: string;
}

/**
 * Sets each targeted failed write back to `pending`, due at once, with its failure time cleared;
 * its attempts and last error code stay. Writes one `lab_result_record_requeued` activity-log row
 * per write in the same transaction, as the system, with ids only. A write that is not failed is
 * left as it is.
 */
export async function requeueFailedWrites(
  db: Kysely<DB>,
  target: RequeueTarget,
): Promise<RequeueOutcome> {
  const one = "measurementId" in target ? target.measurementId : null;
  const requeued = await db.transaction().execute(async (trx) => {
    const only = one === null ? sql`` : sql`and w.measurement_id = ${one}`;
    const rows = await sql<RequeuedWrite>`
      update result_ehr_writes w
      set state = 'pending', failed_at = null, next_attempt_at = now()
      from measurements m
      where w.state = 'failed' and m.id = w.measurement_id ${only}
      returning w.measurement_id::text as "measurementId", m.lab_id::text as "labId",
        m.simulation_id::text as "simulationId", m.request_id::text as "requestId",
        m.test_id::text as "testId"`.execute(trx);
    // NOTE: reliability.md "Determinism"; the rows are logged in a stable order.
    const sorted = rows.rows.toSorted((a, b) => a.measurementId.localeCompare(b.measurementId));
    for (const row of sorted) {
      await recordAudit(trx, {
        action: "lab_result_record_requeued",
        actor: { type: "system" },
        outcome: "success",
        target: { type: "lab", id: row.labId },
        metadata: {
          simulation_id: row.simulationId,
          measurement_id: row.measurementId,
          lab_request_id: row.requestId,
          test_id: row.testId,
        },
      });
    }
    return sorted.length;
  });
  if (requeued > 0 || one === null) return { kind: "requeued", count: requeued };
  const exists = await db
    .selectFrom("result_ehr_writes")
    .select("measurement_id")
    .where("measurement_id", "=", one)
    .executeTakeFirst();
  return exists ? { kind: "not_failed" } : { kind: "not_found" };
}
