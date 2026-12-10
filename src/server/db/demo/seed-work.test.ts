// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The work in the dev-account simulations as `pnpm db:seed` writes it (#383): every state of a
// simulation with work in it, and the app's own rules kept.
import { randomUUID } from "node:crypto";
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { seedStarterCatalogue } from "../../catalogue/starter-set.ts";
import { getSimulationReadiness } from "../../simulations/readiness.ts";
import type { DB } from "../schema.gen.ts";
import { createTestDb } from "../test-db.ts";
import { checkSimulationWork } from "./check-work.ts";
import { DEV_SIMULATION_ACCOUNTS, DEV_SIMULATION_NAMES } from "./dev-simulations.ts";
import { seedDemoData } from "./seed-demo.ts";
import {
  DemoRunningSlotTaken,
  DemoTestsMissing,
  seedDevAccountSimulations,
} from "./seed-dev-simulations.ts";

const NOW = new Date();
let db: Kysely<DB> | undefined;

afterEach(async () => {
  await db?.destroy();
  db = undefined;
});

/** Returns a database with the starter catalogue, the demo set and the three dev accounts. */
async function prepared() {
  const database = await createTestDb();
  db = database;
  await seedStarterCatalogue(database);
  await seedDemoData(database, NOW);
  const teacher = randomUUID();
  for (const [email, role, id] of [
    [DEV_SIMULATION_ACCOUNTS.student, "student", randomUUID()],
    [DEV_SIMULATION_ACCOUNTS.teacher, "teacher", teacher],
    [DEV_SIMULATION_ACCOUNTS.coordinator, "teacher,admin", randomUUID()],
  ] as const) {
    await database
      .insertInto("user")
      .values({ id, name: `Test ${role}`, email, emailVerified: true, role })
      .execute();
  }
  return { database, teacher };
}

async function seeded() {
  const world = await prepared();
  expect(await seedDevAccountSimulations(world.database, NOW)).toBe(true);
  return world;
}

async function simulationId(database: Kysely<DB>, name: string): Promise<string> {
  const row = await database
    .selectFrom("simulations")
    .select("id")
    .where("name", "=", name)
    .executeTakeFirstOrThrow();
  return row.id;
}

/** Counts per lab of the running or finished simulation `name`. */
async function perLab(database: Kysely<DB>, name: string) {
  const id = await simulationId(database, name);
  const { rows } = await sql<{
    lab: string;
    patients: string;
    controls: string;
    released: string;
    measured_open: string;
    requested_open: string;
    repeated: string;
    tolerance_changes: string;
    corrections: string;
    written: string;
    pending: string;
    outside: string;
    inside: string;
  }>`select l.name as lab,
      (select count(*) from patients p where p.lab_id = l.id) as patients,
      (select count(*) from requests r where r.lab_id = l.id and r.kind = 'control') as controls,
      (select count(*) from request_tests rt join requests r on r.id = rt.request_id
        where r.lab_id = l.id and rt.released_at is not null) as released,
      (select count(*) from request_tests rt join requests r on r.id = rt.request_id
        where r.lab_id = l.id and rt.released_at is null
          and exists (select 1 from measurements m where m.request_id = rt.request_id
            and m.test_id = rt.test_id)) as measured_open,
      (select count(*) from request_tests rt join requests r on r.id = rt.request_id
        where r.lab_id = l.id and not exists (select 1 from measurements m
          where m.request_id = rt.request_id and m.test_id = rt.test_id)) as requested_open,
      (select count(*) from (select 1 from measurements m where m.lab_id = l.id
        group by m.request_id, m.test_id having count(*) > 1) t) as repeated,
      (select count(*) - count(distinct test_id) from lab_tolerances t where t.lab_id = l.id)
        as tolerance_changes,
      (select count(*) from record_corrections c where c.lab_id = l.id) as corrections,
      (select count(*) from result_ehr_writes w join measurements m on m.id = w.measurement_id
        where m.lab_id = l.id and w.state = 'written') as written,
      (select count(*) from result_ehr_writes w join measurements m on m.id = w.measurement_id
        where m.lab_id = l.id and w.state = 'pending') as pending,
      (select count(*) from request_tests rt join measurements m on m.id = rt.released_measurement_id
        join lab_tolerances t on t.id = rt.released_tolerance_id
        where m.lab_id = l.id and m.value not between t.lower_limit and t.upper_limit) as outside,
      (select count(*) from request_tests rt join measurements m on m.id = rt.released_measurement_id
        join lab_tolerances t on t.id = rt.released_tolerance_id
        where m.lab_id = l.id and m.value between t.lower_limit and t.upper_limit) as inside
    from labs l where l.simulation_id = ${id} order by l.name`.execute(database);
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, v]) => [key, key === "lab" ? v : Number(v)])),
  );
}

describe("the demo work of the dev-account simulations (#383)", () => {
  it("keeps every rule of the app the services keep (D10, S12, S13, S15, Q-SIM-2)", async () => {
    const { database } = await seeded();
    const ids = await database.selectFrom("simulations").select("id").execute();
    expect(
      await checkSimulationWork(
        database,
        ids.map((row) => row.id),
      ),
    ).toEqual([]);
  });

  it("gives every lab of the running simulation each kind of work", async () => {
    const { database } = await seeded();
    const labs = await perLab(database, DEV_SIMULATION_NAMES.running);
    expect(labs).toHaveLength(2);
    for (const lab of labs) {
      expect(lab).toMatchObject({
        patients: 5,
        controls: 2,
        tolerance_changes: 1,
        corrections: 2,
        pending: 0,
      });
      for (const key of [
        "released",
        "measured_open",
        "requested_open",
        "repeated",
        "written",
        "inside",
        "outside",
      ]) {
        expect(lab[key], `${String(lab["lab"])} ${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("releases everything in the finished simulation and writes every patient's result", async () => {
    const { database } = await seeded();
    const labs = await perLab(database, DEV_SIMULATION_NAMES.finished);
    expect(labs).toHaveLength(2);
    for (const lab of labs) {
      expect(lab).toMatchObject({
        measured_open: 0,
        requested_open: 0,
        pending: 0,
        tolerance_changes: 1,
        corrections: 2,
      });
      expect(lab["released"]).toBe(10);
      // The five patient forms ask for seven tests; the two control forms write nothing (S16).
      expect(lab["written"]).toBe(7);
      expect(lab["repeated"]).toBeGreaterThan(0);
    }
  });

  it("takes minutes from entry to release, never zero (G-01)", async () => {
    const { database } = await seeded();
    const { rows } = await sql<{ shortest: number; longest: number }>`select
        min(extract(epoch from rt.released_at - r.entered_at))::float as shortest,
        max(extract(epoch from rt.released_at - r.entered_at))::float as longest
      from request_tests rt join requests r on r.id = rt.request_id
      where rt.released_at is not null`.execute(database);
    expect(rows[0]?.shortest).toBeGreaterThan(10 * 60);
    expect(rows[0]?.longest).toBeLessThan(2 * 3600);
  });

  it("leaves the server-time triggers on, so a later insert still gets the server's time", async () => {
    const { database } = await seeded();
    const { rows } = await sql<{ tgname: string; tgenabled: string }>`select tgname, tgenabled
      from pg_trigger where tgname in ('requests_entered_at', 'measurements_fixed',
        'request_tests_release', 'measurements_recorded_at') order by tgname`.execute(database);
    expect(rows.map((row) => row.tgenabled)).toEqual(["O", "O", "O", "O"]);
    const request = await database
      .selectFrom("requests")
      .select(["id", "lab_id", "simulation_id"])
      .where("kind", "=", "control")
      .executeTakeFirstOrThrow();
    await expect(
      database
        .updateTable("requests")
        .set({ entered_at: new Date(0) })
        .where("id", "=", request.id)
        .execute(),
    ).rejects.toThrow(/never changes/);
  });

  it("prepares the upcoming simulation so that only the running one holds its start (D10)", async () => {
    const { database, teacher } = await seeded();
    const id = await simulationId(database, DEV_SIMULATION_NAMES.prepared);
    const actor = { id: teacher, roles: ["teacher"] } as const;
    const before = await getSimulationReadiness(database, actor, id);
    expect(before?.startRefusal).toEqual({ error: "another_running" });
    expect(before?.labs).toMatchObject({ count: 1, empty: 0, students: 6 });
    expect(before?.values.tests).toBe(3);
    await database
      .updateTable("simulations")
      .set({ state: "finished", finished_at: sql<Date>`now()` })
      .where("state", "=", "running")
      .execute();
    expect((await getSimulationReadiness(database, actor, id))?.startRefusal).toBeNull();
  });

  it("finds a release moved before its measurement and a correction after a release", async () => {
    const { database } = await seeded();
    const id = await simulationId(database, DEV_SIMULATION_NAMES.finished);
    await sql`alter table request_tests disable trigger request_tests_release`.execute(database);
    await sql`update request_tests set released_at = released_at - interval '1 day'
      where request_id = (select id from requests where simulation_id = ${id}
        order by id limit 1)`.execute(database);
    await sql`update record_corrections set corrected_at = corrected_at + interval '2 hours'
      where simulation_id = ${id}`.execute(database);
    const rules = (await checkSimulationWork(database, [id])).map((v) => v.rule);
    expect(rules).toContain("release_not_after_measurement");
    expect(rules).toContain("correction_out_of_order");
  });

  it("refuses to add the running simulation while another one runs, and writes nothing", async () => {
    const { database } = await prepared();
    await database
      .insertInto("simulations")
      .values({ name: "Someone's running simulation", state: "running", started_at: NOW })
      .execute();
    await expect(seedDevAccountSimulations(database, NOW)).rejects.toThrow(DemoRunningSlotTaken);
    const ours = await database
      .selectFrom("simulations")
      .select("id")
      .where("name", "=", DEV_SIMULATION_NAMES.prepared)
      .execute();
    expect(ours).toEqual([]);
  });

  it("refuses without the starter-set tests the work measures", async () => {
    const { database } = await prepared();
    await database
      .updateTable("catalogue_tests")
      .set({ retired_at: NOW })
      .where("afinion_analyte", "=", "CRP")
      .execute();
    await expect(seedDevAccountSimulations(database, NOW)).rejects.toMatchObject({
      name: DemoTestsMissing.name,
      analytes: ["CRP"],
    });
  });
});
