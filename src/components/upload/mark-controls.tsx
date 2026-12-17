// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { EraserIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { m } from "@/i18n/messages";
import { formatDecimal } from "@/lib/i18n/format";
import { formatLabNumber } from "@/lib/lab-number";
import type { WellId } from "@/lib/plate";
import {
  type MarkGroup,
  type PlateMark,
  type SeriesDirection,
  type StandardSeries,
  seriesDirectionOf,
  seriesGroups,
  standardSeries,
} from "@/lib/plate-marks";
import { type MarkableSample, SampleMarkField } from "./sample-mark-field";

/** Returns the refusal of a series in words. */
function seriesError(series: StandardSeries, direction: SeriesDirection): string | null {
  if (series.ok) return null;
  if (series.error === "invalid") return m.upload_error_concentration_invalid();
  const groups = String(series.groups);
  return direction === "columns"
    ? m.upload_series_count_columns({ groups })
    : m.upload_series_count_rows({ groups });
}

/** Returns which column or row gets which concentration, for the line under the field. */
function seriesPreview(
  selected: readonly WellId[],
  series: StandardSeries,
  direction: SeriesDirection,
): string | null {
  if (!series.ok || selected.length === 0) return null;
  return seriesGroups(selected, direction)
    .map((group) => {
      const first = group[0];
      const concentration = first === undefined ? undefined : series.standards.get(first);
      if (first === undefined || concentration === undefined) return "";
      const value = formatDecimal(concentration);
      const where = first.slice(direction === "columns" ? 1 : 0, direction === "columns" ? 3 : 1);
      return direction === "columns"
        ? m.upload_series_preview_column({ column: where, concentration: value })
        : m.upload_series_preview_row({ row: where, concentration: value });
    })
    .join("; ");
}

/**
 * The actions on the selected wells (S4, #278): mark them as blanks, as standards, or as one
 * sample, unmark them, or clear the selection. The standards take one concentration for every
 * well, or a series with one value per column or row, the other direction holding replicates.
 */
export function MarkToolbar({
  selected,
  samples,
  unit,
  onMark,
  onMarkStandards,
  onMarkSamples,
  marked,
  onClear,
  onMarkRestBlank,
}: Readonly<{
  selected: readonly WellId[];
  samples: readonly MarkableSample[];
  unit: string;
  onMark: (mark: PlateMark | null) => void;
  onMarkStandards: (standards: ReadonlyMap<WellId, string>) => void;
  onMarkSamples: (samples: ReadonlyMap<WellId, string>) => void;
  marked: ReadonlySet<string>;
  onClear: () => void;
  onMarkRestBlank: () => void;
}>) {
  const id = useId();
  const [concentration, setConcentration] = useState("");
  const [concentrationError, setConcentrationError] = useState<string | null>(null);
  const [chosenDirection, setChosenDirection] = useState<SeriesDirection | null>(null);
  const count = selected.length;
  const direction = chosenDirection ?? seriesDirectionOf(selected);
  const series = standardSeries(selected, concentration, direction);
  const preview = concentration.trim() === "" ? null : seriesPreview(selected, series, direction);

  function markStandard() {
    if (count === 0) {
      onMark(null);
      return;
    }
    const error = seriesError(series, direction);
    setConcentrationError(error);
    if (!series.ok) return;
    onMarkStandards(series.standards);
    setConcentration("");
    setChosenDirection(null);
  }

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex flex-col gap-4 rounded-lg border bg-muted/40 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-heading`} className="font-medium">
          {m.upload_selected_count({ count: String(count) })}
        </h3>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onMark(null)}>
            <EraserIcon aria-hidden="true" data-icon="inline-start" />
            {m.upload_mark_remove()}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            <XIcon aria-hidden="true" data-icon="inline-start" />
            {m.upload_select_clear()}
          </Button>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="flex flex-col justify-end gap-2">
          <p className="text-muted-foreground text-sm">{m.upload_blank_help()}</p>
          <Button type="button" variant="secondary" onClick={() => onMark({ role: "blank" })}>
            {m.upload_mark_blank()}
          </Button>
          <Button type="button" variant="outline" onClick={onMarkRestBlank}>
            {m.upload_mark_rest_blank()}
          </Button>
        </div>
        <Field data-invalid={concentrationError !== null}>
          <FieldLabel htmlFor={`${id}-concentration`}>
            {m.upload_standard_concentration({ unit })}
          </FieldLabel>
          <div className="flex gap-2">
            <Input
              id={`${id}-concentration`}
              inputMode="decimal"
              autoComplete="off"
              value={concentration}
              aria-invalid={concentrationError !== null}
              aria-describedby={`${id}-concentration-help ${id}-concentration-preview ${id}-concentration-error`}
              onChange={(event) => {
                setConcentration(event.target.value);
                setConcentrationError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  markStandard();
                }
              }}
            />
            <Button type="button" variant="secondary" onClick={markStandard}>
              {m.upload_mark_standard()}
            </Button>
          </div>
          <RadioGroup
            aria-label={m.upload_series_direction()}
            value={direction}
            onValueChange={(value) => {
              if (value === "columns" || value === "rows") setChosenDirection(value);
            }}
            className="flex flex-wrap gap-4"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-columns`} value="columns" />
              <Label htmlFor={`${id}-columns`} className="font-normal">
                {m.upload_series_columns()}
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-rows`} value="rows" />
              <Label htmlFor={`${id}-rows`} className="font-normal">
                {m.upload_series_rows()}
              </Label>
            </div>
          </RadioGroup>
          <FieldDescription id={`${id}-concentration-help`}>
            {m.upload_standard_help()}
          </FieldDescription>
          <p id={`${id}-concentration-preview`} className="text-sm tabular-nums">
            {preview}
          </p>
          <FieldError id={`${id}-concentration-error`}>{concentrationError}</FieldError>
        </Field>
        <SampleMarkField
          selected={selected}
          samples={samples}
          marked={marked}
          onMarkSamples={onMarkSamples}
          onEmpty={() => onMark(null)}
        />
      </div>
    </section>
  );
}

export type { MarkableSample } from "./sample-mark-field";

/** Returns the name of a group, such as "Standard 2.0" or "Sample 1: S-101 (…)". */
export function groupName(group: MarkGroup, sampleNumbers: ReadonlyMap<string, string>): string {
  switch (group.role) {
    case "blank":
      return m.upload_group_blank();
    case "standard":
      return m.upload_group_standard({ concentration: formatDecimal(group.concentration) });
    case "sample":
      return m.upload_group_sample({
        index: String(group.index),
        sample: sampleNumbers.get(group.labNumber) ?? "",
        labNumber: formatLabNumber(group.labNumber),
      });
  }
}

/** The marks as a list of groups with their wells, each with a button that unmarks it. */
export function MarkGroups({
  groups,
  sampleNumbers,
  onRemove,
}: Readonly<{
  groups: readonly MarkGroup[];
  sampleNumbers: ReadonlyMap<string, string>;
  onRemove?: (wells: readonly WellId[], name: string) => void;
}>) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-2">
      <h3 id={`${id}-heading`} className="font-medium">
        {m.upload_groups_heading()}
      </h3>
      {groups.length === 0 ? (
        <p className="text-muted-foreground text-sm">{m.upload_groups_empty()}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {groups.map((group) => {
            const name = groupName(group, sampleNumbers);
            return (
              <li
                key={`${group.role} ${group.wells[0] ?? ""}`}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="flex flex-col">
                  <span className="font-medium text-sm">{name}</span>
                  <span className="text-muted-foreground text-sm">
                    {m.upload_group_wells({ wells: group.wells.join(", ") })}
                  </span>
                </div>
                {onRemove ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={m.upload_group_remove({ group: name })}
                    onClick={() => onRemove(group.wells, name)}
                  >
                    <XIcon aria-hidden="true" />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
