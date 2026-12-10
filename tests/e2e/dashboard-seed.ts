// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The world of the dashboard journey (D11, #271), written straight into this run's database: a
// running simulation of the seeded teacher with two labs, an answer model of three samples of one
// invented test with its limits, and in the first lab one released result inside the yellow
// limit, one open request; the second lab has one result released outside the red limit. Every
// name and value is invented (Q-PRIV-4).
import { randomInt } from "node:crypto";
import { Kysely, PostgresDialect, sql, type Transaction } from "kysely";
import { Pool } from "pg";
import { withCheckDigit } from "../../src/lib/lab-number.ts";
import type { DB } from "../../src/server/db/schema.gen.ts";
import { finishRunning } from "./running-simulation";

/** What {@link seedDashboard} stored, by name. */
export interface DashboardWorld {
  simulationId: string;
  simulation: string;
  /** The lab with one green and one open cell. */
  first: string;
  /** The lab with one red cell. */
  second: string;
  test: string;
  /** The answer model's sample numbers. */
  samples: readonly [string, string, string];
}

/** Runs `fn` on this run's e2e database. */
async function withDb<T>(fn: (db: Kysely<DB>) => Promise<T>): Promise<T> {
  const url = process.env["EDULIMS_E2E_DATABASE_URL"];
  if (!url) throw new Error("EDULIMS_E2E_DATABASE_URL is not set; playwright.config.ts sets it.");
  const db = new Kysely<DB>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: url, max: 1 }) }),
  });
  try {
    return await fn(db);
  } finally {
    await db.destroy();
  }
}

async function control(
  trx: Kysely<DB> | Transaction<DB>,
  simulationId: string,
  labId: string,
  testId: string,
  sampleNumber: string,
) {
  const { id: requestId } = await trx
    .insertInto("requests")
    .values({ simulation_id: simulationId, lab_id: labId, kind: "control" })
    .returning("id")
    .executeTakeFirstOrThrow();
  await trx
    .insertInto("request_tests")
    .values({ request_id: requestId, test_id: testId })
    .execute();
  const { id: sampleId } = await trx
    .insertInto("samples")
    .values({
      simulation_id: simulationId,
      lab_id: labId,
      request_id: requestId,
      sample_number: sampleNumber,
      material: "plasma",
      lab_number: withCheckDigit(String(randomInt(100_000_000, 1_000_000_000))),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { requestId, sampleId };
}

async function released(
  trx: Kysely<DB> | Transaction<DB>,
  simulationId: string,
  labId: string,
  testId: string,
  sampleNumber: string,
  value: string,
) {
  const { requestId, sampleId } = await control(trx, simulationId, labId, testId, sampleNumber);
  const { id: measurementId } = await trx
    .insertInto("measurements")
    .values({
      simulation_id: simulationId,
      lab_id: labId,
      request_id: requestId,
      test_id: testId,
      sample_id: sampleId,
      value,
      source: "manual",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  const { id: toleranceId } = await trx
    .insertInto("lab_tolerances")
    .values({
      simulation_id: simulationId,
      lab_id: labId,
      test_id: testId,
      lower_limit: "1",
      upper_limit: "20",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await trx
    .updateTable("request_tests")
    .set({ released_measurement_id: measurementId, released_tolerance_id: toleranceId })
    .where("request_id", "=", requestId)
    .where("test_id", "=", testId)
    .execute();
}

/** Stores the dashboard's world under the run-unique `suffix`; an earlier running one ends. */
export function seedDashboard(suffix: string): Promise<DashboardWorld> {
  const world = {
    simulation: `Board journey ${suffix}`,
    first: `Amber Ampoules ${suffix}`,
    second: `Agile Aliquots ${suffix}`,
    test: `Creatinine ${suffix}`,
    samples: [`D-${suffix}-1`, `D-${suffix}-2`, `D-${suffix}-3`] as const,
  };
  return withDb((db) =>
    db.transaction().execute(async (trx) => {
      await finishRunning(trx);
      const teacher = await trx
        .selectFrom("user")
        .select("id")
        .where("email", "=", "teacher@example.test")
        .executeTakeFirstOrThrow();
      const { id: simulationId } = await trx
        .insertInto("simulations")
        .values({
          name: world.simulation,
          created_by: teacher.id,
          state: "running",
          started_at: sql<Date>`now()`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await trx
        .insertInto("simulation_teachers")
        .values({ simulation_id: simulationId, user_id: teacher.id })
        .execute();
      const lab = async (name: string) =>
        (
          await trx
            .insertInto("labs")
            .values({ simulation_id: simulationId, name })
            .returning("id")
            .executeTakeFirstOrThrow()
        ).id;
      const first = await lab(world.first);
      const second = await lab(world.second);
      const { id: testId } = await trx
        .insertInto("catalogue_tests")
        .values({ name: world.test, unit: "mmol/L", material: "plasma", source: "manual" })
        .returning("id")
        .executeTakeFirstOrThrow();
      await trx
        .insertInto("correct_values")
        .values(
          world.samples.map((sampleNumber) => ({
            simulation_id: simulationId,
            test_id: testId,
            sample_number: sampleNumber,
            value: "10",
          })),
        )
        .execute();
      await trx
        .insertInto("simulation_test_limits")
        .values({
          simulation_id: simulationId,
          test_id: testId,
          kind: "absolute",
          yellow_limit: "0.5",
          red_limit: "1",
        })
        .execute();
      await released(trx, simulationId, first, testId, world.samples[0], "10.4");
      await control(trx, simulationId, first, testId, world.samples[1]);
      await released(trx, simulationId, second, testId, world.samples[0], "12");
      return { ...world, simulationId };
    }),
  );
}

/** Releases the first lab's open cell at 10.8, inside the red limit, as its team would. */
export function releaseOpenCell(world: DashboardWorld): Promise<void> {
  return withDb(async (db) => {
    const open = await db
      .selectFrom("samples as s")
      .innerJoin("request_tests as rt", "rt.request_id", "s.request_id")
      .innerJoin("labs as l", "l.id", "s.lab_id")
      .select(["s.id", "s.request_id", "s.lab_id", "s.simulation_id", "rt.test_id"])
      .where("s.sample_number", "=", world.samples[1])
      .where("l.name", "=", world.first)
      .executeTakeFirstOrThrow();
    const { id: measurementId } = await db
      .insertInto("measurements")
      .values({
        simulation_id: open.simulation_id,
        lab_id: open.lab_id,
        request_id: open.request_id,
        test_id: open.test_id,
        sample_id: open.id,
        value: "10.8",
        source: "manual",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const tolerance = await db
      .selectFrom("lab_tolerances")
      .select("id")
      .where("lab_id", "=", open.lab_id)
      .executeTakeFirstOrThrow();
    await db
      .updateTable("request_tests")
      .set({ released_measurement_id: measurementId, released_tolerance_id: tolerance.id })
      .where("request_id", "=", open.request_id)
      .execute();
  });
}

/**
 * Releases two exact results in the second lab, on the second and third sample, so it has more
 * green than the first lab and moves to the top of the leaderboard.
 */
export function overtakeWithSecond(world: DashboardWorld): Promise<void> {
  return withDb(async (db) => {
    const lab = await db
      .selectFrom("labs")
      .select(["id", "simulation_id"])
      .where("name", "=", world.second)
      .executeTakeFirstOrThrow();
    const test = await db
      .selectFrom("catalogue_tests")
      .select("id")
      .where("name", "=", world.test)
      .executeTakeFirstOrThrow();
    await released(db, lab.simulation_id, lab.id, test.id, world.samples[1], "10");
    await released(db, lab.simulation_id, lab.id, test.id, world.samples[2], "10");
  });
}
