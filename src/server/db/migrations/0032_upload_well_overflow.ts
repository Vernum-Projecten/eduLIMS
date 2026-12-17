// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// An overflow well of a Gen5 upload (S4, W8): Gen5 writes `OVRFLW` in a well whose absorbance is
// above the reader's range. The well is stored without a value and can never hold a sample, so it
// never becomes a measurement.
import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("upload_wells")
    .alterColumn("absorbance", (c) => c.dropNotNull())
    .execute();
  await sql`alter table upload_wells
    add constraint upload_wells_overflow_unlinked check (absorbance is not null or sample_id is null)`.execute(
    db,
  );
}

// NOTE: greenfield until 1.0; reverting fails while an overflow well is stored, as the old schema
// cannot hold one: reset the local database (`pnpm db:reset`) to go back.
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("upload_wells")
    .dropConstraint("upload_wells_overflow_unlinked")
    .execute();
  await db.schema
    .alterTable("upload_wells")
    .alterColumn("absorbance", (c) => c.setNotNull())
    .execute();
}
