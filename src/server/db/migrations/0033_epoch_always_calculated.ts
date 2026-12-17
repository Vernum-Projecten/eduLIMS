// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// eduLIMS always calculates the concentration of an Epoch 2 plate from the standards and blanks
// the team marks (#278), so a test no longer says who calculates it.
import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("catalogue_tests")
    .dropConstraint("catalogue_tests_epoch_calculated_by")
    .execute();
  await db.schema.alterTable("catalogue_tests").dropColumn("epoch_calculated_by").execute();
}

// NOTE: #278; the team's choice is gone, so reverting sets every Epoch 2 test to eduLIMS.
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable("catalogue_tests").addColumn("epoch_calculated_by", "text").execute();
  await sql`update catalogue_tests set epoch_calculated_by = 'edulims'
    where source = 'epoch_upload'`.execute(db);
  await db.schema
    .alterTable("catalogue_tests")
    .addCheckConstraint(
      "catalogue_tests_epoch_calculated_by",
      sql`(source = 'epoch_upload') = (epoch_calculated_by is not null) and (epoch_calculated_by is null or epoch_calculated_by in ('team', 'edulims'))`,
    )
    .execute();
}
