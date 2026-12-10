// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The rules of the app that a seed's direct writes must keep and that no single constraint
// holds (#383): the order of the server-taken times, the tolerance in force at a release, the
// record write of a patient's release, corrections only before the first release, and the
// one-at-a-time rules of simulations and students. The seed runs it before its commit and the
// tests run it on the seeded database. Relative imports: plain Node.
import { type Kysely, type RawBuilder, sql } from "kysely";
import { isLabNumber } from "../../../lib/lab-number.ts";
import type { DB } from "../schema.gen.ts";

/** A rule the data breaks, and how many rows break it. */
export interface WorkViolation {
  rule: string;
  rows: number;
}

/** The rules, each a query that counts the rows of the given simulations that break it. */
const RULES: Readonly<Record<string, (ids: readonly string[]) => RawBuilder<unknown>>> = {
  // NOTE: D11, #386; the partial unique index holds it too, checked here for a clear report.
  two_running: () => sql`select greatest(count(*) - 1, 0) as n from simulations
    where state = 'running'`,
  // NOTE: S10, #379; the trigger checks new rows only.
  student_in_two_active_simulations: () => sql`select count(*) as n from (
    select m.user_id from lab_members m join simulations s on s.id = m.simulation_id
    where s.state <> 'finished' group by m.user_id having count(*) > 1) t`,
  lab_number_invalid: (ids) => sql`select count(*) as n from samples
    where simulation_id = any(${ids}::uuid[]) and not lab_number_is_valid(lab_number)`,
  work_before_start: (ids) => sql`select
    (select count(*) from requests r join simulations s on s.id = r.simulation_id
      where s.id = any(${ids}::uuid[]) and (s.started_at is null or r.entered_at < s.started_at))
    + (select count(*) from lab_tolerances t join simulations s on s.id = t.simulation_id
      where s.id = any(${ids}::uuid[]) and (s.started_at is null or t.set_at < s.started_at))
    as n`,
  values_or_limits_missing: (ids) => sql`select count(*) as n from simulations s
    where s.id = any(${ids}::uuid[]) and s.state <> 'prepared' and (
      not exists (select 1 from correct_values v where v.simulation_id = s.id)
      or exists (select 1 from correct_values v
        left join simulation_test_limits l on l.simulation_id = v.simulation_id
          and l.test_id = v.test_id
        where v.simulation_id = s.id and l.test_id is null))`,
  patient_after_request: (ids) => sql`select count(*) as n from requests r
    join patients p on p.id = r.patient_id
    where r.simulation_id = any(${ids}::uuid[]) and p.created_at > r.entered_at`,
  measurement_not_after_entry: (ids) => sql`select count(*) as n from measurements m
    join requests r on r.id = m.request_id join simulations s on s.id = m.simulation_id
    where m.simulation_id = any(${ids}::uuid[])
      and (m.recorded_at <= r.entered_at or m.recorded_at > coalesce(s.finished_at, now()))`,
  release_not_after_measurement: (ids) => sql`select count(*) as n from request_tests rt
    join measurements m on m.id = rt.released_measurement_id
    join simulations s on s.id = m.simulation_id
    where m.simulation_id = any(${ids}::uuid[])
      and (rt.released_at <= m.recorded_at or rt.released_at > coalesce(s.finished_at, now()))`,
  // NOTE: S13, S15; the release keeps the tolerance that was the lab's newest at its time.
  release_tolerance_not_in_force: (ids) => sql`select count(*) as n from request_tests rt
    join requests r on r.id = rt.request_id
    where r.simulation_id = any(${ids}::uuid[]) and rt.released_at is not null
      and rt.released_tolerance_id is distinct from (
        select t.id from lab_tolerances t
        where t.lab_id = r.lab_id and t.test_id = rt.test_id and t.set_at <= rt.released_at
        order by t.set_at desc, t.id desc limit 1)`,
  // NOTE: S15, #148; a patient's release has one record write, a control's none (S16).
  release_record_mismatch: (ids) => sql`select count(*) as n from request_tests rt
    join requests r on r.id = rt.request_id
    left join patients p on p.id = r.patient_id
    left join result_ehr_writes w on w.measurement_id = rt.released_measurement_id
    where r.simulation_id = any(${ids}::uuid[]) and rt.released_at is not null
      and ((r.kind = 'patient') <> (w.measurement_id is not null)
        or (r.kind = 'patient' and p.ehr_id is null)
        or w.created_at < rt.released_at or w.written_at < rt.released_at)`,
  // NOTE: S11, S12; a record is corrected only after its entry and before its first release.
  correction_out_of_order: (ids) => sql`select count(*) as n from record_corrections c
    left join patients p on p.id = c.patient_id
    left join requests r on r.id = c.request_id
    where c.simulation_id = any(${ids}::uuid[])
      and (c.corrected_at < coalesce(r.entered_at, p.created_at)
        or c.corrected_at >= coalesce((select min(rt.released_at) from request_tests rt
          join requests q on q.id = rt.request_id
          where q.id = c.request_id or q.patient_id = c.patient_id), 'infinity'))`,
};

/**
 * Returns the rules the simulations `simulationIds` break, with a count each; an empty list when
 * they keep every one. The rules of one running simulation and one active simulation per student
 * are checked across the whole database.
 */
export async function checkSimulationWork(
  db: Kysely<DB>,
  simulationIds: readonly string[],
): Promise<WorkViolation[]> {
  const violations: WorkViolation[] = [];
  for (const [rule, query] of Object.entries(RULES)) {
    const result = await query(simulationIds).execute(db);
    const [row] = result.rows;
    const n = row !== null && typeof row === "object" && "n" in row ? Number(row.n) : Number.NaN;
    if (n !== 0) violations.push({ rule, rows: n });
  }
  if (simulationIds.length === 0) return violations;
  const numbers = await db
    .selectFrom("samples")
    .select("lab_number")
    .where("simulation_id", "in", simulationIds)
    .execute();
  const invalid = numbers.filter((row) => !isLabNumber(row.lab_number)).length;
  if (invalid > 0) violations.push({ rule: "lab_number_check_digit", rows: invalid });
  return violations;
}

/** Thrown when seeded work breaks a rule of the app; the seed's transaction rolls back. */
export class DemoWorkInvalid extends Error {
  override readonly name = "DemoWorkInvalid";

  /** The rules broken, with their counts. */
  readonly violations: readonly WorkViolation[];

  constructor(violations: readonly WorkViolation[]) {
    super(
      `The demo work breaks ${violations.length} rule(s): ${violations
        .map((violation) => `${violation.rule} (${violation.rows})`)
        .join(", ")}`,
    );
    this.violations = violations;
  }
}
