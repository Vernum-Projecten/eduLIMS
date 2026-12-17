// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The team's marks on a Gen5 plate in the browser (S4, #278): which wells are blanks, standards
// and samples, the wells a selection covers, the groups the legend lists, and the input of the
// calculation. Pure functions, so the screen's rules are tested without a browser.
import type { CalibrationInput } from "./calibration.ts";
import { compareDecimals, parseDecimal } from "./decimal.ts";
import {
  PLATE_COLUMNS,
  PLATE_ROWS,
  type PlateColumn,
  type PlateRow,
  plateWells,
  type WellId,
  wellId,
} from "./plate.ts";

/** What the team marked a well as; a sample by its lab number. */
export type PlateMark =
  | { readonly role: "blank" }
  | { readonly role: "standard"; readonly concentration: string }
  | { readonly role: "sample"; readonly labNumber: string };

/** The marks of a plate by well. */
export type PlateMarks = ReadonlyMap<WellId, PlateMark>;

/** The number of shades the plate draws absorbances in (`--plate-heat-1` to `-6`). */
export const HEAT_LEVELS = 6;

const ORDER = new Map(plateWells().map(({ well }, index) => [well, index]));

/** Returns wells in reading order, A1 to H12. */
export function inReadingOrder(wells: Iterable<WellId>): WellId[] {
  return [...wells].sort((a, b) => (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0));
}

/** Returns the row and the column of a well. */
export function wellPosition(well: WellId): { row: PlateRow; column: PlateColumn } {
  const row = PLATE_ROWS.find((r) => well.startsWith(r));
  const column = PLATE_COLUMNS.find((c) => well === wellId(row ?? "A", c));
  if (row === undefined || column === undefined) throw new RangeError(`not a well: ${well}`);
  return { row, column };
}

/** Returns the wells of the rectangle between two corner wells, in reading order. */
export function wellRectangle(from: WellId, to: WellId): WellId[] {
  const a = wellPosition(from);
  const b = wellPosition(to);
  const rows = [PLATE_ROWS.indexOf(a.row), PLATE_ROWS.indexOf(b.row)].sort((x, y) => x - y);
  const columns = [a.column, b.column].sort((x, y) => x - y);
  const [top = 0, bottom = 0] = rows;
  const [left = 1, right = 1] = columns;
  return plateWells()
    .filter(({ row, column }) => {
      const index = PLATE_ROWS.indexOf(row);
      return index >= top && index <= bottom && column >= left && column <= right;
    })
    .map(({ well }) => well);
}

/** Returns the twelve wells of a row. */
export function rowWells(row: PlateRow): WellId[] {
  return PLATE_COLUMNS.map((column) => wellId(row, column));
}

/** Returns the eight wells of a column. */
export function columnWells(column: PlateColumn): WellId[] {
  return PLATE_ROWS.map((row) => wellId(row, column));
}

/**
 * Returns the shade of an absorbance, 1 (lowest on the plate) to {@link HEAT_LEVELS} (highest),
 * spread evenly between the plate's lowest and highest value, as Gen5 shades its export.
 */
export function heatLevel(value: number, low: number, high: number): number {
  if (!(high > low)) return 1;
  const share = (value - low) / (high - low);
  return Math.min(HEAT_LEVELS, Math.max(1, 1 + Math.floor(share * HEAT_LEVELS)));
}

/** Returns the marks with `wells` set to `mark`, or unmarked when `mark` is `null`. */
export function markWells(
  marks: PlateMarks,
  wells: Iterable<WellId>,
  mark: PlateMark | null,
): PlateMarks {
  const next = new Map(marks);
  for (const well of wells) {
    if (mark === null) next.delete(well);
    else next.set(well, mark);
  }
  return next;
}

/** How a standard series runs over the selection: one concentration per column or per row. */
export type SeriesDirection = "columns" | "rows";

/** The concentrations of a series, or why they cannot be applied. */
export type StandardSeries =
  | { readonly ok: true; readonly standards: ReadonlyMap<WellId, string> }
  | { readonly ok: false; readonly error: "invalid" }
  | { readonly ok: false; readonly error: "count"; readonly groups: number };

/**
 * Returns the concentrations typed for a series, separated by `;` or white space, each a decimal
 * of zero or more with a point or a comma; `null` when one is not.
 */
export function parseSeries(text: string): string[] | null {
  const parts = text.split(/[;\s]+/).filter((part) => part !== "");
  if (parts.length === 0) return null;
  const values = parts.map(parseDecimal);
  return values.every((value): value is string => value !== null && !value.startsWith("-"))
    ? values
    : null;
}

/** Returns the selected wells grouped per column (left to right) or per row (top to bottom). */
export function seriesGroups(wells: Iterable<WellId>, direction: SeriesDirection): WellId[][] {
  const groups = new Map<string, WellId[]>();
  for (const well of inReadingOrder(wells)) {
    const { row, column } = wellPosition(well);
    const key = direction === "columns" ? String(column) : row;
    groups.set(key, [...(groups.get(key) ?? []), well]);
  }
  const keys = [...groups.keys()].sort((a, b) =>
    direction === "columns" ? Number(a) - Number(b) : a.localeCompare(b),
  );
  return keys.map((key) => groups.get(key) ?? []);
}

/** Returns the direction a selection most likely runs in: along its longer side. */
export function seriesDirectionOf(wells: Iterable<WellId>): SeriesDirection {
  const list = [...wells];
  return seriesGroups(list, "rows").length > seriesGroups(list, "columns").length
    ? "rows"
    : "columns";
}

/**
 * Returns the concentration of every selected well (#278): one value marks every well with it;
 * a list gives each column or row its value in order, the other direction holding replicates,
 * so a series in duplicate across two rows takes one list.
 */
export function standardSeries(
  wells: Iterable<WellId>,
  text: string,
  direction: SeriesDirection,
): StandardSeries {
  const values = parseSeries(text);
  if (values === null) return { ok: false, error: "invalid" };
  const list = [...wells];
  const groups = seriesGroups(list, direction);
  if (values.length !== 1 && values.length !== groups.length) {
    return { ok: false, error: "count", groups: groups.length };
  }
  const standards = new Map<WellId, string>();
  groups.forEach((group, index) => {
    const concentration = values.length === 1 ? values[0] : values[index];
    for (const well of group) if (concentration !== undefined) standards.set(well, concentration);
  });
  return { ok: true, standards };
}

/** Returns the marks with each well of `standards` marked as a standard of its concentration. */
export function markStandards(
  marks: PlateMarks,
  standards: ReadonlyMap<WellId, string>,
): PlateMarks {
  const next = new Map(marks);
  for (const [well, concentration] of standards) {
    next.set(well, { role: "standard", concentration });
  }
  return next;
}

/**
 * How samples spread over a selection: one sample per well (row by row or column by column), one
 * per column or per row with the other direction as replicates, or one sample in every well.
 */
export type SampleLayout = "wells-rows" | "wells-columns" | "columns" | "rows" | "all";

/** The sample of every selected well, or how many samples the layout needs. */
export type SampleSeries =
  | { readonly ok: true; readonly samples: ReadonlyMap<WellId, string> }
  | { readonly ok: false; readonly needed: number; readonly available: number };

/** Returns the selected wells grouped as `layout` places one sample in each group, in order. */
export function sampleGroups(wells: Iterable<WellId>, layout: SampleLayout): WellId[][] {
  const list = inReadingOrder(wells);
  switch (layout) {
    case "all":
      return list.length === 0 ? [] : [list];
    case "wells-rows":
      return list.map((well) => [well]);
    case "wells-columns":
      return seriesGroups(list, "columns").flatMap((column) => column.map((well) => [well]));
    case "columns":
    case "rows":
      return seriesGroups(list, layout);
  }
}

/**
 * Returns the sample of every selected well (#278): the groups of `layout` take the lab numbers
 * of `labNumbers` in order, so a block of wells holds many patients with one action.
 */
export function sampleSeries(
  wells: Iterable<WellId>,
  labNumbers: readonly string[],
  layout: SampleLayout,
): SampleSeries {
  const groups = sampleGroups(wells, layout);
  if (groups.length > labNumbers.length) {
    return { ok: false, needed: groups.length, available: labNumbers.length };
  }
  const samples = new Map<WellId, string>();
  groups.forEach((group, index) => {
    const labNumber = labNumbers[index];
    for (const well of group) if (labNumber !== undefined) samples.set(well, labNumber);
  });
  return { ok: true, samples };
}

/** Returns the marks with each well of `samples` marked as the sample of its lab number. */
export function markSamples(marks: PlateMarks, samples: ReadonlyMap<WellId, string>): PlateMarks {
  const next = new Map(marks);
  for (const [well, labNumber] of samples) next.set(well, { role: "sample", labNumber });
  return next;
}

/** Returns the wells of the plate that have no mark and a value, in reading order. */
export function unmarkedWells(
  marks: PlateMarks,
  absorbances: ReadonlyMap<WellId, string | null>,
): WellId[] {
  return plateWells()
    .map(({ well }) => well)
    .filter((well) => !marks.has(well) && (absorbances.get(well) ?? null) !== null);
}

/** One group of the legend: the wells of the blanks, of one standard, or of one sample. */
export type MarkGroup =
  | { readonly role: "blank"; readonly wells: readonly WellId[] }
  | { readonly role: "standard"; readonly concentration: string; readonly wells: readonly WellId[] }
  | {
      readonly role: "sample";
      readonly labNumber: string;
      /** The sample's number on the plate, 1 for the first sample in reading order. */
      readonly index: number;
      readonly wells: readonly WellId[];
    };

/**
 * Returns the groups of the marks: the blanks, the standards from the lowest concentration up,
 * then the samples in the order of their first well. Two concentrations written differently
 * ("2" and "2.0") are one standard.
 */
export function markGroups(marks: PlateMarks): MarkGroup[] {
  const blanks: WellId[] = [];
  const standards: { concentration: string; wells: WellId[] }[] = [];
  const samples = new Map<string, WellId[]>();
  for (const well of inReadingOrder(marks.keys())) {
    const mark = marks.get(well);
    if (mark?.role === "blank") blanks.push(well);
    else if (mark?.role === "standard") {
      const same = standards.find(
        (s) => compareDecimals(s.concentration, mark.concentration) === 0,
      );
      if (same) same.wells.push(well);
      else standards.push({ concentration: mark.concentration, wells: [well] });
    } else if (mark?.role === "sample") {
      samples.set(mark.labNumber, [...(samples.get(mark.labNumber) ?? []), well]);
    }
  }
  standards.sort((a, b) => compareDecimals(a.concentration, b.concentration));
  return [
    ...(blanks.length > 0 ? [{ role: "blank" as const, wells: blanks }] : []),
    ...standards.map((s) => ({ role: "standard" as const, ...s })),
    ...[...samples].map(([labNumber, wells], index) => ({
      role: "sample" as const,
      labNumber,
      index: index + 1,
      wells,
    })),
  ];
}

/**
 * Returns the input of `calibrate` from the plate's absorbances and the marks, each sample keyed
 * by its lab number. A marked well without a value (an overflow) is left out; the server refuses
 * such a mark.
 */
export function calibrationInput(
  absorbances: ReadonlyMap<WellId, string | null>,
  marks: PlateMarks,
): CalibrationInput<WellId, string> {
  const value = (well: WellId) => absorbances.get(well) ?? null;
  const groups = markGroups(marks);
  return {
    blanks: groups.flatMap((group) =>
      group.role === "blank" ? group.wells.flatMap((well) => value(well) ?? []) : [],
    ),
    standards: groups.flatMap((group) =>
      group.role === "standard"
        ? group.wells.flatMap((well) => {
            const absorbance = value(well);
            return absorbance === null
              ? []
              : [{ well, concentration: group.concentration, absorbance }];
          })
        : [],
    ),
    samples: groups.flatMap((group) => {
      if (group.role !== "sample") return [];
      const absorbances = group.wells.flatMap((well) => value(well) ?? []);
      return absorbances.length === 0 ? [] : [{ key: group.labNumber, absorbances }];
    }),
  };
}

/** One mark as the link sends it. */
export type SentMark =
  | { readonly well: WellId; readonly role: "blank" }
  | { readonly well: WellId; readonly role: "standard"; readonly concentration: string }
  | { readonly well: WellId; readonly role: "sample"; readonly labNumber: string };

/** Returns the marks as the link sends them, in reading order. */
export function sentMarks(marks: PlateMarks): SentMark[] {
  return inReadingOrder(marks.keys()).flatMap((well): SentMark[] => {
    const mark = marks.get(well);
    return mark === undefined ? [] : [{ well, ...mark }];
  });
}
