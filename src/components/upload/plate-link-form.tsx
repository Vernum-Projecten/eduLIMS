// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { revalidateLogic, useStore } from "@tanstack/react-form";
import { LinkIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { useAppForm } from "@/components/form/app-form";
import { FOCUSABLE_HEADING } from "@/components/simulations/focus";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { FieldGroup } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { m } from "@/i18n/messages";
import { parseDecimal } from "@/lib/decimal";
import { applyServerRefusal } from "@/lib/forms/server-refusal";
import {
  plateRefusalItem,
  resultRefusalMessage,
  type UploadErrorItem,
  uploadPlainMessage,
} from "@/lib/i18n/upload-labels";
import { formatLabNumber } from "@/lib/lab-number";
import { plateWells, type WellId } from "@/lib/plate";
import { unitSymbol } from "@/lib/ucum";
import { UPLOAD_VALUE_MAX } from "@/lib/uploads";
import type { LinkGen5Input } from "@/server/upload/schemas";
import type { UploadOutcome, UploadView } from "@/server/upload/uploads";
import { UploadErrorSummary } from "./error-summary";
import { PlateTable } from "./plate-table";

/** A test the team calculates from the plate for a sample (D9, S4). */
export interface CalculatedTest {
  readonly testId: string;
  readonly name: string;
  readonly unit: string | null;
}

/** A sample of the team's own lab a well can hold, with the tests the team calculates for it. */
export interface LinkableSample {
  readonly labNumber: string;
  readonly sampleNumber: string;
  readonly tests: readonly CalculatedTest[];
}

// NOTE: #461; a compact select, so twelve wells fit side by side on a laptop screen.
const PLATE_SELECT =
  "w-full [&_select]:pr-6 [&_select]:pl-1.5 [&_select]:text-xs [&_svg]:right-1.5 [&_svg]:size-3.5";

/** The key of one entered result in the form's values. */
function resultKey(labNumber: string, testId: string): string {
  return `r${labNumber}_${testId}`;
}

const linkFormSchema = z.object({
  links: z.record(z.string(), z.string()),
  results: z.record(
    z.string(),
    z
      .string()
      .trim()
      .max(UPLOAD_VALUE_MAX, { error: () => m.upload_error_value_invalid() })
      .refine((value) => value === "" || parseDecimal(value) !== null, {
        error: () => m.upload_error_value_invalid(),
      }),
  ),
});
type LinkForm = z.input<typeof linkFormSchema>;

/** Returns the lab numbers linked in `links`, each with its wells in reading order. */
function linkedWells(links: Readonly<Record<string, string>>): Map<string, WellId[]> {
  const linked = new Map<string, WellId[]>();
  for (const { well } of plateWells()) {
    const labNumber = links[well];
    if (labNumber) linked.set(labNumber, [...(linked.get(labNumber) ?? []), well]);
  }
  return linked;
}

/**
 * The links of a stored plate (S4): per well the sample of the team's own lab it holds, and per
 * linked sample the result of each test the team calculates, beside its wells. Before the team
 * saves, it reads that links and results are final (owner decision on #400). Every refusal is
 * listed in the error summary, which takes the focus.
 */
export function PlateLinkForm({
  view,
  samples,
  headingId,
  onLink,
  onLinked,
}: Readonly<{
  view: UploadView;
  samples: readonly LinkableSample[];
  headingId: string;
  onLink: (input: Omit<LinkGen5Input, "labId" | "uploadId">) => Promise<UploadOutcome<UploadView>>;
  onLinked: (view: UploadView) => void;
}>) {
  const [summary, setSummary] = useState<readonly UploadErrorItem[] | null>(null);
  const defaults: LinkForm = {
    links: Object.fromEntries(plateWells().map(({ well }) => [well, ""])),
    results: Object.fromEntries(
      samples.flatMap((sample) =>
        sample.tests.map((test) => [resultKey(sample.labNumber, test.testId), ""]),
      ),
    ),
  };
  const form = useAppForm({
    defaultValues: defaults,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: linkFormSchema },
    onSubmit: async ({ value, formApi }) => {
      setSummary(null);
      const linked = linkedWells(value.links);
      if (linked.size === 0) {
        applyServerRefusal(formApi, { form: m.upload_link_none() });
        return;
      }
      const links = plateWells().flatMap(({ well }) => {
        const labNumber = value.links[well];
        return labNumber ? [{ well, labNumber }] : [];
      });
      const sent = samples.flatMap((sample) =>
        linked.has(sample.labNumber)
          ? sample.tests.flatMap((test) => {
              const entered = value.results[resultKey(sample.labNumber, test.testId)]?.trim();
              return entered
                ? [
                    {
                      sample,
                      test,
                      labNumber: sample.labNumber,
                      testId: test.testId,
                      value: entered,
                    },
                  ]
                : [];
            })
          : [],
      );
      let outcome: UploadOutcome<UploadView>;
      try {
        outcome = await onLink({
          links,
          results: sent.map(({ labNumber, testId, value: entered }) => ({
            labNumber,
            testId,
            value: entered,
          })),
        });
      } catch {
        // NOTE: WCAG 3.3.1; a failed request is a refusal at the top of the form, never silent.
        applyServerRefusal(formApi, { form: uploadPlainMessage(null) });
        return;
      }
      if (outcome.ok) {
        onLinked(outcome.value);
        return;
      }
      switch (outcome.error) {
        case "plate_refused": {
          const sampleOf = (well: string) => {
            const labNumber = value.links[well];
            return labNumber ? formatLabNumber(labNumber) : null;
          };
          setSummary(outcome.refusals.map((refusal) => plateRefusalItem(refusal, sampleOf)));
          return;
        }
        case "results_refused":
          setSummary(
            outcome.refusals.map(({ code, index }) => {
              const result = sent[index];
              return {
                where: result
                  ? m.upload_result_label({
                      test: result.test.name,
                      sample: result.sample.sampleNumber,
                    })
                  : m.upload_error_where_plate(),
                value: result ? result.value : null,
                message: resultRefusalMessage(code),
              };
            }),
          );
          return;
        case "file_refused":
          applyServerRefusal(formApi, { form: uploadPlainMessage(null) });
          return;
        default:
          applyServerRefusal(formApi, { form: uploadPlainMessage(outcome.error) });
      }
    },
  });
  const linkedText = useStore(form.store, (state) =>
    [...linkedWells(state.values.links)]
      .map(([labNumber, wells]) => `${labNumber}:${wells.join(",")}`)
      .join(";"),
  );
  const linked = new Map(
    linkedText === ""
      ? []
      : linkedText.split(";").map((entry) => {
          const [labNumber = "", wells = ""] = entry.split(":");
          return [labNumber, wells.split(",")] as const;
        }),
  );
  const withTests = samples.filter(
    (sample) => sample.tests.length > 0 && linked.has(sample.labNumber),
  );
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} tabIndex={-1} className={FOCUSABLE_HEADING}>
          {m.upload_plate_heading()}
        </h2>
        <p className="text-muted-foreground">{m.upload_plate_description()}</p>
      </div>
      {samples.length === 0 ? (
        <Alert>
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>{m.upload_no_samples_title()}</AlertTitle>
          <AlertDescription>{m.upload_no_samples_body()}</AlertDescription>
        </Alert>
      ) : null}
      {summary === null ? null : (
        <UploadErrorSummary title={m.upload_link_errors_title()} items={summary} />
      )}
      <form
        noValidate
        aria-labelledby={headingId}
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <form.FormErrors />
          <PlateTable
            view={view}
            renderWell={(well, absorbanceId) => (
              <form.AppField name={`links.${well}`}>
                {(field) => (
                  <NativeSelect
                    size="sm"
                    className={PLATE_SELECT}
                    aria-label={m.upload_well_sample_label({ well })}
                    aria-describedby={absorbanceId}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                  >
                    <NativeSelectOption value="">
                      {m.upload_well_no_sample_short()}
                    </NativeSelectOption>
                    {samples.map((sample) => (
                      <NativeSelectOption key={sample.labNumber} value={sample.labNumber}>
                        {m.results_sample_option({
                          sample: sample.sampleNumber,
                          labNumber: formatLabNumber(sample.labNumber),
                        })}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                )}
              </form.AppField>
            )}
          />
          <section aria-labelledby="upload-results-heading" className="flex flex-col gap-3">
            <h3 id="upload-results-heading" className="font-semibold">
              {m.upload_results_heading()}
            </h3>
            {withTests.length === 0 ? (
              <p className="text-muted-foreground">{m.upload_results_none()}</p>
            ) : (
              <>
                <p className="text-muted-foreground">{m.upload_results_description()}</p>
                <FieldGroup>
                  {withTests.flatMap((sample) =>
                    sample.tests.map((test) => {
                      const wells = (linked.get(sample.labNumber) ?? []).join(", ");
                      return (
                        <form.AppField
                          key={resultKey(sample.labNumber, test.testId)}
                          name={`results.${resultKey(sample.labNumber, test.testId)}`}
                        >
                          {(field) => (
                            <field.TextField
                              label={m.upload_result_label({
                                test: test.name,
                                sample: sample.sampleNumber,
                              })}
                              description={
                                test.unit
                                  ? m.upload_result_help_unit({
                                      unit: unitSymbol(test.unit),
                                      wells,
                                    })
                                  : m.upload_result_help({ wells })
                              }
                              inputMode="decimal"
                              autoComplete="off"
                            />
                          )}
                        </form.AppField>
                      );
                    }),
                  )}
                </FieldGroup>
              </>
            )}
          </section>
          <Alert>
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>{m.upload_final_title()}</AlertTitle>
            <AlertDescription>{m.upload_final_body()}</AlertDescription>
          </Alert>
          <div>
            <form.SubmitButton icon={<LinkIcon aria-hidden="true" data-icon="inline-start" />}>
              {m.upload_link_submit()}
            </form.SubmitButton>
          </div>
        </form.AppForm>
      </form>
    </section>
  );
}

/** The plate of a linked upload, read only: per well the sample it holds, or none. */
export function LinkedPlate({
  view,
  headingId,
}: Readonly<{ view: UploadView; headingId: string }>) {
  const byWell = new Map(view.wells.map((well) => [well.well, well.sample]));
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} tabIndex={-1} className={FOCUSABLE_HEADING}>
          {m.upload_linked_title()}
        </h2>
        <p className="text-muted-foreground">{m.upload_linked_body()}</p>
      </div>
      <PlateTable
        view={view}
        renderWell={(well) => {
          const sample = byWell.get(well);
          return (
            <span className="break-words text-xs">
              {sample
                ? m.results_sample_option({
                    sample: sample.sampleNumber,
                    labNumber: formatLabNumber(sample.labNumber),
                  })
                : m.upload_well_no_sample()}
            </span>
          );
        }}
      />
    </section>
  );
}
