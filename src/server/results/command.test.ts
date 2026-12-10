// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// `results requeue` of the host CLI (#442): exit codes, the operator's output and the activity
// log on the security stream, ids only. The database effects: requeue.test.ts.
import { sql } from "kysely";
import { describe, expect, it, vi } from "vitest";
import { database, installCliHarness, run, stream } from "../cli/test-cli.ts";
import { released } from "./test-ehr-write.ts";
import { resultsWorld } from "./test-helpers.ts";

vi.mock(import("../cli/host.ts"), async (original) => {
  const { harness: state } = await import("../cli/test-cli.ts");
  return { ...(await original()), openDatabase: () => state.open() };
});

installCliHarness();

/** A released result whose write failed; returns its measurement id and its lab. */
async function failedWrite() {
  const db = await database();
  const w = await resultsWorld(db);
  const id = await released(db, w);
  await sql`update result_ehr_writes set state = 'failed', last_error = 'uid_conflict',
      failed_at = now() where measurement_id = ${id}`.execute(db);
  return { id, labId: w.labId };
}

describe("results requeue (#442)", () => {
  it("requeues one failed write by its measurement id, logged as the system", async () => {
    const { id, labId } = await failedWrite();
    const { code, lines } = await run("results", "requeue", id);
    expect(code).toBe(0);
    expect(lines).toEqual([
      "requeued 1 failed result writes; the retry schedule takes them within a minute",
    ]);
    expect(stream().filter((line) => line["event"] === "lab_result_record_requeued")).toEqual([
      expect.objectContaining({
        outcome: "success",
        actor_type: "system",
        target_type: "lab",
        target_id: labId,
      }),
    ]);
  });

  it("requeues every failed write with --all-failed", async () => {
    await failedWrite();
    const { code, lines } = await run("results", "requeue", "--all-failed");
    expect(code).toBe(0);
    expect(lines.join("\n")).toMatch(/^requeued 1 failed result writes/);
  });

  it("leaves a write that has not failed, exit 0", async () => {
    const db = await database();
    const w = await resultsWorld(db);
    const id = await released(db, w);
    const { code, lines } = await run("results", "requeue", id);
    expect(code).toBe(0);
    expect(lines).toEqual(["unchanged: the write of this measurement has not failed"]);
    expect(stream().filter((line) => line["event"] === "lab_result_record_requeued")).toEqual([]);
  });

  it("refuses an unknown measurement id with exit 1", async () => {
    await database();
    const { code, lines } = await run("results", "requeue", "01a1f79f-e2e6-713c-878c-1f1b2f8278c6");
    expect(code).toBe(1);
    expect(lines).toEqual(["refused: no result write for this measurement"]);
  });

  it("refuses a malformed id with exit 1, before the database", async () => {
    const { code, lines } = await run("results", "requeue", "not-a-uuid");
    expect(code).toBe(1);
    expect(lines[0]).toBe("refused: invalid measurement-id");
  });

  it.each([
    [["results"]],
    [["results", "requeue"]],
    [["results", "retry", "x"]],
    [["results", "requeue", "--all-failed", "01a1f79f-e2e6-713c-878c-1f1b2f8278c6"]],
    [["results", "requeue", "a", "b"]],
    [["results", "requeue", "--unknown"]],
  ])("refuses %j with the usage and exit code 2", async (args) => {
    const { code, lines } = await run(...args);
    expect(code).toBe(2);
    expect(lines).toEqual([
      "usage: results requeue <measurement-id> | results requeue --all-failed",
    ]);
  });
});
