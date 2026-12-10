// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The outcome of a failed attempt at a result write (#148, #382, #442): counted with its pause
// when a retry can still land it, or ended `failed` with an activity-log row when none can.
import "@tanstack/react-start/server-only";
import type { Kysely } from "kysely";
import type { MeasurementId } from "../../lib/results.ts";
import { recordAudit } from "../audit/record.ts";
import type { DB } from "../db/schema.gen.ts";
import type { LabResultWriteError } from "../openehr/lab-result-writer.ts";
import { failureCause, logSecurityEvent } from "../security-log.ts";
import type { FailureClass } from "./ehr-write-failure.ts";
import { type ResultWriteLease, recordFailure, recordFinalFailure } from "./ehr-write-lease.ts";

/**
 * Ends the write `failed` under `lease` with its activity-log row in one transaction, and logs
 * `ferroehr_result_failed_final` with ids and codes only. Returns `false` when the lease was lost
 * or the failure needs more attempts first, so the caller records a transient one.
 */
async function endFailed(
  db: Kysely<DB>,
  measurementId: MeasurementId,
  lease: ResultWriteLease,
  code: string,
  failure: Extract<FailureClass, { class: "permanent" }>,
): Promise<boolean> {
  const ended = await db.transaction().execute(async (trx) => {
    const ids = await recordFinalFailure(trx, measurementId, lease, code, failure.afterAttempts);
    if (ids === null) return false;
    // NOTE: #442, B4; the administrators see the final failure with ids and codes only.
    await recordAudit(trx, {
      action: "lab_result_record_failed",
      actor: { type: "system" },
      outcome: "failure",
      target: { type: "lab", id: ids.labId },
      reason: failure.reason,
      metadata: {
        simulation_id: ids.simulationId,
        measurement_id: measurementId,
        lab_request_id: ids.requestId,
        test_id: ids.testId,
        ...(failure.httpStatus === undefined ? {} : { http_status: failure.httpStatus }),
        ...(failure.problemCode === undefined ? {} : { openehr_code: failure.problemCode }),
      },
    });
    return true;
  });
  if (ended) {
    logSecurityEvent("error", "ferroehr_result_failed_final", {
      outcome: "failure",
      target_type: "measurement",
      target_id: measurementId,
      reason: code,
      status: failure.httpStatus,
    });
  }
  return ended;
}

/** A failed attempt: the code `last_error` stores, its class, and the error behind it. */
export interface AttemptFailure {
  code: string;
  failure: FailureClass;
  error?: LabResultWriteError | undefined;
}

/**
 * Records a failed attempt under `lease`. A permanent failure ends the row `failed`
 * ({@link endFailed}) and returns `failed`. A transient one, or a permanent one that needs more
 * attempts, is counted with its pause, logged with ids only when its error code changed, and
 * returns `pending`.
 */
export async function failed(
  db: Kysely<DB>,
  measurementId: MeasurementId,
  lease: ResultWriteLease,
  { code, failure, error }: AttemptFailure,
): Promise<"pending" | "failed"> {
  if (failure.class === "permanent" && (await endFailed(db, measurementId, lease, code, failure))) {
    return "failed";
  }
  if ((await recordFailure(db, measurementId, lease, code)) !== "changed") return "pending";
  const cause = error?.kind === "openehr" && "cause" in error.error ? error.error.cause : undefined;
  logSecurityEvent("error", "ferroehr_result_pending", {
    outcome: "failure",
    target_type: "measurement",
    target_id: measurementId,
    reason: code,
    cause: cause === undefined ? undefined : failureCause(cause),
  });
  return "pending";
}
