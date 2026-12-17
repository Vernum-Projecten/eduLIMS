// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// A Gen5 export with overflow wells (`OVRFLW`) through the upload service and the database
// (S4, W8): the file is accepted, the wells are stored without a value, a link to one is refused,
// and the database refuses a linked overflow well too. Every value here is invented (Q-PRIV-4).
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { createMigrator } from "../../src/server/db/index.ts";
import type { DB } from "../../src/server/db/schema.gen.ts";
import { createTestDb } from "../../src/server/db/test-db.ts";
import type { LinkRequest } from "../../src/server/upload/linking.ts";
import { readGen5Upload } from "../../src/server/upload/reads.ts";
import {
  AIR_READER_SERIAL,
  link,
  type UploadWorld,
  uploaded,
  uploadWorld,
} from "../../src/server/upload/test-helpers.ts";
import { buildGen5Workbook, defaultSpec, gen5Cells } from "../fixtures/gen5/xlsx-builder.ts";

let db: Kysely<DB> | undefined;

afterEach(async () => {
  await db?.destroy();
  db = undefined;
});

/** The invented gradient plate from the registered reader, with G6 and H6 overflowed. */
function overflowExport(): Uint8Array {
  const spec = defaultSpec();
  const wells = spec.wells.map((row, rowIndex) =>
    row.map((value, column) => (rowIndex >= 6 && column === 5 ? "OVRFLW" : value)),
  );
  return buildGen5Workbook(gen5Cells({ ...spec, readerSerialNumber: AIR_READER_SERIAL, wells }));
}

async function open() {
  const database = await createTestDb();
  db = database;
  const w = await uploadWorld(database);
  const uploadId = await uploaded(database, w.student, w.labId, overflowExport());
  return { database, w, uploadId };
}

describe("an upload with overflow wells (S4, W8)", () => {
  it("is stored, the overflow wells without a value", async () => {
    const { database, uploadId } = await open();
    const rows = await database
      .selectFrom("upload_wells")
      .select("well")
      .where("upload_id", "=", uploadId)
      .where("absorbance", "is", null)
      .orderBy("well")
      .execute();
    expect(rows.map((row) => row.well)).toEqual(["G6", "H6"]);
  });

  it("shows the team the overflow wells as wells without a value", async () => {
    const { database, w, uploadId } = await open();
    const view = await readGen5Upload(database, w.student, { labId: w.labId, uploadId });
    if (!view.ok) throw new Error(view.error);
    const overflow = view.value.wells.filter((well) => well.absorbance === null);
    expect(overflow.map((well) => well.well)).toEqual(["G6", "H6"]);
  });

  it("refuses a mark on an overflow well and stores nothing", async () => {
    const { database, w, uploadId } = await open();
    const outcome = await link(database, w, {
      labId: w.labId,
      uploadId,
      testId: w.glucoseTest,
      wells: [...gradientMarks(w), { well: "G6", role: "sample", labNumber: w.b.labNumber }],
    });
    expect(outcome).toEqual({
      ok: false,
      error: "plate_refused",
      refusals: [{ code: "well_overflow", well: "G6" }],
    });
    const marked = await database
      .selectFrom("upload_wells")
      .select("well")
      .where("upload_id", "=", uploadId)
      .where("role", "is not", null)
      .execute();
    expect(marked).toEqual([]);
  });

  it("links the other wells while the overflow wells stay unmarked", async () => {
    const { database, w, uploadId } = await open();
    const outcome = await link(database, w, {
      labId: w.labId,
      uploadId,
      testId: w.glucoseTest,
      wells: gradientMarks(w),
    });
    expect(outcome.ok).toBe(true);
  });
});

/** A blank, two standards and a sample on the gradient plate, away from the overflow wells. */
function gradientMarks(w: UploadWorld): LinkRequest["wells"] {
  return [
    { well: "A1", role: "blank" },
    { well: "B1", role: "standard", concentration: "1" },
    { well: "B12", role: "standard", concentration: "5" },
    { well: "B6", role: "sample", labNumber: w.a.labNumber },
  ];
}

describe("0032_upload_well_overflow", () => {
  it("refuses a mark on an overflow well in the database too (0034)", async () => {
    const { database, uploadId } = await open();
    await expect(
      database.transaction().execute((trx) =>
        sql`update upload_wells set role = 'blank'
            where upload_id = ${uploadId} and well = 'G6'`.execute(trx),
      ),
    ).rejects.toThrow(/upload_wells_overflow_unmarked/);
  });

  it("reverts when no overflow well is stored, and migrates up again", async () => {
    const database = await createTestDb();
    db = database;
    const migrator = createMigrator(database);
    const down = await migrator.migrateTo("0031_result_ehr_write_failed");
    expect(down.results?.map((r) => [r.migrationName, r.status])).toEqual([
      ["0034_plate_calibration", "Success"],
      ["0033_epoch_always_calculated", "Success"],
      ["0032_upload_well_overflow", "Success"],
    ]);
    const up = await migrator.migrateToLatest();
    expect(up.results?.map((r) => [r.migrationName, r.status])).toEqual([
      ["0032_upload_well_overflow", "Success"],
      ["0033_epoch_always_calculated", "Success"],
      ["0034_plate_calibration", "Success"],
    ]);
  });
});
