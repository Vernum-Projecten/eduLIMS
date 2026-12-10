// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Putting failed result writes back to pending (#442), on a real database: a failed write is due
// at once with its failure time cleared and one activity-log row of ids; any other write is left
// as it is. The host CLI command around it: command.test.ts. Values are invented (Q-PRIV-4).
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import type { DB } from "../db/schema.gen.ts";
import { createTestDb } from "../db/test-db.ts";
import { auditRows } from "../simulations/test-helpers.ts";
import { runPendingResultWrites } from "./ehr-write.ts";
import { requeueFailedWrites } from "./requeue.ts";
import { analyserDeps, ferroEhr, released } from "./test-ehr-write.ts";
import { resultsWorld } from "./test-helpers.ts";

let db: Kysely<DB> | undefined;

afterEach(async () => {
  await db?.destroy();
  db = undefined;
});

async function open() {
  const database = await createTestDb();
  db = database;
  return { database, w: await resultsWorld(database) };
}

/** Ends the write of `measurementId` failed, as a 422 would. */
async function fail(database: Kysely<DB>, measurementId: string) {
  await sql`update result_ehr_writes set state = 'failed', attempts = 1,
      last_error = 'openehr:refused:422', failed_at = now(), next_attempt_at = now() + interval '1 hour'
      where measurement_id = ${measurementId}`.execute(database);
}

function row(database: Kysely<DB>, measurementId: string) {
  return database
    .selectFrom("result_ehr_writes")
    .select([
      "state",
      "attempts",
      "last_error",
      "failed_at",
      sql<boolean>`next_attempt_at = now()`.as("due_now"),
    ])
    .where("measurement_id", "=", measurementId)
    .executeTakeFirstOrThrow();
}

describe("requeueFailedWrites (#442)", () => {
  it("puts a failed write back to pending, due now, with one activity-log row of ids", async () => {
    const { database, w } = await open();
    const id = await released(database, w);
    await fail(database, id);
    expect(await requeueFailedWrites(database, { measurementId: id })).toEqual({
      kind: "requeued",
      count: 1,
    });
    expect(await row(database, id)).toEqual({
      state: "pending",
      attempts: 1,
      last_error: "openehr:refused:422",
      failed_at: null,
      due_now: true,
    });
    expect(await auditRows(database, "lab_result_record_requeued")).toEqual([
      {
        actor_id: null,
        outcome: "success",
        target_type: "lab",
        target_id: w.labId,
        reason_code: null,
        metadata: {
          simulation_id: w.simulationId,
          measurement_id: id,
          lab_request_id: w.requestId,
          test_id: w.hba1c,
        },
      },
    ]);
    const { client } = ferroEhr();
    expect(await runPendingResultWrites(analyserDeps(database, client))).toEqual({
      written: 1,
      pending: 0,
      failed: 0,
    });
  });

  it("leaves a pending and a written write as they are, and logs nothing", async () => {
    const { database, w } = await open();
    const pending = await released(database, w);
    const before = await row(database, pending);
    expect(await requeueFailedWrites(database, { measurementId: pending })).toEqual({
      kind: "not_failed",
    });
    expect(await row(database, pending)).toEqual(before);
    await sql`update result_ehr_writes set state = 'written', version_uid = 'v::x::1',
        written_at = now() where measurement_id = ${pending}`.execute(database);
    expect(await requeueFailedWrites(database, { measurementId: pending })).toEqual({
      kind: "not_failed",
    });
    expect((await row(database, pending)).state).toBe("written");
    expect(await auditRows(database, "lab_result_record_requeued")).toEqual([]);
  });

  it("answers not_found for a measurement with no write", async () => {
    const { database } = await open();
    expect(
      await requeueFailedWrites(database, {
        measurementId: "01a1f79f-e2e6-713c-878c-1f1b2f8278c6",
      }),
    ).toEqual({ kind: "not_found" });
  });

  it("requeues every failed write with --all-failed, and only those", async () => {
    const { database, w } = await open();
    const first = await released(database, w);
    await fail(database, first);
    expect(await requeueFailedWrites(database, { allFailed: true })).toEqual({
      kind: "requeued",
      count: 1,
    });
    expect((await row(database, first)).state).toBe("pending");
    expect(await requeueFailedWrites(database, { allFailed: true })).toEqual({
      kind: "requeued",
      count: 0,
    });
    expect(await auditRows(database, "lab_result_record_requeued")).toHaveLength(1);
  });
});
