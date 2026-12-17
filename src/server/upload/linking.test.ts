// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Linking an upload (S4, S10, S14, #156, #278): the team marks the blanks, the standards and the
// samples and names the plate's test; eduLIMS calculates each sample's concentration, and one
// inside the range of the standards becomes a measurement of source `epoch_upload` with its
// upload and its wells. Anything refused leaves nothing behind but its log row.
import type { Kysely } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { withCheckDigit } from "../../lib/lab-number.ts";
import type { DB } from "../db/schema.gen.ts";
import { createTestDb } from "../db/test-db.ts";
import { AuthError } from "../middleware.ts";
import { deviceOfSource } from "../results/ehr-write.ts";
import { finishSimulation } from "../simulations/state.ts";
import { auditRows, NOW, notFoundLine, securityLines } from "../simulations/test-helpers.ts";
import { link, linkOf, type UploadWorld, uploaded, uploadWorld } from "./test-helpers.ts";

let db: Kysely<DB> | undefined;

afterEach(async () => {
  await db?.destroy();
  db = undefined;
});

async function open() {
  const database = await createTestDb();
  db = database;
  const w = await uploadWorld(database);
  const uploadId = await uploaded(database, w.student, w.labId);
  return { database, w, uploadId };
}

function measurements(database: Kysely<DB>) {
  return database
    .selectFrom("measurements")
    .select(["sample_id", "test_id", "source", "upload_id", "recorded_by"])
    .select((eb) => eb.cast<string>("value", "text").as("value"))
    .where("source", "=", "epoch_upload")
    .orderBy("recorded_at")
    .execute();
}

function linkedWells(database: Kysely<DB>) {
  return database
    .selectFrom("upload_wells")
    .select(["well", "role", "sample_id"])
    .select((eb) => eb.cast<string | null>("concentration", "text").as("concentration"))
    .where("role", "is not", null)
    .orderBy("well")
    .execute();
}

async function nothingStored(database: Kysely<DB>): Promise<void> {
  expect(await measurements(database)).toEqual([]);
  expect(await linkedWells(database)).toEqual([]);
  const upload = await database
    .selectFrom("uploads")
    .select(["linked_at", "test_id"])
    .executeTakeFirst();
  expect(upload).toEqual({ linked_at: null, test_id: null });
}

describe("a linked plate (S4, S14, #278)", () => {
  it("turns the concentration of a sample inside the standards into a measurement", async () => {
    const { database, w, uploadId } = await open();
    const linked = await link(database, w, linkOf(w, uploadId));
    if (!linked.ok) throw new Error(linked.error);
    expect(await measurements(database)).toEqual([
      {
        sample_id: w.a.id,
        test_id: w.glucoseTest,
        source: "epoch_upload",
        upload_id: uploadId,
        recorded_by: w.student.id,
        value: "5.0",
      },
    ]);
    expect(linked.value.linkedAt).not.toBeNull();
    expect(linked.value.test).toEqual({
      testId: w.glucoseTest,
      name: "Glucose by plate (invented)",
      unit: "mmol/L",
    });
    expect(linked.value.measurements).toMatchObject([
      { labNumber: w.a.labNumber, testId: w.glucoseTest, value: "5.0" },
    ]);
  });

  it("keeps every mark beside the measurements, set with the link", async () => {
    const { database, w, uploadId } = await open();
    const linked = await link(database, w, linkOf(w, uploadId));
    if (!linked.ok) throw new Error(linked.error);
    const wells = await linkedWells(database);
    expect(wells).toHaveLength(19);
    expect(wells.filter((well) => well.role === "blank").map((well) => well.well)).toEqual([
      "A1",
      "A2",
      "A3",
    ]);
    expect(wells.find((well) => well.well === "H6")).toEqual({
      well: "H6",
      role: "standard",
      sample_id: null,
      concentration: "10",
    });
    expect(wells.find((well) => well.well === "C1")).toMatchObject({
      role: "sample",
      sample_id: w.b.id,
    });
    expect(linked.value.wells.find((well) => well.well === "B2")?.mark).toEqual({
      role: "sample",
      labNumber: w.a.labNumber,
      sampleNumber: "S-101",
    });
  });

  it("gives a sample outside the range of the standards no measurement", async () => {
    const { database, w, uploadId } = await open();
    await link(database, w, linkOf(w, uploadId));
    const forB = (await measurements(database)).filter((row) => row.sample_id === w.b.id);
    expect(forB).toEqual([]);
  });

  it("calculates on the server, from the stored plate and the marks only", async () => {
    const { database, w, uploadId } = await open();
    const request = linkOf(w, uploadId);
    const linked = await link(database, w, {
      ...request,
      wells: request.wells.map((well) =>
        well.role === "standard" ? { ...well, concentration: `${well.concentration}.0` } : well,
      ),
    });
    if (!linked.ok) throw new Error(linked.error);
    // One decimal on the standards gives two on the result (#278).
    expect(linked.value.measurements.map((m) => m.value)).toEqual(["5.00"]);
  });

  it("logs the link with ids and a count only (B4, E4)", async () => {
    const { database, w, uploadId } = await open();
    await link(database, w, linkOf(w, uploadId));
    expect(await auditRows(database, "upload_linked")).toEqual([
      {
        actor_id: w.student.id,
        outcome: "success",
        target_type: "upload",
        target_id: uploadId,
        reason_code: null,
        metadata: { simulation_id: w.simulationId, lab_id: w.labId, count: 1 },
      },
    ]);
  });

  it("names the student who linked the plate, from the session (maintainer on #400)", async () => {
    const { database, w, uploadId } = await open();
    const classmate = w.labStudents[2] ?? w.student;
    await link(database, w, linkOf(w, uploadId), classmate);
    const [stored] = await measurements(database);
    expect(stored?.recorded_by).toBe(classmate.id);
    const logged = await database
      .selectFrom("audit_event")
      .select(["actor_type", "actor_id"])
      .where("action", "=", "lab_measurement_recorded")
      .execute();
    expect(logged).toEqual([{ actor_type: "user", actor_id: classmate.id }]);
  });

  it("adds a second plate's measurements beside the first (S14)", async () => {
    const { database, w, uploadId } = await open();
    expect((await link(database, w, linkOf(w, uploadId))).ok).toBe(true);
    const second = await uploaded(database, w.labStudents[1] ?? w.student, w.labId);
    expect((await link(database, w, linkOf(w, second))).ok).toBe(true);
    expect(await measurements(database)).toHaveLength(2);
  });

  it("names the reader by its serial number for the result write (#148, #152)", async () => {
    const { database, w, uploadId } = await open();
    await link(database, w, linkOf(w, uploadId));
    const row = await database
      .selectFrom("measurements as m")
      .innerJoin("uploads as u", "u.id", "m.upload_id")
      .innerJoin("analysers as a", "a.id", "u.analyser_id")
      .select(["m.source", "a.serial_number"])
      .executeTakeFirstOrThrow();
    expect(
      deviceOfSource({ source: "epoch_upload", readerSerialNumber: row.serial_number }),
    ).toEqual({ kind: "epoch_2", serialNumber: "2204112B" });
  });

  it("links each upload once", async () => {
    const { database, w, uploadId } = await open();
    await link(database, w, linkOf(w, uploadId));
    expect(await link(database, w, linkOf(w, uploadId))).toEqual({
      ok: false,
      error: "already_linked",
    });
    expect(await measurements(database)).toHaveLength(1);
    // The refusal is logged with its code (security review of #400, N3).
    expect(await auditRows(database, "upload_validation_fail")).toEqual([
      {
        actor_id: w.student.id,
        outcome: "refused",
        target_type: "upload",
        target_id: uploadId,
        reason_code: "already_linked",
        metadata: { simulation_id: w.simulationId, lab_id: w.labId },
      },
    ]);
  });
});

describe("a refused link (S4, R-06, #278)", () => {
  it("refuses a sample of another lab as unknown, storing nothing", async () => {
    const { database, w, uploadId } = await open();
    const request = linkOf(w, uploadId);
    const refused = await link(database, w, {
      ...request,
      wells: [...request.wells, { well: "C3", role: "sample", labNumber: w.foreign.labNumber }],
    });
    expect(refused).toEqual({
      ok: false,
      error: "plate_refused",
      refusals: [{ code: "sample_unknown", well: "C3" }],
    });
    await nothingStored(database);
    expect((await auditRows(database, "upload_validation_fail")).map((r) => r.reason_code)).toEqual(
      ["plate_refused"],
    );
  });

  it("returns every mark refusal together, a raw well position as sent", async () => {
    const { database, w, uploadId } = await open();
    const refused = await link(database, w, {
      ...linkOf(w, uploadId),
      wells: [
        { well: "A13", role: "blank" },
        { well: "B2", role: "sample", labNumber: "" },
        { well: "B3", role: "sample", labNumber: withCheckDigit("999999999").slice(0, 9) },
        { well: "G1", role: "standard", concentration: "-1" },
        { well: "G2", role: "standard", concentration: "two" },
      ],
    });
    expect(refused).toEqual({
      ok: false,
      error: "plate_refused",
      refusals: [
        { code: "well_outside_plate", position: "A13", index: 0 },
        { code: "lab_number_missing", well: "B2" },
        { code: "lab_number_invalid", well: "B3" },
        { code: "concentration_invalid", well: "G1" },
        { code: "concentration_invalid", well: "G2" },
      ],
    });
    await nothingStored(database);
  });

  it.each([
    [
      "a test entered by hand (D9)",
      (w: UploadWorld) => ({ testId: w.hba1c }),
      [{ code: "test_not_upload" }],
    ],
    [
      "a test unknown to the catalogue",
      () => ({ testId: "01900000-0000-7000-8000-000000000000" }),
      [{ code: "test_not_upload" }],
    ],
    [
      "an Epoch 2 test the samples' request lacks",
      (w: UploadWorld) => ({ testId: w.proteinTest }),
      [
        { code: "test_not_requested", labNumber: "a" },
        { code: "test_not_requested", labNumber: "b" },
      ],
    ],
    [
      "a plate without a sample",
      (w: UploadWorld) => ({ wells: marks(w).filter((well) => well.role !== "sample") }),
      [{ code: "no_samples" }],
    ],
    [
      "a plate without a blank",
      (w: UploadWorld) => ({ wells: marks(w).filter((well) => well.role !== "blank") }),
      [{ code: "no_blank" }],
    ],
    [
      "standards of one concentration",
      (w: UploadWorld) => ({
        wells: marks(w).filter((well) => well.role !== "standard" || well.well === "G2"),
      }),
      [{ code: "too_few_standards" }],
    ],
    [
      "standards that all read the same",
      (w: UploadWorld) => ({
        wells: [
          ...marks(w).filter((well) => well.role !== "standard"),
          { well: "D1", role: "standard" as const, concentration: "1" },
          { well: "D2", role: "standard" as const, concentration: "2" },
        ],
      }),
      [{ code: "flat_line" }],
    ],
  ])("refuses %s, storing nothing", async (_, change, expected) => {
    const { database, w, uploadId } = await open();
    const refused = await link(database, w, { ...linkOf(w, uploadId), ...change(w) });
    expect(refused).toEqual({
      ok: false,
      error: "calibration_refused",
      refusals: expected.map((refusal) =>
        "labNumber" in refusal
          ? { ...refusal, labNumber: refusal.labNumber === "a" ? w.a.labNumber : w.b.labNumber }
          : refusal,
      ),
    });
    await nothingStored(database);
    expect((await auditRows(database, "upload_validation_fail")).map((r) => r.reason_code)).toEqual(
      ["calibration_refused"],
    );
  });
});

/** The marks {@link linkOf} sends, for a case that changes them. */
function marks(w: UploadWorld) {
  return linkOf(w, "unused").wells;
}

describe("who may link (S10, E1; security review of #372, V8.2.2)", () => {
  it("refuses a student of lab B posting lab A's id not_found, logged", async () => {
    const { database, w, uploadId } = await open();
    const lines = await securityLines(async () => {
      expect(await link(database, w, linkOf(w, uploadId), w.otherLabStudent)).toEqual({
        ok: false,
        error: "not_found",
      });
    });
    expect(lines).toEqual([notFoundLine(w.otherLabStudent.id, "lab", w.labId)]);
    await nothingStored(database);
  });

  it("refuses a student of lab B posting lab A's upload under lab B's id", async () => {
    const { database, w, uploadId } = await open();
    const lines = await securityLines(async () => {
      expect(
        await link(
          database,
          w,
          { ...linkOf(w, uploadId), labId: w.otherLabId, wells: [] },
          w.otherLabStudent,
        ),
      ).toEqual({ ok: false, error: "upload_not_found" });
    });
    // The probe goes to the security stream with ids only (security review of #400, N5).
    expect(lines).toEqual([
      expect.objectContaining({
        event: "authz_fail",
        level: "warn",
        actor_id: w.otherLabStudent.id,
        target_type: "upload",
        target_id: uploadId,
        reason: "not_own_upload",
        status: 404,
      }),
    ]);
    await nothingStored(database);
  });

  it.each([
    ["a teacher of the simulation", "teacher"],
    ["a teacher of another simulation", "outsiderTeacher"],
    ["an administrator who is no member", "admin"],
  ] as const)("refuses %s with 403", async (_, who) => {
    const { database, w, uploadId } = await open();
    await expect(link(database, w, linkOf(w, uploadId), w[who])).rejects.toThrow(AuthError);
    await nothingStored(database);
  });

  it("refuses a member once the simulation finished, logged not_running", async () => {
    const { database, w, uploadId } = await open();
    await finishSimulation(database, w.teacher, { simulationId: w.simulationId }, NOW);
    expect(await link(database, w, linkOf(w, uploadId))).toEqual({
      ok: false,
      error: "not_running",
    });
    await nothingStored(database);
  });

  it("refuses malformed ids", async () => {
    const { database, w, uploadId } = await open();
    expect(await link(database, w, { ...linkOf(w, uploadId), labId: "x" })).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(await link(database, w, { ...linkOf(w, "x") })).toEqual({
      ok: false,
      error: "upload_not_found",
    });
  });
});

describe("a full plate (S4, Q-PERF-2)", () => {
  it("links 96 marked wells and stores the results within 10 seconds (one link, no load)", async () => {
    const { database, w, uploadId } = await open();
    const marked = new Set(marks(w).map((well) => well.well));
    const rest = (await database.selectFrom("upload_wells").select("well").execute())
      .map(({ well }) => well)
      .filter((well) => !marked.has(well))
      .map((well) => ({ well, role: "blank" as const }));
    const started = performance.now();
    const linked = await link(database, w, {
      ...linkOf(w, uploadId),
      wells: [...linkOf(w, uploadId).wells, ...rest],
    });
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(linked.ok).toBe(true);
    expect(await linkedWells(database)).toHaveLength(96);
  });
});
