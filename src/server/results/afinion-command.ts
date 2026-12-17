// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// `afinion ingest` of the host CLI (src/server/cli.ts): reads one HL7 v2 message on stdin and
// stores its results as measurements. Prints ids and reason codes only, never a value.
import { text } from "node:stream/consumers";
import { hostEnvironment, openDatabase } from "../cli/host.ts";
import type { Out } from "../db/migrate.ts";
import { ingestAfinionMessage } from "./afinion-ingest.ts";

const USAGE = "usage: afinion ingest < message.hl7";

/** The largest message read; an Afinion 2 result is a few hundred bytes. */
const MAX_MESSAGE_LENGTH = 64 * 1024;

/** Ingests one Afinion 2 message from stdin; returns the exit code. */
export async function afinionCommand(
  args: readonly string[],
  out: Out,
  input: () => Promise<string> = () => text(process.stdin),
): Promise<number> {
  if (args.length !== 1 || args[0] !== "ingest") {
    out(USAGE);
    return 2;
  }
  const message = await input();
  if (message.length > MAX_MESSAGE_LENGTH) {
    out("refused: message too large");
    return 1;
  }
  const db = openDatabase(hostEnvironment());
  try {
    const outcome = await ingestAfinionMessage(db, message);
    if (outcome.kind === "ignored") {
      out(`ignored: ${outcome.reason}`);
      return 0;
    }
    out(`lab ${outcome.labId}, request ${outcome.requestId}`);
    for (const observation of outcome.observations) {
      out(
        observation.outcome === "stored"
          ? `stored: ${observation.analyte} as measurement ${observation.measurementId}`
          : `skipped: ${observation.analyte} (${observation.reason})`,
      );
    }
    return 0;
  } finally {
    await db.destroy();
  }
}
