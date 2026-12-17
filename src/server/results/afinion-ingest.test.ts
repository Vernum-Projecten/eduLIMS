// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { readFile } from "node:fs/promises";
import type { Kysely } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import type { DB } from "../db/schema.gen.ts";
import { createTestDb } from "../db/test-db.ts";
import { patientIn, recordsWorld, requestFor } from "../lab-records/test-helpers.ts";
import { afinionCommand } from "./afinion-command.ts";
import { ingestAfinionMessage, parseAfinionOru } from "./afinion-ingest.ts";

let db: Kysely<DB> | undefined;

afterEach(async () => {
  await db?.destroy();
  db = undefined;
});

/** An invented Afinion 2 HbA1c result, laid out as protocol §4.1.8 shows it. */
function hba1cMessage(patientId: string, value: string, processingId = "P"): string {
  return [
    `MSH|^~\\&|Afinion 2 Analyzer||||20261217150000||ORU^R01|1003|${processingId}|2.4|||AL|NE||8859/1`,
    `PID|1||${patientId}|`,
    "PV1|1|||||||||||||||||||",
    "OBR|1||4|HbA1c|||||||N||||ORH||||||||^99005678||F|",
    `OBX|1|ST|HbA1c||${value}|%|||||F|||||SIM001||AF99000002|20261217145800|`,
    "",
  ].join("\r");
}

/** The records world with HbA1c as an Afinion 2 test, requested on one sample. */
async function afinionWorld(database: Kysely<DB>) {
  const w = await recordsWorld(database);
  await database
    .updateTable("catalogue_tests")
    .set({ source: "afinion", afinion_analyte: "HbA1c" })
    .where("id", "=", w.hba1c)
    .execute();
  const patientId = await patientIn(database, w.student, w.labId);
  const request = await requestFor(database, w.student, w.labId, patientId, [w.hba1c, w.crp]);
  const sample = await database
    .selectFrom("samples")
    .select(["id", "lab_number"])
    .where("request_id", "=", request.requestId)
    .executeTakeFirstOrThrow();
  return { ...w, requestId: request.requestId, sample };
}

describe("parseAfinionOru (S5)", () => {
  it("reads the patient ID from PID-3 and each OBX", () => {
    expect(parseAfinionOru(hba1cMessage("5601938472", "5.8"))).toEqual({
      processingId: "P",
      patientId: "5601938472",
      observations: [{ analyte: "HbA1c", value: "5.8" }],
    });
  });

  it("falls back to PV1-19 when PID-3 is empty (protocol §3.6)", async () => {
    // NOTE: #159 keeps tests/ out of src/, so the fixture is read as a file.
    const message = await readFile(
      new URL("../../../tests/fixtures/hl7/crp-patient-pv1-19.hl7", import.meta.url),
      "utf8",
    );
    expect(parseAfinionOru(message)?.patientId).toBe("4819263059");
  });

  it("returns null for a message that is not an ORU", () => {
    expect(parseAfinionOru("MSH|^~\\&|X||||20261217150000||ACK|1|P|2.4\rMSA|AA|1\r")).toBeNull();
  });
});

describe("ingestAfinionMessage (S5)", () => {
  it("stores the result as an Afinion measurement of the sample with that lab number", async () => {
    db = await createTestDb();
    const w = await afinionWorld(db);
    const outcome = await ingestAfinionMessage(db, hba1cMessage(w.sample.lab_number, "5.8"));
    expect(outcome).toMatchObject({ kind: "ingested", labId: w.labId, requestId: w.requestId });
    const rows = await db
      .selectFrom("measurements")
      .select(["sample_id", "test_id", "value", "source", "recorded_by"])
      .execute();
    expect(rows).toEqual([
      {
        sample_id: w.sample.id,
        test_id: w.hba1c,
        value: "5.8",
        source: "afinion",
        recorded_by: null,
      },
    ]);
  });

  it("ignores quality control results", async () => {
    db = await createTestDb();
    const w = await afinionWorld(db);
    expect(await ingestAfinionMessage(db, hba1cMessage(w.sample.lab_number, "5.8", "Q"))).toEqual({
      kind: "ignored",
      reason: "quality_control",
    });
  });

  it("ignores a lab number no sample has", async () => {
    db = await createTestDb();
    await afinionWorld(db);
    expect(await ingestAfinionMessage(db, hba1cMessage("0000000000", "5.8"))).toEqual({
      kind: "ignored",
      reason: "unknown_lab_number",
    });
  });

  it("ignores a message without a patient ID", async () => {
    db = await createTestDb();
    await afinionWorld(db);
    expect(await ingestAfinionMessage(db, hba1cMessage("", "5.8"))).toEqual({
      kind: "ignored",
      reason: "no_patient_id",
    });
  });

  it("skips a value outside the measuring range and stores nothing", async () => {
    db = await createTestDb();
    const w = await afinionWorld(db);
    const outcome = await ingestAfinionMessage(db, hba1cMessage(w.sample.lab_number, ">15.0"));
    expect(outcome).toMatchObject({
      observations: [{ analyte: "HbA1c", outcome: "skipped", reason: "no_number" }],
    });
    expect(await db.selectFrom("measurements").select("id").execute()).toEqual([]);
  });

  it("skips an analyte the request does not name", async () => {
    db = await createTestDb();
    const w = await afinionWorld(db);
    const message = hba1cMessage(w.sample.lab_number, "5.8").replace(
      "OBX|1|ST|HbA1c|",
      "OBX|1|ST|CRP|",
    );
    expect(await ingestAfinionMessage(db, message)).toMatchObject({
      observations: [{ analyte: "CRP", outcome: "skipped", reason: "not_requested" }],
    });
  });
});

describe("afinionCommand", () => {
  it("refuses other arguments with the usage and exit code 2", async () => {
    const lines: string[] = [];
    expect(
      await afinionCommand(
        [],
        (line) => lines.push(line),
        async () => "",
      ),
    ).toBe(2);
    expect(lines).toEqual(["usage: afinion ingest < message.hl7"]);
  });

  it("refuses a message over the size cap", async () => {
    const lines: string[] = [];
    const code = await afinionCommand(
      ["ingest"],
      (line) => lines.push(line),
      async () => "x".repeat(64 * 1024 + 1),
    );
    expect(code).toBe(1);
    expect(lines).toEqual(["refused: message too large"]);
  });
});
