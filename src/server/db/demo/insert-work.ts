// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Writes the planned demo work (#383) inside the seed's transaction. Every row goes in with the
// triggers and constraints on, so the database checks it as it checks the services' writes: the
// server-taken times, the lab keys, the Damm check digit, the release's tolerance of its own lab
// and test. Only then does the seed move the server-taken times to the planned ones (see
// {@link shiftServerTimes}). Writes nothing to FerroEHR. Relative imports: plain Node.
import { type Kysely, sql } from "kysely";
import { recordAudit } from "../../audit/record.ts";
import { correctionChangesSchema } from "../../lab-records/corrections.ts";
import { finalResultContributionUid } from "../../openehr/contribution.ts";
import type { DB } from "../schema.gen.ts";
import type { DemoWork } from "./work-types.ts";

/** The server-time triggers the seed sets aside while it moves the times, by table. */
const TIME_TRIGGERS = [
  ["requests", "requests_entered_at"],
  ["measurements", "measurements_fixed"],
  ["request_tests", "request_tests_release"],
] as const;

async function insertTeacherWork(trx: Kysely<DB>, work: DemoWork): Promise<void> {
  if (work.correctValues.length > 0) {
    await trx
      .insertInto("correct_values")
      .values(
        work.correctValues.map((row) => ({
          id: row.id,
          simulation_id: row.simulationId,
          test_id: row.testId,
          sample_number: row.sampleNumber,
          value: row.value,
          created_by: row.by,
          created_at: row.at,
          updated_by: row.by,
          updated_at: row.at,
        })),
      )
      .execute();
  }
  if (work.limits.length > 0) {
    await trx
      .insertInto("simulation_test_limits")
      .values(
        work.limits.map((row) => ({
          simulation_id: row.simulationId,
          test_id: row.testId,
          kind: row.kind,
          yellow_limit: row.yellow,
          red_limit: row.red,
          updated_by: row.by,
          updated_at: row.at,
        })),
      )
      .execute();
  }
}

async function insertRecords(trx: Kysely<DB>, work: DemoWork): Promise<void> {
  await trx
    .insertInto("lab_tolerances")
    .values(
      work.tolerances.map((row) => ({
        id: row.id,
        simulation_id: row.simulationId,
        lab_id: row.labId,
        test_id: row.testId,
        lower_limit: row.lower,
        upper_limit: row.upper,
        set_by: row.by,
        set_at: row.at,
      })),
    )
    .execute();
  await trx
    .insertInto("patients")
    .values(
      work.patients.map((row) => ({
        id: row.id,
        simulation_id: row.simulationId,
        lab_id: row.labId,
        name: row.name,
        date_of_birth: row.dateOfBirth,
        sex: row.sex,
        identifier: row.identifier,
        ehr_id: row.ehrId,
        created_by: row.by,
        created_at: row.at,
        updated_by: row.by,
        updated_at: row.updatedAt,
      })),
    )
    .execute();
  // The trigger `requests_entered_at` takes the transaction's clock here, whatever is sent.
  await trx
    .insertInto("requests")
    .values(
      work.requests.map((row) => ({
        id: row.id,
        simulation_id: row.simulationId,
        lab_id: row.labId,
        kind: row.kind,
        patient_id: row.patientId,
        requester: row.requester,
        phone_through: row.phoneThrough,
        remarks: row.remarks,
        created_by: row.by,
        updated_by: row.updatedBy,
        updated_at: row.updatedAt,
      })),
    )
    .execute();
  await trx
    .insertInto("request_tests")
    .values(
      work.requests.flatMap((row) =>
        row.testIds.map((testId) => ({ request_id: row.id, test_id: testId })),
      ),
    )
    .execute();
  const notOffered = work.requests.flatMap((row) =>
    row.notOffered.map((name, position) => ({
      lab_id: row.labId,
      request_id: row.id,
      position,
      name,
      remark: null,
    })),
  );
  if (notOffered.length > 0) {
    await trx.insertInto("request_tests_not_offered").values(notOffered).execute();
  }
  await trx
    .insertInto("samples")
    .values(
      work.requests.map((row) => ({
        id: row.sample.id,
        simulation_id: row.simulationId,
        lab_id: row.labId,
        request_id: row.id,
        sample_number: row.sample.sampleNumber,
        material: row.sample.material,
        lab_number: row.sample.labNumber,
        created_by: row.by,
        created_at: row.enteredAt,
        updated_by: row.by,
        updated_at: row.enteredAt,
      })),
    )
    .execute();
  await trx
    .insertInto("record_corrections")
    .values(
      work.corrections.map((row) => ({
        id: row.id,
        simulation_id: row.simulationId,
        lab_id: row.labId,
        patient_id: row.target.kind === "patient" ? row.target.patientId : null,
        request_id: row.target.kind === "request" ? row.target.requestId : null,
        corrected_by: row.by,
        corrected_at: row.at,
        changes: JSON.stringify(correctionChangesSchema.parse(row.changes)),
      })),
    )
    .execute();
}

async function insertResults(trx: Kysely<DB>, work: DemoWork): Promise<void> {
  // The trigger `measurements_recorded_at` takes the database clock here.
  await trx
    .insertInto("measurements")
    .values(
      work.measurements.map((row) => ({
        id: row.id,
        simulation_id: row.simulationId,
        lab_id: row.labId,
        request_id: row.requestId,
        test_id: row.testId,
        sample_id: row.sampleId,
        value: row.value,
        source: "manual",
        recorded_by: row.by,
      })),
    )
    .execute();
  for (const row of work.releases) {
    // The release as `releaseResult` stores it: the trigger checks the tolerance and sets the time.
    const stored = await trx
      .updateTable("request_tests")
      .set({
        released_measurement_id: row.measurementId,
        released_tolerance_id: row.toleranceId,
        released_by: row.by,
      })
      .where("request_id", "=", row.requestId)
      .where("test_id", "=", row.testId)
      .where("released_at", "is", null)
      .returning("released_at")
      .executeTakeFirst();
    if (!stored?.released_at) throw new Error("a demo release stored no time of release");
  }
  const writes = work.releases.flatMap((row) => {
    const record = row.record;
    if (record === null) return [];
    const next = new Date(row.at.getTime() + 60_000);
    const common = {
      measurement_id: row.measurementId,
      contribution_uid: finalResultContributionUid(row.measurementId),
      created_at: row.at,
      next_attempt_at: next,
    };
    return record.state === "written"
      ? [
          {
            ...common,
            state: "written",
            version_uid: record.versionUid,
            attempts: 1,
            written_at: record.writtenAt,
          },
        ]
      : [{ ...common, state: "pending", attempts: 0 }];
  });
  if (writes.length > 0) await trx.insertInto("result_ehr_writes").values(writes).execute();
}

/**
 * Moves the times the triggers took from the seed's transaction clock to the planned ones: the
 * entry of each request, the recording of each measurement and each release. Inside the seed's
 * transaction it sets aside only the three triggers that guard these times, changes only these
 * columns, and turns the triggers on again before the commit; a failure rolls the whole seed
 * back, the trigger state included, because PostgreSQL's DDL is transactional.
 */
export async function shiftServerTimes(trx: Kysely<DB>, work: DemoWork): Promise<void> {
  // NOTE: Q-SIM-2, R-12, #383; seed-only, as the table owner: one transaction cannot take hours
  // of server time, and the dashboard needs real turnaround times. The app never runs this.
  for (const [table, trigger] of TIME_TRIGGERS) {
    await sql`alter table ${sql.table(table)} disable trigger ${sql.id(trigger)}`.execute(trx);
  }
  for (const row of work.requests) {
    await trx
      .updateTable("requests")
      .set({ entered_at: row.enteredAt })
      .where("id", "=", row.id)
      .execute();
  }
  for (const row of work.measurements) {
    await trx
      .updateTable("measurements")
      .set({ recorded_at: row.at })
      .where("id", "=", row.id)
      .execute();
  }
  for (const row of work.releases) {
    await trx
      .updateTable("request_tests")
      .set({ released_at: row.at })
      .where("request_id", "=", row.requestId)
      .where("test_id", "=", row.testId)
      .execute();
  }
  for (const [table, trigger] of TIME_TRIGGERS) {
    await sql`alter table ${sql.table(table)} enable trigger ${sql.id(trigger)}`.execute(trx);
  }
}

/** Writes the planned work and its activity-log events, then moves the server-taken times. */
export async function insertDemoWork(trx: Kysely<DB>, work: DemoWork): Promise<void> {
  await insertTeacherWork(trx, work);
  if (work.requests.length > 0) {
    await insertRecords(trx, work);
    await insertResults(trx, work);
    await shiftServerTimes(trx, work);
  }
  for (const event of work.activity) await recordAudit(trx, event, { stdout: false });
}
