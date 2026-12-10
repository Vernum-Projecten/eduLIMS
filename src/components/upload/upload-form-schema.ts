// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { z } from "zod";
import { m } from "@/i18n/messages";
import { uploadLimitText } from "@/lib/i18n/upload-labels";
import { GEN5_EXTENSION, MAX_UPLOAD_BYTES } from "@/server/upload/limits";

/**
 * The upload form of a Gen5 export (S4, #157), checked in the browser only: a file is chosen,
 * its name ends in `.xlsx` and it is at most 5 MiB. The server checks the name and the size again
 * and reads the content; its refusals show in the error summary.
 */
export const gen5FileFormSchema = z.object({
  file: z
    .instanceof(File)
    .nullable()
    .superRefine((file, ctx) => {
      if (file === null) {
        ctx.addIssue({ code: "custom", message: m.upload_file_required() });
      } else if (!file.name.toLowerCase().endsWith(GEN5_EXTENSION)) {
        ctx.addIssue({ code: "custom", message: m.upload_error_wrong_extension() });
      } else if (file.size > MAX_UPLOAD_BYTES) {
        ctx.addIssue({
          code: "custom",
          message: m.upload_error_file_too_large({ limit: uploadLimitText() }),
        });
      }
    }),
});
export type Gen5FileForm = z.input<typeof gen5FileFormSchema>;
