// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { revalidateLogic, useStore } from "@tanstack/react-form";
import { FileUpIcon, UploadIcon } from "lucide-react";
import { type DragEvent, useState } from "react";
import { useAppForm } from "@/components/form/app-form";
import { FieldGroup } from "@/components/ui/field";
import { m } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import { GEN5_EXTENSION } from "@/server/upload/limits";
import { type Gen5FileForm, gen5FileFormSchema } from "./upload-form-schema";

const DEFAULTS: Gen5FileForm = { file: null };

/**
 * The upload of a Gen5 export (S4): the team drops the file on the area or picks it with the
 * file input, which the keyboard reaches (WCAG 2.1.1); both set the same field, and the button
 * sends it. `onUpload` resolves once the outcome is known.
 */
export function UploadFileForm({
  onUpload,
  busy,
}: Readonly<{ onUpload: (file: File) => Promise<void>; busy: boolean }>) {
  const [dragging, setDragging] = useState(false);
  const form = useAppForm({
    defaultValues: DEFAULTS,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: gen5FileFormSchema },
    onSubmit: async ({ value }) => {
      if (value.file !== null) await onUpload(value.file);
    },
  });
  const chosen = useStore(form.store, (state) => state.values.file?.name ?? null);
  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file === undefined || busy) return;
    form.setFieldValue("file", file);
    form.setFieldMeta("file", (meta) => ({ ...meta, isTouched: true }));
  }
  return (
    <form
      noValidate
      aria-label={m.upload_form_label()}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.AppForm>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target for the pointer only; the file input inside it is the keyboard path (WCAG 2.1.1). */}
        <div
          data-testid="gen5-drop-area"
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex flex-col gap-3 rounded-lg border-2 border-dashed p-4 transition-colors",
            dragging ? "border-primary bg-muted" : "border-input",
          )}
        >
          <p className="flex items-center gap-2 text-muted-foreground">
            <FileUpIcon aria-hidden="true" className="size-5 shrink-0" />
            {m.upload_drop_hint()}
          </p>
          <FieldGroup>
            <form.AppField name="file">
              {(field) => (
                <field.FileField
                  label={m.upload_file_label()}
                  description={m.upload_file_help({ limit: m.upload_limit_size() })}
                  accept={GEN5_EXTENSION}
                  disabled={busy}
                />
              )}
            </form.AppField>
          </FieldGroup>
          {chosen === null ? null : <p className="text-sm">{m.upload_chosen({ name: chosen })}</p>}
        </div>
        <div>
          <form.SubmitButton
            busy={busy}
            icon={<UploadIcon aria-hidden="true" data-icon="inline-start" />}
          >
            {m.upload_submit()}
          </form.SubmitButton>
        </div>
      </form.AppForm>
    </form>
  );
}
