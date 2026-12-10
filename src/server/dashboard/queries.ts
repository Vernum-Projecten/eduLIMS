// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The teacher dashboard's read (D11, D13, G-01, G-03, #271, #386). One simulation runs at a time,
// and the board shows it to the teachers it has: the teacher row of the session user is part of
// the query, so anyone else reads nothing of it. The data comes from the eduLIMS database (the
// times, the released values, the correct values and the limits); FerroEHR is not read.
import "@tanstack/react-start/server-only";
import type { Kysely, Transaction } from "kysely";
import { type AccuracyLimits, asCorrectValue, parseLimitKind } from "../../lib/correct-values.ts";
import { accuracyStatus, median, turnaroundMs } from "../../lib/dashboard.ts";
import type {
  BoardCell,
  BoardColumn,
  BoardLab,
  TeacherDashboard,
} from "../../lib/dashboard-board.ts";
import type { DB } from "../db/schema.gen.ts";
import type { SimulationActor } from "../simulations/access.ts";
import { readRunningSimulation } from "./running.ts";

type Reader = Kysely<DB> | Transaction<DB>;

/**
 * The simulation, its state and the actor's teacher row as one subquery, added to every read of
 * the board: each statement sees the simulation running and taught by the actor, or returns
 * nothing (D11). A teacher removed or a finish committed between two reads leaks nothing.
 */
function taughtAndRunning(db: Reader, simulationId: string, actorId: string) {
  return db
    .selectFrom("simulation_teachers as st")
    .innerJoin("simulations as ss", "ss.id", "st.simulation_id")
    .select("st.user_id")
    .where("st.simulation_id", "=", simulationId)
    .where("st.user_id", "=", actorId)
    .where("ss.state", "=", "running");
}

/**
 * The key of a board column: the test and the sample number regardless of case. The test id is
 * a UUID of fixed length, so the key is unambiguous without a separator the wire could change.
 */
export function columnKey(sampleNumber: string, testId: string): string {
  return `${testId}:${sampleNumber.toLowerCase()}`;
}

function logoVersion(sha256: Buffer | null): string | null {
  return sha256 === null ? null : sha256.toString("hex").slice(0, 16);
}

function limitsOf(row: {
  kind: string | null;
  yellow_limit: string | null;
  red_limit: string | null;
}): AccuracyLimits | null {
  const kind = parseLimitKind(row.kind);
  if (kind === undefined || row.yellow_limit === null || row.red_limit === null) return null;
  return { kind, yellow: row.yellow_limit, red: row.red_limit };
}

/** A column with the teacher's limits of its test (D13), which stay on the server. */
interface Column {
  board: BoardColumn;
  limits: AccuracyLimits | null;
}

/** The answer model of a simulation (#401): its correct values with their tests and limits. */
async function readColumns(db: Reader, simulationId: string, actorId: string): Promise<Column[]> {
  const rows = await db
    .selectFrom("correct_values as cv")
    .innerJoin("catalogue_tests as t", "t.id", "cv.test_id")
    .leftJoin("simulation_test_limits as l", (join) =>
      join.onRef("l.simulation_id", "=", "cv.simulation_id").onRef("l.test_id", "=", "cv.test_id"),
    )
    .select([
      "cv.sample_number",
      "cv.test_id",
      "cv.value",
      "t.name",
      "t.unit",
      "l.kind",
      "l.yellow_limit",
      "l.red_limit",
    ])
    .where("cv.simulation_id", "=", simulationId)
    .where((eb) => eb.exists(taughtAndRunning(db, simulationId, actorId)))
    .orderBy("cv.sample_number")
    .orderBy("t.name")
    .orderBy("cv.test_id")
    .execute();
  return rows.map((row) => ({
    board: {
      key: columnKey(row.sample_number, row.test_id),
      sampleNumber: row.sample_number,
      testName: row.name,
      unit: row.unit,
      correctValue: asCorrectValue(String(row.value)),
    },
    limits: limitsOf(row),
  }));
}

/** One requested test of a sample of a lab in the answer model, with its measurements and release. */
export interface RequestedRow {
  lab_id: string;
  request_id: string;
  entered_at: Date;
  sample_number: string;
  test_id: string;
  released_at: Date | null;
  released_value: string | null;
  measurements: string | null;
}

/**
 * Reads every requested test of every sample in the simulation's labs that has a correct value,
 * with the number of its measurements of that sample and the value it released from that sample,
 * ordered so the first row of a cell is the earliest request (by its time of entry, then id).
 * The rows are bounded by the answer model: a request outside it returns nothing. Requests are
 * reached through the simulation's labs (`requests_lab_id_idx`), and the correct value through
 * `correct_values_key`; the measurements are counted once, grouped per sample and test.
 */
export function readRequested(
  db: Reader,
  simulationId: string,
  actorId: string,
): Promise<RequestedRow[]> {
  const requestsOfSimulation = db
    .selectFrom("requests as sr")
    .innerJoin("labs as sl", "sl.id", "sr.lab_id")
    .select("sr.id")
    .where("sl.simulation_id", "=", simulationId);
  return db
    .selectFrom("labs as l")
    .innerJoin("requests as r", "r.lab_id", "l.id")
    .innerJoin("samples as s", "s.request_id", "r.id")
    .innerJoin("request_tests as rt", "rt.request_id", "r.id")
    .innerJoin("correct_values as cv", (join) =>
      join
        .on("cv.simulation_id", "=", simulationId)
        .onRef("cv.test_id", "=", "rt.test_id")
        .on((eb) =>
          eb(eb.fn("lower", ["cv.sample_number"]), "=", eb.fn("lower", ["s.sample_number"])),
        ),
    )
    .leftJoin("measurements as released", (join) =>
      join
        .onRef("released.id", "=", "rt.released_measurement_id")
        .onRef("released.sample_id", "=", "s.id"),
    )
    .leftJoin(
      (eb) =>
        eb
          .selectFrom("measurements as m")
          .select((mb) => ["m.sample_id", "m.test_id", mb.fn.countAll<string>().as("n")])
          .where("m.request_id", "in", requestsOfSimulation)
          .groupBy(["m.sample_id", "m.test_id"])
          .as("counted"),
      (join) =>
        join.onRef("counted.sample_id", "=", "s.id").onRef("counted.test_id", "=", "rt.test_id"),
    )
    .select((eb) => [
      "r.lab_id",
      "r.id as request_id",
      "r.entered_at",
      "s.sample_number",
      "rt.test_id",
      "rt.released_at",
      eb.cast<string | null>("released.value", "text").as("released_value"),
      "counted.n as measurements",
    ])
    .where("l.simulation_id", "=", simulationId)
    .where((eb) => eb.exists(taughtAndRunning(db, simulationId, actorId)))
    .orderBy("r.entered_at")
    .orderBy("r.id")
    .orderBy("s.id")
    .execute();
}

/** The tests the teams recorded as not offered (#398): the names per request, the count per lab. */
interface NotOffered {
  byRequest: ReadonlyMap<string, readonly string[]>;
  byLab: ReadonlyMap<string, number>;
}

/**
 * Reads the tests the simulation's labs recorded as not offered (#398), the names in the order
 * the team typed them, through the labs (`request_tests_not_offered_lab_id_idx`). The dashboard
 * counts them and judges nothing (Q-SIM-1, W7).
 */
async function readNotOffered(
  db: Reader,
  simulationId: string,
  actorId: string,
): Promise<NotOffered> {
  const rows = await db
    .selectFrom("request_tests_not_offered as n")
    .innerJoin("labs as l", "l.id", "n.lab_id")
    .select(["n.request_id", "n.lab_id", "n.name"])
    .where("l.simulation_id", "=", simulationId)
    .where((eb) => eb.exists(taughtAndRunning(db, simulationId, actorId)))
    .orderBy("n.request_id")
    .orderBy("n.position")
    .execute();
  const byRequest = new Map<string, string[]>();
  const byLab = new Map<string, number>();
  for (const row of rows) {
    const names = byRequest.get(row.request_id) ?? [];
    names.push(row.name);
    byRequest.set(row.request_id, names);
    byLab.set(row.lab_id, (byLab.get(row.lab_id) ?? 0) + 1);
  }
  return { byRequest, byLab };
}

/**
 * Returns the cell of one request for one column from its rows, one per sample with that number:
 * released when a sample of the request carries the released measurement, measured when any
 * carries a measurement, open otherwise.
 */
function cellOf(
  rows: readonly RequestedRow[],
  column: Column,
  notOffered: NotOffered["byRequest"],
): BoardCell | undefined {
  const [first] = rows;
  if (first === undefined) return undefined;
  const enteredAt = first.entered_at.toISOString();
  const base = {
    key: column.board.key,
    enteredAt,
    notOffered: notOffered.get(first.request_id) ?? [],
  };
  const released = rows.find((row) => row.released_at !== null && row.released_value !== null);
  if (released?.released_at && released.released_value !== null) {
    const releasedAt = released.released_at.toISOString();
    return {
      ...base,
      state: "released",
      value: released.released_value,
      releasedAt,
      turnaroundMs: turnaroundMs(enteredAt, releasedAt),
      status:
        column.limits === null
          ? null
          : accuracyStatus(released.released_value, column.board.correctValue, column.limits),
    };
  }
  const measured = rows.some((row) => Number(row.measurements ?? 0) > 0);
  return { ...base, state: measured ? "measured" : "open" };
}

/** Returns the summary of a lab's cells: the colours, released of requested, the median (G-01). */
function summaryOf(cells: readonly BoardCell[]): BoardLab["summary"] {
  const released = cells.flatMap((cell) => (cell.state === "released" ? [cell] : []));
  const count = (status: string) => released.filter((cell) => cell.status === status).length;
  return {
    green: count("green"),
    yellow: count("yellow"),
    red: count("red"),
    released: released.length,
    requested: cells.length,
    medianTurnaroundMs: median(released.map((cell) => cell.turnaroundMs)),
  };
}

/**
 * Returns the teacher dashboard: the running simulation's board when the actor teaches it,
 * `none` when no simulation runs, and `not_taught` when one runs that the actor does not teach,
 * without its name. A lab's cell for a sample and test is its earliest request that has both;
 * a request for a sample or test outside the answer model has no column. Every read carries the
 * teacher row and the running state ({@link taughtAndRunning}), so a teacher removed or a finish
 * committed during the read leaks nothing.
 *
 * @param now - The server's time of the read, which the screen counts open cells from.
 * @throws AuthError 403 without the app role teacher.
 */
export async function readTeacherDashboard(
  db: Kysely<DB>,
  actor: SimulationActor,
  now: Date,
): Promise<TeacherDashboard> {
  const running = await readRunningSimulation(db, actor);
  if (running.kind !== "running") return running;
  const { simulation } = running;
  const [columns, labs, requested, notOffered] = await Promise.all([
    readColumns(db, simulation.id, actor.id),
    db
      .selectFrom("labs")
      .leftJoin("lab_logos", "lab_logos.lab_id", "labs.id")
      .select(["labs.id", "labs.name", "lab_logos.sha256"])
      .where("labs.simulation_id", "=", simulation.id)
      .where((eb) => eb.exists(taughtAndRunning(db, simulation.id, actor.id)))
      .orderBy("labs.name")
      .orderBy("labs.id")
      .execute(),
    readRequested(db, simulation.id, actor.id),
    readNotOffered(db, simulation.id, actor.id),
  ]);
  const byKey = new Map(columns.map((column) => [column.board.key, column]));
  // Per lab and column, the rows of the lab's earliest request for it (rows come in entry order).
  type Chosen = { column: Column; rows: RequestedRow[] };
  const chosen = new Map<string, Map<string, Chosen>>();
  for (const row of requested) {
    const column = byKey.get(columnKey(row.sample_number, row.test_id));
    if (!column) continue;
    const ofLab = chosen.get(row.lab_id) ?? new Map<string, Chosen>();
    chosen.set(row.lab_id, ofLab);
    const entry = ofLab.get(column.board.key);
    if (entry === undefined) ofLab.set(column.board.key, { column, rows: [row] });
    else if (entry.rows[0]?.request_id === row.request_id) entry.rows.push(row);
  }
  const cellsOf = (labId: string): BoardCell[] =>
    [...(chosen.get(labId)?.values() ?? [])].flatMap(({ column, rows }) => {
      const cell = cellOf(rows, column, notOffered.byRequest);
      return cell ? [cell] : [];
    });
  return {
    kind: "running",
    simulation,
    readAt: now.toISOString(),
    columns: columns.map((column) => column.board),
    labs: labs.map((lab) => {
      const ofLab = cellsOf(lab.id);
      return {
        labId: lab.id,
        name: lab.name,
        logoVersion: logoVersion(lab.sha256),
        cells: ofLab,
        summary: summaryOf(ofLab),
        notOffered: notOffered.byLab.get(lab.id) ?? 0,
      };
    }),
  };
}
