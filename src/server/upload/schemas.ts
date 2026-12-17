// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The inputs of a lab's Gen5 uploads (S4, #156). The upload is a form with the lab's id and one
// file; the file's name is read for its extension only, and its size and layout are the parser's
// own checks. Every list and text has a cap (security review of #372; ASVS V15.2.2, API4:2023).
import { z } from "zod";
import {
  UPLOAD_CONCENTRATION_MAX,
  UPLOAD_LAB_NUMBER_MAX,
  UPLOAD_LINKS_MAX,
  UPLOAD_WELL_MAX,
} from "../../lib/uploads.ts";

/** An id from the client in its canonical lower-case form (security review of #370, N3). */
const id = () => z.uuid().toLowerCase();

/** The field names of the upload form; the screen (#157) builds its `FormData` with them. */
export const GEN5_FORM_FIELDS = { labId: "labId", file: "file" } as const;

/** The upload of a Gen5 export: a `FormData` with the lab's id and the file. */
export const uploadGen5Input = z
  .instanceof(FormData)
  .transform((form) => ({
    labId: form.get(GEN5_FORM_FIELDS.labId),
    file: form.get(GEN5_FORM_FIELDS.file),
  }))
  .pipe(z.object({ labId: id(), file: z.instanceof(File) }));

/** One well the team marked: a blank, a standard with its concentration, or a sample (#278). */
const wellMark = z.discriminatedUnion("role", [
  z.object({ well: z.string().max(UPLOAD_WELL_MAX), role: z.literal("blank") }),
  z.object({
    well: z.string().max(UPLOAD_WELL_MAX),
    role: z.literal("standard"),
    concentration: z.string().max(UPLOAD_CONCENTRATION_MAX),
  }),
  z.object({
    well: z.string().max(UPLOAD_WELL_MAX),
    role: z.literal("sample"),
    labNumber: z.string().max(UPLOAD_LAB_NUMBER_MAX),
  }),
]);

/** Linking one upload: the test the plate measures and the wells the team marked (S4, #278). */
export const linkGen5Input = z.object({
  labId: id(),
  uploadId: id(),
  testId: id(),
  wells: z.array(wellMark).max(UPLOAD_LINKS_MAX),
});
export type LinkGen5Input = z.output<typeof linkGen5Input>;

/** One upload of one lab. */
export const gen5UploadInput = z.object({ labId: id(), uploadId: id() });
export type Gen5UploadInput = z.output<typeof gen5UploadInput>;
