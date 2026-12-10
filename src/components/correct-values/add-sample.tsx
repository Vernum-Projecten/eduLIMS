// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { revalidateLogic } from "@tanstack/react-form";
import { PlusIcon } from "lucide-react";
import { useMemo } from "react";
import { useAppForm } from "@/components/form/app-form";
import { m } from "@/i18n/messages";
import {
  type AddSampleForm as AddSampleValues,
  addSampleSchema,
} from "@/server/correct-values/schemas";

/**
 * Adds a sample number to the grid of correct values (D10, #462): the sample number rule of a
 * correct value, and a sample number already in the grid is refused at the field. The new row
 * lives on this screen until its first value is saved; nothing is stored here.
 */
export function AddSampleForm({
  samples,
  onAdd,
}: Readonly<{
  /** The sample numbers the grid shows now. */
  samples: readonly string[];
  onAdd: (sampleNumber: string) => void;
}>) {
  const schema = useMemo(() => addSampleSchema(samples), [samples]);
  const form = useAppForm({
    defaultValues: { sampleNumber: "" } satisfies AddSampleValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: schema },
    onSubmit: ({ value, formApi }) => {
      onAdd(value.sampleNumber.trim());
      formApi.reset();
    },
  });
  return (
    <form
      noValidate
      aria-label={m.correct_values_add_sample_form()}
      className="flex max-w-md flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.AppForm>
        <form.AppField name="sampleNumber">
          {(field) => (
            <field.TextField
              label={m.correct_values_add_sample_label()}
              description={m.correct_values_add_sample_help()}
              autoComplete="off"
            />
          )}
        </form.AppField>
        <div>
          <form.SubmitButton icon={<PlusIcon aria-hidden="true" data-icon="inline-start" />}>
            {m.correct_values_add_sample_submit()}
          </form.SubmitButton>
        </div>
      </form.AppForm>
    </form>
  );
}
