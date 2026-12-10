// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { revalidateLogic } from "@tanstack/react-form";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";
import { z } from "zod";
import type { TestRow } from "@/components/correct-values/limits-dialog";
import { useAppForm } from "@/components/form/app-form";
import { focusById } from "@/components/simulations/focus";
import { useSimulationAction } from "@/components/simulations/use-simulation-action";
import { m } from "@/i18n/messages";
import { parseDecimal } from "@/lib/decimal";
import { applyServerRefusal } from "@/lib/forms/server-refusal";
import { formatDecimal } from "@/lib/i18n/format";
import { missingLimitsMessage, simulationErrorMessage } from "@/lib/i18n/simulation-labels";
import { unitSymbol } from "@/lib/ucum";
import { removeCorrectValueFn, setCorrectValuesFn } from "@/server/correct-values/functions";
import type { CorrectValueEntry } from "@/server/correct-values/queries";
import { correctValuesInvalidation } from "@/server/correct-values/query-options";
import {
  refusedTestIds,
  simulationErrorCode,
  simulationMutationOptions,
} from "@/server/simulations/query-options";

/** What a cell write says, and for a clear the value and the words that put it back. */
export interface Written {
  message: string;
  cleared?: {
    row: { sampleNumber: string; testId: string; value: string };
    restored: string;
  };
}

/** What one cell edits: the value in the schema's decimal check, or empty to clear it. */
const cellSchema = z.object({
  value: z
    .string()
    .trim()
    .refine((value) => value === "" || parseDecimal(value) !== null, {
      error: () => m.correct_values_number_invalid(),
    }),
});

/**
 * The editor of one cell of the grid (#401): Enter saves, Escape or leaving the cell cancels, and
 * saving it empty clears the stored value. A refusal stays at the field (WCAG 3.3.1).
 */
export function CellEditor({
  simulationId,
  sampleNumber,
  test,
  entry,
  fieldId,
  helpText,
  onClose,
  onWritten,
}: Readonly<{
  simulationId: string;
  sampleNumber: string;
  test: TestRow;
  entry: CorrectValueEntry | null;
  fieldId: string;
  /** The grid's instruction, which the field names as its description. */
  helpText: string;
  onClose: (refocus: boolean) => void;
  onWritten: (written: Written) => void;
}>) {
  const queryClient = useQueryClient();
  const callSet = useServerFn(setCorrectValuesFn);
  const callRemove = useServerFn(removeCorrectValueFn);
  const keys = correctValuesInvalidation.values(simulationId);
  // The page's status line is the one channel these writes speak through: no toast too.
  const save = useSimulationAction(simulationMutationOptions(queryClient, callSet, keys), {
    success: null,
    toastErrors: false,
  });
  const remove = useSimulationAction(simulationMutationOptions(queryClient, callRemove, keys), {
    success: null,
    toastErrors: false,
  });
  // The field takes focus as the cell opens, its text selected to type over (WCAG 2.4.3).
  useEffect(() => {
    focusById(fieldId);
    const input = document.getElementById(fieldId);
    if (input instanceof HTMLInputElement) input.select();
  }, [fieldId]);
  const unit = test.unit ? ` ${unitSymbol(test.unit)}` : "";
  const initial = { value: entry ? formatDecimal(entry.value) : "" };
  const form = useAppForm({
    defaultValues: initial,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: cellSchema },
    onSubmit: async ({ value, formApi }) => {
      const typed = value.value.trim();
      const names = { test: test.name, sample: sampleNumber };
      try {
        if (typed === "" && entry) {
          await remove.mutateAsync({ simulationId, correctValueId: entry.id });
          const old = `${formatDecimal(entry.value)}${unit}`;
          onWritten({
            message: m.correct_values_grid_cleared({ ...names, value: old }),
            cleared: {
              row: { sampleNumber, testId: test.id, value: entry.value },
              restored: m.correct_values_grid_restored({ ...names, value: old }),
            },
          });
          return;
        }
        if (typed === "") {
          onClose(true);
          return;
        }
        await save.mutateAsync({
          simulationId,
          rows: [{ sampleNumber, testId: test.id, value: typed }],
        });
        const stored = parseDecimal(typed);
        onWritten({
          message: m.correct_values_grid_saved({
            ...names,
            value: `${stored === null ? typed : formatDecimal(stored)}${unit}`,
          }),
        });
      } catch (error) {
        const code = simulationErrorCode(error);
        const missing = code === "missing_limits";
        // The refusal stays at the field, which keeps focus (WCAG 3.3.1).
        applyServerRefusal(
          formApi,
          missing || code === "test_retired" || code === "test_not_found"
            ? {
                fields: {
                  value: missing
                    ? missingLimitsMessage(refusedTestIds(error), new Map([[test.id, test.name]]))
                    : simulationErrorMessage(code),
                },
              }
            : { form: simulationErrorMessage(code) },
        );
      }
    },
  });
  return (
    <form
      noValidate
      className="min-w-32"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose(true);
      }}
      onBlur={(event) => {
        // Leaving the cell for anything outside its editor cancels the edit.
        if (event.currentTarget.contains(event.relatedTarget)) return;
        onClose(false);
      }}
    >
      <form.AppForm>
        <form.FormErrors />
        <form.AppField name="value">
          {(field) => (
            // The column and the row header label the cell on screen; the field's own label
            // names both for a screen reader, and its description is the grid's instruction
            // (WCAG 1.3.1, 2.5.3, 3.3.2).
            <field.TextField
              id={fieldId}
              label={m.correct_values_grid_edit_label({ test: test.name, sample: sampleNumber })}
              description={helpText}
              className="gap-1 [&_[data-slot=field-description]]:sr-only [&_[data-slot=field-label]]:sr-only"
              inputMode="decimal"
              autoComplete="off"
            />
          )}
        </form.AppField>
      </form.AppForm>
    </form>
  );
}
