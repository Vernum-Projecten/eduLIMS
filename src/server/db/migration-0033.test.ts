// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Migration 0033_epoch_always_calculated (#278): a test no longer says who calculates an Epoch 2
// concentration; `down` gives every Epoch 2 test back to eduLIMS.
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { createMigrator } from "./index.ts";
import type { DB } from "./schema.gen.ts";
import { createTestDb } from "./test-db.ts";

let db: Kysely<DB> | undefined;

afterEach(async () => {
  await db?.destroy();
  db = undefined;
});

/** Returns whether `catalogue_tests` has the column `epoch_calculated_by`. */
async function hasCalculatorColumn(database: Kysely<DB>): Promise<boolean> {
  const { rows } = await sql<{ count: number }>`
      select count(*)::int as count from information_schema.columns
      where table_schema = current_schema() and table_name = 'catalogue_tests'
        and column_name = 'epoch_calculated_by'`.execute(database);
  return rows[0]?.count === 1;
}

describe("0033_epoch_always_calculated", () => {
  it("drops who calculates, so an Epoch 2 test needs no calculator", async () => {
    const database = await createTestDb();
    db = database;
    expect(await hasCalculatorColumn(database)).toBe(false);
    await sql`insert into catalogue_tests (name, unit, material, source)
        values ('Migration Epoch test', 'mmol/L', 'plasma', 'epoch_upload')`.execute(database);
  });

  it("reverts with eduLIMS as the calculator of every Epoch 2 test, and migrates up again", async () => {
    const database = await createTestDb();
    db = database;
    await sql`insert into catalogue_tests (name, unit, material, source) values
        ('Migration Epoch test', 'mmol/L', 'plasma', 'epoch_upload'),
        ('Migration manual test', 'mmol/L', 'plasma', 'manual')`.execute(database);
    const down = await createMigrator(database).migrateTo("0032_upload_well_overflow");
    expect(down.results?.map((r) => [r.migrationName, r.status])).toEqual([
      ["0034_plate_calibration", "Success"],
      ["0033_epoch_always_calculated", "Success"],
    ]);
    const reverted = await sql<{ source: string; epoch_calculated_by: string | null }>`
        select source, epoch_calculated_by from catalogue_tests order by name`.execute(database);
    expect(reverted.rows).toEqual([
      { source: "epoch_upload", epoch_calculated_by: "edulims" },
      { source: "manual", epoch_calculated_by: null },
    ]);
    await expect(
      database.transaction().execute((trx) =>
        sql`update catalogue_tests set epoch_calculated_by = null
              where source = 'epoch_upload'`.execute(trx),
      ),
    ).rejects.toThrow(/catalogue_tests_epoch_calculated_by/);
    const up = await createMigrator(database).migrateToLatest();
    expect(up.results?.map((r) => [r.migrationName, r.status])).toEqual([
      ["0033_epoch_always_calculated", "Success"],
      ["0034_plate_calibration", "Success"],
    ]);
    expect(await hasCalculatorColumn(database)).toBe(false);
  });
});
