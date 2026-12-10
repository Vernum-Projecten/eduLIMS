// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// `results requeue <measurement-id>` and `results requeue --all-failed` of the host CLI
// (src/server/cli.ts, #442): put failed FerroEHR writes back to pending after the fix that made
// them fail. Prints ids and counts only.
import { z } from "zod";
import { hostEnvironment, openDatabase, parseCliArgs } from "../cli/host.ts";
import type { Out } from "../db/migrate.ts";
import { type RequeueTarget, requeueFailedWrites } from "./requeue.ts";

const USAGE = "usage: results requeue <measurement-id> | results requeue --all-failed";

const measurementId = z.uuid();

/** Returns what the arguments target, or `null` for a usage error. */
function targetOf(
  positionals: readonly string[],
  allFailed: boolean,
): RequeueTarget | "bad_id" | null {
  const [action, id, ...extra] = positionals;
  if (action !== "requeue" || extra.length > 0) return null;
  if (allFailed) return id === undefined ? { allFailed: true } : null;
  if (id === undefined) return null;
  const parsed = measurementId.safeParse(id);
  return parsed.success ? { measurementId: parsed.data.toLowerCase() } : "bad_id";
}

/** Requeues failed result writes; returns the exit code. */
export async function resultsCommand(args: readonly string[], out: Out): Promise<number> {
  const parsedArgs = parseCliArgs(args, { "all-failed": { type: "boolean" } });
  if (!parsedArgs) {
    out(USAGE);
    return 2;
  }
  const target = targetOf(parsedArgs.positionals, parsedArgs.values["all-failed"] === true);
  if (target === null) {
    out(USAGE);
    return 2;
  }
  if (target === "bad_id") {
    out("refused: invalid measurement-id");
    out(USAGE);
    return 1;
  }
  const db = openDatabase(hostEnvironment());
  try {
    const outcome = await requeueFailedWrites(db, target);
    switch (outcome.kind) {
      case "requeued":
        out(
          `requeued ${outcome.count} failed result writes; the retry schedule takes them within a minute`,
        );
        return 0;
      case "not_failed":
        out("unchanged: the write of this measurement has not failed");
        return 0;
      case "not_found":
        out("refused: no result write for this measurement");
        return 1;
      default: {
        const unhandled: never = outcome;
        return unhandled;
      }
    }
  } finally {
    await db.destroy();
  }
}
