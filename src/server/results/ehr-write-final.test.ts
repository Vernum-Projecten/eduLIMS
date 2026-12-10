// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// A result write that no retry can land, on a real database with FerroEHR stubbed (#442,
// Q-REL-1, B3): a permanent error ends the write `failed` at once with one activity-log row of ids
// and codes, and the retry schedule takes it no more; a transient error keeps the pending row and
// its pause. Values are invented (Q-PRIV-4).
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import type { DB } from "../db/schema.gen.ts";
import { createTestDb } from "../db/test-db.ts";
import { failure, type OpenEhrError, type OpenEhrResult, success } from "../openehr/errors.ts";
import { auditRows, securityLines } from "../simulations/test-helpers.ts";
import { runPendingResultWrites, writeReleasedResult } from "./ehr-write.ts";
import { analyserDeps, ferroEhr, released, VERSION, writeRow } from "./test-ehr-write.ts";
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

const refused = <T>(status: number): OpenEhrResult<T> =>
  failure({ kind: "refused", target: "ferroehr", status, code: null });

/** Lets every pending write's pause end, as the clock would. */
async function due(database: Kysely<DB>) {
  await database
    .updateTable("result_ehr_writes")
    .set({ next_attempt_at: sql`now() - interval '1 second'` })
    .execute();
}

function failedAt(database: Kysely<DB>, measurementId: string) {
  return database
    .selectFrom("result_ehr_writes")
    .select(["failed_at", "lease_id"])
    .where("measurement_id", "=", measurementId)
    .executeTakeFirstOrThrow();
}

describe("a write FerroEHR refuses for good (#442, ITS-REST 1.1.0 HTTP status codes)", () => {
  it.each([400, 422])("ends failed at once on a %i, with its code and time", async (status) => {
    const { database, w } = await open();
    const id = await released(database, w);
    const { client } = ferroEhr();
    client.createContribution.mockImplementation(async () => refused(status));
    expect(await writeReleasedResult(analyserDeps(database, client), id)).toBe("failed");
    expect(await writeRow(database, id)).toMatchObject({
      state: "failed",
      attempts: 1,
      last_error: `openehr:refused:${status}`,
      version_uid: null,
    });
    const row = await failedAt(database, id);
    expect(row.failed_at).toBeInstanceOf(Date);
    expect(row.lease_id).toBeNull();
  });

  it("is retried no more: the schedule takes nothing and asks FerroEHR nothing", async () => {
    const { database, w } = await open();
    const id = await released(database, w);
    const { client } = ferroEhr();
    client.createContribution.mockImplementation(async () => refused(422));
    const deps = analyserDeps(database, client);
    await writeReleasedResult(deps, id);
    await due(database);
    expect(await runPendingResultWrites(deps)).toEqual({ written: 0, pending: 0, failed: 0 });
    expect(await writeReleasedResult(deps, id)).toBe("failed");
    expect(client.createContribution).toHaveBeenCalledTimes(1);
    expect((await writeRow(database, id)).attempts).toBe(1);
  });

  it("logs one activity-log row with ids, the reason and the status, never the value (B4)", async () => {
    const { database, w } = await open();
    const id = await released(database, w, "5.37");
    const { client } = ferroEhr();
    client.createContribution.mockImplementation(async () =>
      failure({ kind: "refused", target: "ferroehr", status: 422, code: "validation-failed" }),
    );
    const lines = await securityLines(() =>
      writeReleasedResult(analyserDeps(database, client), id),
    );
    const rows = await auditRows(database, "lab_result_record_failed");
    expect(rows).toEqual([
      {
        actor_id: null,
        outcome: "failure",
        target_type: "lab",
        target_id: w.labId,
        reason_code: "http_client_error",
        metadata: {
          simulation_id: w.simulationId,
          measurement_id: id,
          lab_request_id: w.requestId,
          test_id: w.hba1c,
          http_status: 422,
          openehr_code: "validation-failed",
        },
      },
    ]);
    const logged = lines.filter((line) => line["event"] === "lab_result_record_failed");
    expect(logged).toHaveLength(1);
    expect(lines.filter((line) => line["event"] === "ferroehr_result_failed_final")).toEqual([
      expect.objectContaining({
        level: "error",
        outcome: "failure",
        target_type: "measurement",
        target_id: id,
        reason: "openehr:refused:422",
        status: 422,
      }),
    ]);
    for (const line of lines) {
      const { time: _time, ...fields } = line;
      expect(JSON.stringify(fields)).not.toContain("5.37");
    }
  });

  it("retries a 409 whose contribution the read-back does not find, and ends it at the 3rd attempt (uid_conflict)", async () => {
    const { database, w } = await open();
    const id = await released(database, w);
    const { client } = ferroEhr();
    // A 409 on the commit, then a 404 on the read-back (`getContribution` answers null).
    client.createContribution.mockImplementation(async () => success({ outcome: "conflict" }));
    const deps = analyserDeps(database, client);
    for (const attempts of [1, 2]) {
      await due(database);
      expect(await runPendingResultWrites(deps)).toEqual({ written: 0, pending: 1, failed: 0 });
      expect(await writeRow(database, id)).toMatchObject({
        state: "pending",
        attempts,
        last_error: "uid_conflict",
      });
    }
    expect(await auditRows(database, "lab_result_record_failed")).toEqual([]);
    await due(database);
    expect(await runPendingResultWrites(deps)).toEqual({ written: 0, pending: 0, failed: 1 });
    expect(await writeRow(database, id)).toMatchObject({
      state: "failed",
      attempts: 3,
      last_error: "uid_conflict",
    });
    expect(client.getContribution).toHaveBeenCalledTimes(3);
    expect(await auditRows(database, "lab_result_record_failed")).toEqual([
      expect.objectContaining({ reason_code: "uid_conflict", target_id: w.labId }),
    ]);
  });

  it("lands a 409 whose contribution the read-back finds on a later attempt", async () => {
    const { database, w } = await open();
    const id = await released(database, w);
    const { client } = ferroEhr();
    client.createContribution.mockImplementation(async () => success({ outcome: "conflict" }));
    const deps = analyserDeps(database, client);
    await due(database);
    expect(await runPendingResultWrites(deps)).toEqual({ written: 0, pending: 1, failed: 0 });
    client.getContribution.mockImplementation(async (_, uid) =>
      success({ uid: { value: uid }, versions: [{ id: { value: VERSION } }] }),
    );
    await due(database);
    expect(await runPendingResultWrites(deps)).toEqual({ written: 1, pending: 0, failed: 0 });
    expect((await writeRow(database, id)).state).toBe("written");
  });

  it("ends failed when FerroEHR answers with another contribution (foreign_contribution)", async () => {
    const { database, w } = await open();
    const id = await released(database, w);
    const { client } = ferroEhr();
    client.createContribution.mockImplementation(async () =>
      success({
        outcome: "created",
        contribution: { uid: { value: "another" }, versions: [{ id: { value: "x::y::1" } }] },
      }),
    );
    expect(await writeReleasedResult(analyserDeps(database, client), id)).toBe("failed");
    expect(await writeRow(database, id)).toMatchObject({
      state: "failed",
      last_error: "foreign_contribution",
    });
  });

  it("leaves the outcome to the run that holds the lease", async () => {
    const { database, w } = await open();
    const id = await released(database, w);
    const { client } = ferroEhr();
    client.createContribution.mockImplementation(async () => {
      // Another run takes the row over while this attempt waits for FerroEHR.
      await database
        .updateTable("result_ehr_writes")
        .set({ lease_id: sql`uuidv7()` })
        .where("measurement_id", "=", id)
        .execute();
      return refused(422);
    });
    expect(await writeReleasedResult(analyserDeps(database, client), id)).toBe("pending");
    expect(await writeRow(database, id)).toMatchObject({ state: "pending", attempts: 0 });
    expect(await auditRows(database, "lab_result_record_failed")).toEqual([]);
  });
});

describe("a write a retry can still land (#442)", () => {
  const transient: [string, OpenEhrError][] = [
    ["a 503", { kind: "refused", target: "ferroehr", status: 503, code: null }],
    ["a 500", { kind: "refused", target: "ferroehr", status: 500, code: null }],
    ["a 429", { kind: "refused", target: "ferroehr", status: 429, code: null }],
    ["a 408", { kind: "refused", target: "ferroehr", status: 408, code: null }],
    ["a 404", { kind: "refused", target: "ferroehr", status: 404, code: null }],
    ["a 403", { kind: "refused", target: "ferroehr", status: 403, code: null }],
    [
      "a 404 of the token endpoint",
      { kind: "refused", target: "token_endpoint", status: 404, code: null },
    ],
    [
      "a timeout",
      { kind: "timeout", target: "ferroehr", cause: new DOMException("t", "TimeoutError") },
    ],
    ["a refused token", { kind: "auth_refused", target: "ferroehr", status: 401, reason: null }],
  ];

  it.each(transient)("stays pending after %s, retried with its pause", async (_name, error) => {
    const { database, w } = await open();
    const id = await released(database, w);
    const { client } = ferroEhr();
    const create = client.createContribution.getMockImplementation();
    if (!create) throw new Error("no create");
    client.createContribution.mockImplementationOnce(async () => failure(error));
    const deps = analyserDeps(database, client);
    expect(await writeReleasedResult(deps, id)).toBe("pending");
    const first = await writeRow(database, id);
    expect(first).toMatchObject({ state: "pending", attempts: 1 });
    expect(first.pause_s).toBe(60);
    expect((await failedAt(database, id)).failed_at).toBeNull();
    await due(database);
    expect(await runPendingResultWrites(deps)).toEqual({ written: 1, pending: 0, failed: 0 });
    expect(await auditRows(database, "lab_result_record_failed")).toEqual([]);
  });

  it("keeps an analyser result without its serial number pending (#158)", async () => {
    const { database, w } = await open();
    const id = await released(database, w);
    const { client } = ferroEhr();
    const deps = {
      ...analyserDeps(database, client),
      resolveDevice: () => ({ kind: "afinion_2", serialNumber: null }) as const,
    };
    for (let n = 0; n < 3; n += 1) expect(await writeReleasedResult(deps, id)).toBe("pending");
    expect(await writeRow(database, id)).toMatchObject({
      state: "pending",
      attempts: 3,
      last_error: "build:no_device_identifier",
    });
  });
});
