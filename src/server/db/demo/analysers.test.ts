// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import type { Kysely } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import type { DB } from "../schema.gen.ts";
import { createTestDb } from "../test-db.ts";
import { AFINION_DEMO_LINK, DEMO_ANALYSERS, seedDemoAnalysers } from "./analysers.ts";

// NOTE: #159 keeps tests/ out of src/; this is readerSerialNumber of defaultSpec in the Gen5 fixtures.
const FIXTURE_READER = "EX000001";

const epochSerials = DEMO_ANALYSERS.filter((a) => a.route === "excel_upload").map(
  (a) => a.serialNumber,
);

let db: Kysely<DB> | undefined;

afterEach(async () => {
  await db?.destroy();
  db = undefined;
});

describe("seedDemoAnalysers (B3, #35)", () => {
  it("adds one Afinion 2 and two Epoch 2 readers, once", async () => {
    db = await createTestDb();
    expect(await seedDemoAnalysers(db)).toBe(3);
    expect(await seedDemoAnalysers(db)).toBe(0);
    const rows = await db
      .selectFrom("analysers")
      .select(["model", "route", "status"])
      .orderBy("serial_number")
      .execute();
    expect(rows).toEqual([
      { model: "Abbott Afinion 2", route: "hl7_ferrobridge", status: "in_use" },
      { model: "BioTek Epoch 2", route: "excel_upload", status: "in_use" },
      { model: "BioTek Epoch 2", route: "excel_upload", status: "in_use" },
    ]);
  });

  it("stores the direct demo link's settings in the Afinion 2's notes", async () => {
    db = await createTestDb();
    await seedDemoAnalysers(db);
    const afinion = await db
      .selectFrom("analysers")
      .select("notes")
      .where("route", "=", "hl7_ferrobridge")
      .executeTakeFirstOrThrow();
    expect(afinion.notes).toContain(`analyser IP ${AFINION_DEMO_LINK.analyserAddress}`);
    expect(afinion.notes).toContain(
      `server IP ${AFINION_DEMO_LINK.hostAddress}, port ${AFINION_DEMO_LINK.mllpPort}`,
    );
  });

  it("uses invented serial numbers only: a DEMO serial or the invented Gen5 fixture reader", () => {
    for (const analyser of DEMO_ANALYSERS) {
      expect([
        analyser.serialNumber.includes("DEMO"),
        analyser.serialNumber === FIXTURE_READER,
      ]).toContain(true);
    }
  });

  it("gives every Epoch 2 reader a serial a Gen5 export can carry (S4)", () => {
    for (const serial of epochSerials) expect(serial).toMatch(/^[A-Za-z0-9]{1,32}$/);
  });

  it("registers the reader of the invented Gen5 exports, so a demo upload is accepted (S4)", () => {
    expect(epochSerials).toContain(FIXTURE_READER);
  });
});
