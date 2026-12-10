// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The host CLI exits as soon as its command is done (#378, Q-REL-1): an operator runs it with
// `docker compose run`, and `pnpm db:reset` chains it, so an open handle would hang both.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "./db/test-db.ts";

const CLI = join(import.meta.dirname, "cli.ts");

/** The most a command may take from its last line of output to its exit (#378). */
const EXIT_AFTER_LAST_LINE_MS = 1000;

interface CliRun {
  code: number | null;
  output: string;
  /** Milliseconds from the last output to the exit. */
  tail: number;
}

/** Runs the CLI as a child process with `DATABASE_URL` and returns how it ended. */
function runCli(args: readonly string[], databaseUrl: string): Promise<CliRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { PATH: process.env["PATH"] ?? "", DATABASE_URL: databaseUrl },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let last = performance.now();
    const take = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      last = performance.now();
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, output, tail: performance.now() - last }));
  });
}

describe("the host CLI exits when its command is done (#378)", () => {
  it("exits 0 within a second of its last line after migrate", async () => {
    const run = await runCli(["migrate"], testDatabaseUrl());
    expect(run.code, run.output).toBe(0);
    expect(run.tail).toBeLessThan(EXIT_AFTER_LAST_LINE_MS);
  }, 30_000);

  it("exits 0 within a second of its last line after prune", async () => {
    const run = await runCli(["prune"], testDatabaseUrl());
    expect(run.code, run.output).toBe(0);
    expect(run.tail).toBeLessThan(EXIT_AFTER_LAST_LINE_MS);
  }, 30_000);

  it("exits 2 at once for an unknown command", async () => {
    const run = await runCli(["no-such-command"], testDatabaseUrl());
    expect(run.code).toBe(2);
    expect(run.tail).toBeLessThan(EXIT_AFTER_LAST_LINE_MS);
  }, 30_000);

  it("exits non-zero within a second of its last line when the database is unreachable", async () => {
    const run = await runCli(["migrate"], "postgres://edulims:edulims@127.0.0.1:1/edulims");
    expect(run.code).not.toBe(0);
    expect(run.tail).toBeLessThan(EXIT_AFTER_LAST_LINE_MS);
  }, 30_000);
});
