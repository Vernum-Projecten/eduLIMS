// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { m } from "@/i18n/messages";
import { formatLabNumber } from "@/lib/lab-number";
import type { WellId } from "@/lib/plate";
import { type SampleLayout, type SampleSeries, sampleSeries } from "@/lib/plate-marks";

/** A sample of the team's own lab that can be marked on the plate. */
export interface MarkableSample {
  readonly labNumber: string;
  readonly sampleNumber: string;
}

const LAYOUTS: readonly SampleLayout[] = ["wells-rows", "wells-columns", "columns", "rows", "all"];
const PREVIEW_WELLS = 8;

function layoutLabel(layout: SampleLayout): string {
  switch (layout) {
    case "wells-rows":
      return m.upload_layout_wells_rows();
    case "wells-columns":
      return m.upload_layout_wells_columns();
    case "columns":
      return m.upload_layout_columns();
    case "rows":
      return m.upload_layout_rows();
    case "all":
      return m.upload_layout_all();
  }
}

/** Returns which well gets which sample, for the line under the field. */
function preview(series: SampleSeries, sampleNumbers: ReadonlyMap<string, string>): string | null {
  if (!series.ok || series.samples.size === 0) return null;
  const entries = [...series.samples];
  const shown = entries
    .slice(0, PREVIEW_WELLS)
    .map(([well, labNumber]) => `${well}: ${sampleNumbers.get(labNumber) ?? labNumber}`)
    .join("; ");
  return entries.length > PREVIEW_WELLS ? `${shown}; …` : shown;
}

/**
 * Marks the selected wells as samples (S4, #278): from the first sample chosen, the samples of the
 * test go in order over the wells as the layout says, one per well or one per column or row with
 * replicates, so a block of patients takes one action. After marking, the next sample is chosen.
 */
export function SampleMarkField({
  selected,
  samples,
  marked,
  onMarkSamples,
  onEmpty,
}: Readonly<{
  selected: readonly WellId[];
  samples: readonly MarkableSample[];
  marked: ReadonlySet<string>;
  onMarkSamples: (samples: ReadonlyMap<WellId, string>) => void;
  onEmpty: () => void;
}>) {
  const id = useId();
  const [labNumber, setLabNumber] = useState(samples[0]?.labNumber ?? "");
  const [layout, setLayout] = useState<SampleLayout>("wells-rows");
  const [error, setError] = useState<string | null>(null);
  const start = Math.max(
    0,
    samples.findIndex((sample) => sample.labNumber === labNumber),
  );
  const series = sampleSeries(
    selected,
    samples.slice(start).map((sample) => sample.labNumber),
    layout,
  );
  const sampleNumbers = new Map(samples.map((s) => [s.labNumber, s.sampleNumber] as const));
  const line = preview(series, sampleNumbers);

  function mark() {
    if (selected.length === 0) {
      onEmpty();
      return;
    }
    if (samples.length === 0) {
      setError(m.upload_sample_required());
      return;
    }
    if (!series.ok) {
      setError(
        m.upload_samples_too_few({
          needed: String(series.needed),
          available: String(series.available),
        }),
      );
      return;
    }
    setError(null);
    onMarkSamples(series.samples);
    const used = new Set(series.samples.values()).size;
    setLabNumber(samples[start + used]?.labNumber ?? labNumber);
  }

  return (
    <Field data-invalid={error !== null}>
      <FieldLabel htmlFor={`${id}-sample`}>{m.upload_sample_label()}</FieldLabel>
      <div className="flex gap-2">
        <NativeSelect
          id={`${id}-sample`}
          className="min-w-0 flex-1"
          value={labNumber}
          aria-invalid={error !== null}
          aria-describedby={`${id}-help ${id}-preview ${id}-error`}
          onChange={(event) => {
            setLabNumber(event.target.value);
            setError(null);
          }}
        >
          {samples.length === 0 ? (
            <NativeSelectOption value="">{m.upload_sample_none()}</NativeSelectOption>
          ) : null}
          {samples.map((sample) => {
            const label = m.results_sample_option({
              sample: sample.sampleNumber,
              labNumber: formatLabNumber(sample.labNumber),
            });
            return (
              <NativeSelectOption key={sample.labNumber} value={sample.labNumber}>
                {marked.has(sample.labNumber) ? m.upload_sample_option_marked({ label }) : label}
              </NativeSelectOption>
            );
          })}
        </NativeSelect>
        <Button type="button" variant="secondary" onClick={mark}>
          {m.upload_mark_sample()}
        </Button>
      </div>
      <FieldLabel htmlFor={`${id}-layout`} className="font-normal">
        {m.upload_layout_label()}
      </FieldLabel>
      <NativeSelect
        id={`${id}-layout`}
        value={layout}
        onChange={(event) => {
          const next = LAYOUTS.find((option) => option === event.target.value);
          if (next) setLayout(next);
          setError(null);
        }}
      >
        {LAYOUTS.map((option) => (
          <NativeSelectOption key={option} value={option}>
            {layoutLabel(option)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <FieldDescription id={`${id}-help`}>{m.upload_sample_help()}</FieldDescription>
      <p id={`${id}-preview`} className="text-sm tabular-nums">
        {line}
      </p>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}
