// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Writes the dev-account simulations of `pnpm db:seed` with their work in one transaction, once:
// when the first simulation exists, the database already holds them. Relative imports: plain Node.
import type { Kysely, Transaction } from "kysely";
import type { DB } from "../schema.gen.ts";
import { checkSimulationWork, DemoWorkInvalid } from "./check-work.ts";
import {
  DEV_SIMULATION_ACCOUNTS,
  type DevRoster,
  devRoster,
  planDevAccountSimulations,
} from "./dev-simulations.ts";
import { insertDemoWork } from "./insert-work.ts";
import { demoRandom } from "./random.ts";
import { DEMO_SEED, planDemoData } from "./seed-demo.ts";
import { insertSimulations } from "./simulations.ts";
import { DEMO_ANALYTES, type DemoAnalyte } from "./work-forms.ts";
import { planDemoWork } from "./work-plan.ts";

/** Thrown when a dev account or a demo student the simulations need is not in the database. */
export class DevSimulationUsersMissing extends Error {
  override readonly name = "DevSimulationUsersMissing";

  /** How many of the needed users the database lacks. */
  readonly missing: number;

  constructor(missing: number) {
    super(
      `${missing} of the users the dev-account simulations need are missing; ` +
        "seed the dev users and the demo set first.",
    );
    this.missing = missing;
  }
}

/** Thrown when the catalogue lacks an active starter-set test the demo work measures. */
export class DemoTestsMissing extends Error {
  override readonly name = "DemoTestsMissing";

  /** The Afinion 2 analytes without an active catalogue test. */
  readonly analytes: readonly DemoAnalyte[];

  constructor(analytes: readonly DemoAnalyte[]) {
    super(
      `The catalogue has no active test for ${analytes.join(", ")}; ` +
        "the demo work needs the Afinion 2 starter set (reset the database and seed again).",
    );
    this.analytes = analytes;
  }
}

/** Thrown when a simulation runs already: one runs at a time (D11, #386), and the demo needs it. */
export class DemoRunningSlotTaken extends Error {
  override readonly name = "DemoRunningSlotTaken";

  constructor() {
    super(
      "A simulation is running already, so the running demo simulation cannot be added; " +
        "finish it, or reset the database and seed again.",
    );
  }
}

/** Returns the ids of the active starter-set tests the demo work measures, by analyte. */
async function demoTestIds(trx: Transaction<DB>): Promise<Record<DemoAnalyte, string>> {
  const rows = await trx
    .selectFrom("catalogue_tests")
    .select(["id", "afinion_analyte"])
    .where("afinion_analyte", "in", [...DEMO_ANALYTES])
    .where("retired_at", "is", null)
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  const found = new Map<string, string>();
  for (const row of rows) {
    if (row.afinion_analyte !== null && !found.has(row.afinion_analyte)) {
      found.set(row.afinion_analyte, row.id);
    }
  }
  const missing = DEMO_ANALYTES.filter((analyte) => !found.has(analyte));
  const [HbA1c, CRP, Chol] = DEMO_ANALYTES.map((analyte) => found.get(analyte));
  if (missing.length > 0 || HbA1c === undefined || CRP === undefined || Chol === undefined) {
    throw new DemoTestsMissing(missing);
  }
  return { HbA1c, CRP, Chol };
}

/**
 * Writes the dev-account simulations planned for `now` with their work (#383), unless they are
 * already there. Runs after the dev users, the starter catalogue and the demo set exist. The work
 * is checked against the app's rules before the commit; nothing is written to FerroEHR.
 *
 * @returns whether this call wrote them.
 * @throws {@link DevSimulationUsersMissing} when a dev account or a demo student is missing.
 * @throws {@link DemoRunningSlotTaken} when another simulation runs.
 * @throws {@link DemoTestsMissing} when the catalogue lacks a starter-set test.
 * @throws {@link DemoWorkInvalid} when the work breaks a rule of the app.
 */
export async function seedDevAccountSimulations(db: Kysely<DB>, now: Date): Promise<boolean> {
  const roster = devRoster(planDemoData(now).people);
  const emails = [
    ...Object.values(DEV_SIMULATION_ACCOUNTS),
    ...roster.aurora,
    ...roster.borealis,
    ...roster.zenith,
  ];
  return db.transaction().execute(async (trx) => {
    const rows = await trx
      .selectFrom("user")
      .select(["id", "email"])
      .where("email", "in", emails)
      .execute();
    const ids = new Map(rows.map((row) => [row.email, row.id]));
    const missing = emails.filter((email) => !ids.has(email)).length;
    const idOf = (email: string) => {
      const id = ids.get(email);
      if (id === undefined) throw new DevSimulationUsersMissing(missing);
      return id;
    };
    const idsOf = (list: readonly string[]) => list.map(idOf);
    const users = {
      accounts: {
        student: idOf(DEV_SIMULATION_ACCOUNTS.student),
        teacher: idOf(DEV_SIMULATION_ACCOUNTS.teacher),
        coordinator: idOf(DEV_SIMULATION_ACCOUNTS.coordinator),
      },
      roster: {
        aurora: idsOf(roster.aurora),
        borealis: idsOf(roster.borealis),
        zenith: idsOf(roster.zenith),
      } satisfies DevRoster<string>,
    };
    // A source of its own, so these ids never shift those of the demo set.
    const plan = planDevAccountSimulations(demoRandom(DEMO_SEED + 2), now, users);
    const first = plan.simulations[0];
    if (!first) return false;
    const exists = await trx
      .selectFrom("simulations")
      .select("id")
      .where("id", "=", first.id)
      .executeTakeFirst();
    if (exists) return false;
    const running = await trx
      .selectFrom("simulations")
      .select("id")
      .where("state", "=", "running")
      .executeTakeFirst();
    if (running) throw new DemoRunningSlotTaken();
    const tests = await demoTestIds(trx);
    await insertSimulations(trx, plan);
    // A source of its own, so the work never shifts the ids of the simulations.
    await insertDemoWork(trx, planDemoWork(demoRandom(DEMO_SEED + 3), plan.simulations, tests));
    const violations = await checkSimulationWork(
      trx,
      plan.simulations.map((simulation) => simulation.id),
    );
    if (violations.length > 0) throw new DemoWorkInvalid(violations);
    return true;
  });
}
