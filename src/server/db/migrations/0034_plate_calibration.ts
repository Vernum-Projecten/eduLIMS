// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The calibration of a Gen5 plate (S4, #278): the team marks each well as a blank, a standard
// with its concentration or a sample, and names the one test the plate measures. eduLIMS
// calculates the concentrations from those marks, so the marks and the test are kept beside the
// measurements they gave, set once with the link of the upload.
import { type Kysely, sql } from "kysely";

/** The body of `uploads_fixed`; `withTest` also keeps the plate's test once linked. */
function uploadsFixed(withTest: boolean) {
  const linked = withTest
    ? sql`new.linked_at is distinct from old.linked_at
         or new.test_id is distinct from old.test_id`
    : sql`new.linked_at is distinct from old.linked_at`;
  const cleared = withTest ? sql`new.test_id := null;` : sql``;
  return sql`
    create or replace function uploads_fixed() returns trigger language plpgsql as $$
    begin
      if tg_op = 'INSERT' then
        new.uploaded_at := clock_timestamp();
        new.linked_at := null;
        new.linked_by := null;
        ${cleared}
        return new;
      end if;
      if tg_op = 'DELETE' then
        if pg_trigger_depth() < 2 then
          raise exception 'an upload is never removed'
            using errcode = 'check_violation', constraint = 'uploads_fixed';
        end if;
        return old;
      end if;
      if (new.id, new.simulation_id, new.lab_id, new.uploaded_at, new.analyser_id,
          new.wavelength_nm) is distinct from
         (old.id, old.simulation_id, old.lab_id, old.uploaded_at, old.analyser_id,
          old.wavelength_nm)
         or (new.uploaded_by is distinct from old.uploaded_by and new.uploaded_by is not null) then
        raise exception 'an upload never changes'
          using errcode = 'check_violation', constraint = 'uploads_fixed';
      end if;
      if old.linked_at is null and new.linked_at is not null then
        new.linked_at := clock_timestamp();
      elsif ${linked}
         or (new.linked_by is distinct from old.linked_by and new.linked_by is not null) then
        raise exception 'the links of an upload are set once'
          using errcode = 'check_violation', constraint = 'uploads_fixed';
      end if;
      return new;
    end $$`;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("uploads")
    .addColumn("test_id", "uuid", (c) => c.references("catalogue_tests.id").onDelete("no action"))
    .execute();
  await sql`alter table uploads
    add constraint uploads_test_linked check ((linked_at is null) = (test_id is null))`.execute(db);
  await uploadsFixed(true).execute(db);

  await db.schema
    .alterTable("upload_wells")
    .addColumn("role", "text")
    .addColumn("concentration", "numeric")
    .execute();
  await db.schema
    .alterTable("upload_wells")
    .dropConstraint("upload_wells_overflow_unlinked")
    .execute();
  await sql`alter table upload_wells
    add constraint upload_wells_role check (role in ('blank', 'standard', 'sample')),
    add constraint upload_wells_sample_role
      check ((role is not distinct from 'sample') = (sample_id is not null)),
    add constraint upload_wells_standard_role
      check ((role is not distinct from 'standard') = (concentration is not null)),
    add constraint upload_wells_concentration
      check (concentration >= 0 and concentration < 1000000000 and scale(concentration) <= 6),
    add constraint upload_wells_overflow_unmarked check (absorbance is not null or role is null)`.execute(
    db,
  );
}

// NOTE: greenfield until 1.0; reverting drops the marks and the test of every linked upload.
export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table upload_wells
    drop constraint upload_wells_overflow_unmarked,
    drop constraint upload_wells_concentration,
    drop constraint upload_wells_standard_role,
    drop constraint upload_wells_sample_role,
    drop constraint upload_wells_role,
    add constraint upload_wells_overflow_unlinked check (absorbance is not null or sample_id is null)`.execute(
    db,
  );
  await db.schema
    .alterTable("upload_wells")
    .dropColumn("concentration")
    .dropColumn("role")
    .execute();
  await uploadsFixed(false).execute(db);
  await db.schema.alterTable("uploads").dropConstraint("uploads_test_linked").execute();
  await db.schema.alterTable("uploads").dropColumn("test_id").execute();
}
