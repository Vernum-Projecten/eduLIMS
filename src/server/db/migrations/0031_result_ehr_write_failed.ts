// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The final failure of a result write (#442, Q-REL-1, B3). A write that FerroEHR refuses in a way
// no retry can change, or whose release cannot become a composition, ends `failed` with the code
// of its error in `last_error` and the time in `failed_at`, and the retry schedule leaves it. A
// write that is still pending, or written, carries no failure time.
import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable("result_ehr_writes").addColumn("failed_at", "timestamptz").execute();
  await db.schema
    .alterTable("result_ehr_writes")
    .dropConstraint("result_ehr_writes_state")
    .execute();
  await sql`alter table result_ehr_writes
    add constraint result_ehr_writes_state check (state in ('pending', 'written', 'failed'))`.execute(
    db,
  );
  // NOTE: #442; a failed write names its error code and its time, and only a failed one does.
  await sql`alter table result_ehr_writes
    add constraint result_ehr_writes_failed check (
      (state = 'failed') = (failed_at is not null)
      and (state <> 'failed' or last_error is not null))`.execute(db);
}

// NOTE: #442; reverting turns a failed write back into a pending one, so the retry schedule takes
// it up again; its error code stays on the row.
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("result_ehr_writes")
    .dropConstraint("result_ehr_writes_failed")
    .execute();
  await sql`update result_ehr_writes set state = 'pending' where state = 'failed'`.execute(db);
  await db.schema
    .alterTable("result_ehr_writes")
    .dropConstraint("result_ehr_writes_state")
    .execute();
  await sql`alter table result_ehr_writes
    add constraint result_ehr_writes_state check (state in ('pending', 'written'))`.execute(db);
  await db.schema.alterTable("result_ehr_writes").dropColumn("failed_at").execute();
}
