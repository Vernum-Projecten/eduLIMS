// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Migration 0031_result_ehr_write_failed (#442, Q-REL-1): a result write may end `failed`, and
// then only with its error code and its time; a pending or written write has no failure time;
// `down` turns a failed write back into a pending one.
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { withCheckDigit } from "../../lib/lab-number.ts";
import { createMigrator } from "./index.ts";
import type { DB } from "./schema.gen.ts";
import { createTestDb } from "./test-db.ts";

let db: Kysely<DB> | undefined;

afterEach(async () => {
  await db?.destroy();
  db = undefined;
});

/** Inserts a pending result write for a new manual measurement and returns its id. */
async function pendingWrite(database: Kysely<DB>): Promise<string> {
  const one = async (query: ReturnType<typeof sql<{ id: string }>>) =>
    (await query.execute(database)).rows[0]?.id ?? "";
  const simulationId = await one(sql<{ id: string }>`
      insert into simulations (name) values ('Migration run') returning id`);
  const labId = await one(sql<{ id: string }>`insert into labs (simulation_id, name)
      values (${simulationId}, 'Migration lab') returning id`);
  const testId = await one(sql<{ id: string }>`insert into catalogue_tests
      (name, unit, material, source) values ('Migration test', 'mmol/L', 'plasma', 'manual')
      returning id`);
  const requestId = await one(sql<{ id: string }>`insert into requests
      (simulation_id, lab_id, kind) values (${simulationId}, ${labId}, 'control') returning id`);
  const sampleId = await one(sql<{ id: string }>`insert into samples
      (simulation_id, lab_id, request_id, sample_number, material, lab_number)
      values (${simulationId}, ${labId}, ${requestId}, 'QC-1', 'control',
        ${withCheckDigit("123456789")}) returning id`);
  await sql`insert into request_tests (request_id, test_id) values (${requestId}, ${testId})`.execute(
    database,
  );
  const measurementId = await one(sql<{ id: string }>`insert into measurements
      (simulation_id, lab_id, request_id, test_id, sample_id, value, source)
      values (${simulationId}, ${labId}, ${requestId}, ${testId}, ${sampleId}, 5.5, 'manual')
      returning id`);
  await sql`insert into result_ehr_writes (measurement_id, contribution_uid)
      values (${measurementId}, uuidv7())`.execute(database);
  return measurementId;
}

describe("0031_result_ehr_write_failed", () => {
  it("keeps the failed state, its code and its time together (#442)", async () => {
    const database = await createTestDb();
    db = database;
    await pendingWrite(database);
    const inSavepoint = (query: ReturnType<typeof sql>) =>
      database.transaction().execute((trx) => query.execute(trx));
    await expect(
      inSavepoint(sql`update result_ehr_writes set state = 'failed', last_error = 'uid_conflict'`),
    ).rejects.toThrow(/result_ehr_writes_failed/);
    await expect(
      inSavepoint(sql`update result_ehr_writes set state = 'failed', failed_at = now()`),
    ).rejects.toThrow(/result_ehr_writes_failed/);
    await expect(inSavepoint(sql`update result_ehr_writes set failed_at = now()`)).rejects.toThrow(
      /result_ehr_writes_failed/,
    );
    await expect(
      inSavepoint(sql`update result_ehr_writes set state = 'failed', last_error = 'uid_conflict',
          failed_at = now(), lease_id = uuidv7()`),
    ).rejects.toThrow(/result_ehr_writes_lease/);
    await expect(inSavepoint(sql`update result_ehr_writes set state = 'lost'`)).rejects.toThrow(
      /result_ehr_writes_state/,
    );
    await sql`update result_ehr_writes set state = 'failed', last_error = 'uid_conflict',
        failed_at = now()`.execute(database);
    const row = await database
      .selectFrom("result_ehr_writes")
      .select(["state", "last_error"])
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ state: "failed", last_error: "uid_conflict" });
  });

  it("reverts a failed write to pending, and migrates up again", async () => {
    const database = await createTestDb();
    db = database;
    await pendingWrite(database);
    await sql`update result_ehr_writes set state = 'failed', last_error = 'uid_conflict',
        failed_at = now()`.execute(database);
    const down = await createMigrator(database).migrateTo("0030_one_running_simulation");
    expect(down.results?.map((r) => [r.migrationName, r.status])).toEqual([
      ["0034_plate_calibration", "Success"],
      ["0033_epoch_always_calculated", "Success"],
      ["0032_upload_well_overflow", "Success"],
      ["0031_result_ehr_write_failed", "Success"],
    ]);
    const reverted = await sql<{ state: string; last_error: string | null }>`
        select state, last_error from result_ehr_writes`.execute(database);
    expect(reverted.rows).toEqual([{ state: "pending", last_error: "uid_conflict" }]);
    await expect(
      database
        .transaction()
        .execute((trx) => sql`update result_ehr_writes set state = 'failed'`.execute(trx)),
    ).rejects.toThrow(/result_ehr_writes_state/);
    expect((await createMigrator(database).migrateToLatest()).error).toBeUndefined();
  });
});
