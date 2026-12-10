// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The demo simulations of the public dev accounts, planned without I/O, one in each state (#383):
// "Demo simulation" runs, with Test Student in Lab Aurora; "Upcoming simulation" is prepared and
// ready to start, with Test Teacher as its only teacher; "Past simulation" is finished. The seed
// looks the users up by e-mail address and passes their ids in. Relative imports: plain Node.
import type { DemoPeople } from "./people.ts";
import type { DemoRandom } from "./random.ts";
import {
  DEMO_LAB_SIZE,
  DEMO_SIMULATION_STUDENTS,
  type DemoSimulations,
  demoSimulation,
  planSimulationActivity,
} from "./simulations.ts";

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** The dev-account simulations by name: the running, the prepared and the finished one. */
export const DEV_SIMULATION_NAMES = {
  running: "Demo simulation",
  prepared: "Upcoming simulation",
  finished: "Past simulation",
} as const;

/** How long before the seed the running simulation started; its work fits well inside. */
export const RUNNING_STARTED_HOURS_AGO = 3;

/** The dev accounts the simulations go to, by their address in `DEV_USERS`. */
export const DEV_SIMULATION_ACCOUNTS = {
  student: "student@example.test",
  teacher: "teacher@example.test",
  coordinator: "teacher-admin@example.test",
} as const;

/** The addresses that wait in a dev-account lab: addresses no other seed uses. */
export const DEV_WAITING_ADDRESSES = [
  "waiting.student.one@example.test",
  "waiting.student.two@example.test",
] as const;

/** The demo students of each dev-account lab, by address. */
export interface DevRoster<T> {
  /** Lab Aurora, beside Test Student. */
  aurora: readonly T[];
  /** Lab Borealis. */
  borealis: readonly T[];
  /** Lab Zenith of the prepared simulation. */
  zenith: readonly T[];
}

/** The ids the seed looked up: the dev accounts and the demo students per lab. */
export interface DevSimulationUsers {
  accounts: Record<keyof typeof DEV_SIMULATION_ACCOUNTS, string>;
  roster: DevRoster<string>;
}

/**
 * Returns the addresses of the demo students the dev-account labs take: unblocked students after
 * the ones the demo simulations use.
 *
 * @throws Error when the demo plan holds too few students.
 */
export function devRoster(people: DemoPeople): DevRoster<string> {
  const free = people.users
    .filter((user) => user.kind === "student" && !user.ban)
    .slice(DEMO_SIMULATION_STUDENTS)
    .map((user) => user.email);
  const aurora = free.slice(0, DEMO_LAB_SIZE - 1);
  const borealis = free.slice(aurora.length, aurora.length + DEMO_LAB_SIZE);
  const zenith = free.slice(
    aurora.length + borealis.length,
    aurora.length + borealis.length + DEMO_LAB_SIZE,
  );
  if (zenith.length < DEMO_LAB_SIZE) {
    throw new Error("The demo plan holds too few students for the dev-account labs.");
  }
  return { aurora, borealis, zenith };
}

/**
 * Plans the dev-account simulations for the reference time `now` (#383). Test Teacher created the
 * running "Demo simulation", with Test Coordinator as a second teacher, Lab Aurora (Test Student
 * and five others) and Lab Borealis (six students and two waiting addresses). Test Teacher alone
 * teaches the prepared "Upcoming simulation" with Lab Zenith, so the last-teacher rule can be
 * tried (#339). Test Coordinator created the finished "Past simulation", with Test Teacher too,
 * whose labs hold the students of Aurora and Borealis: a finished simulation does not count
 * against the one active simulation of a student (#379).
 */
export function planDevAccountSimulations(
  random: DemoRandom,
  now: Date,
  users: DevSimulationUsers,
): DemoSimulations {
  const { student, teacher, coordinator } = users.accounts;
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const pastStart = ago(14 * DAY);
  const simulations = [
    demoSimulation(random, {
      name: DEV_SIMULATION_NAMES.running,
      createdAt: ago(21 * DAY),
      teachers: [teacher, coordinator],
      labs: [
        { name: "Lab Aurora", members: [student, ...users.roster.aurora] },
        { name: "Lab Borealis", members: users.roster.borealis, waiting: DEV_WAITING_ADDRESSES },
      ],
      run: { state: "running", startedAt: ago(RUNNING_STARTED_HOURS_AGO * HOUR), finishedAt: null },
    }),
    demoSimulation(random, {
      name: DEV_SIMULATION_NAMES.prepared,
      createdAt: ago(2 * DAY),
      teachers: [teacher],
      labs: [{ name: "Lab Zenith", members: users.roster.zenith }],
    }),
    demoSimulation(random, {
      name: DEV_SIMULATION_NAMES.finished,
      createdAt: ago(28 * DAY),
      teachers: [coordinator, teacher],
      labs: [
        { name: "Lab Polaris", members: [student, ...users.roster.aurora] },
        { name: "Lab Vega", members: users.roster.borealis },
      ],
      run: {
        state: "finished",
        startedAt: pastStart,
        finishedAt: new Date(pastStart.getTime() + 3 * HOUR),
      },
    }),
  ];
  return { simulations, activity: planSimulationActivity(simulations) };
}
