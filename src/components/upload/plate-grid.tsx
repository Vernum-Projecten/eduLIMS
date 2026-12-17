// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { CheckIcon } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useId, useRef, useState } from "react";
import { ScrollRegion } from "@/components/lab-records/scroll-region";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { m } from "@/i18n/messages";
import { formatDecimal } from "@/lib/i18n/format";
import { formatLabNumber } from "@/lib/lab-number";
import type { WellId } from "@/lib/plate";
import { PLATE_COLUMNS, PLATE_ROWS, type PlateColumn, type PlateRow, wellId } from "@/lib/plate";
import {
  columnWells,
  heatLevel,
  type PlateMark,
  type PlateMarks,
  rowWells,
  wellPosition,
  wellRectangle,
} from "@/lib/plate-marks";
import { cn } from "@/lib/utils";
import type { UploadView } from "@/server/upload/uploads";

// NOTE: #278; literal class names, so Tailwind finds them. Index 0 is the lowest absorbance.
const HEAT_CLASSES = [
  "bg-plate-heat-1 text-plate-heat-1-foreground",
  "bg-plate-heat-2 text-plate-heat-2-foreground",
  "bg-plate-heat-3 text-plate-heat-3-foreground",
  "bg-plate-heat-4 text-plate-heat-4-foreground",
  "bg-plate-heat-5 text-plate-heat-5-foreground",
  "bg-plate-heat-6 text-plate-heat-6-foreground",
] as const;

const MARK_RING: Record<PlateMark["role"], string> = {
  blank: "ring-3 ring-inset ring-zinc-700 dark:ring-zinc-300",
  standard: "ring-3 ring-inset ring-amber-600 dark:ring-amber-400",
  sample: "ring-3 ring-inset ring-emerald-700 dark:ring-emerald-400",
};

/** How the team selects wells: the selected set and what a click or a key asks for. */
export interface PlateSelection {
  readonly selected: ReadonlySet<WellId>;
  /** `toggle` flips the wells; `add` selects them all, or clears them when all are selected. */
  readonly onSelect: (wells: readonly WellId[], mode: "toggle" | "add") => void;
}

/** Returns the short tag a marked well shows, such as `B`, `Std 2.0` or `S1`. */
function markTag(mark: PlateMark, sampleIndex: ReadonlyMap<string, number>): string {
  switch (mark.role) {
    case "blank":
      return m.upload_tag_blank();
    case "standard":
      return m.upload_tag_standard({ concentration: formatDecimal(mark.concentration) });
    case "sample":
      return m.upload_tag_sample({ index: String(sampleIndex.get(mark.labNumber) ?? "?") });
  }
}

/** Returns the mark of a well in words, for its accessible name. */
function markText(mark: PlateMark | undefined, sampleIndex: ReadonlyMap<string, number>): string {
  switch (mark?.role) {
    case undefined:
      return m.upload_well_unmarked();
    case "blank":
      return m.upload_well_mark_blank();
    case "standard":
      return m.upload_well_mark_standard({ concentration: formatDecimal(mark.concentration) });
    case "sample":
      return m.upload_well_mark_sample({
        index: String(sampleIndex.get(mark.labNumber) ?? "?"),
        labNumber: formatLabNumber(mark.labNumber),
      });
  }
}

/** Returns the well an arrow key moves to from `well`, staying on the plate. */
function moved(well: WellId, key: string): WellId | null {
  const { row, column } = wellPosition(well);
  const r = PLATE_ROWS.indexOf(row);
  const c = PLATE_COLUMNS.indexOf(column);
  const step: Record<string, [number, number]> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  };
  const [dr, dc] = step[key] ?? [0, 0];
  const nextRow = PLATE_ROWS[r + dr];
  const nextColumn = PLATE_COLUMNS[c + dc];
  if (step[key] === undefined || nextRow === undefined || nextColumn === undefined) return null;
  return wellId(nextRow, nextColumn);
}

/**
 * A plate of 96 wells as a table of 8 rows by 12 columns with row and column headers (WCAG 2.1
 * SC 1.3.1). Each well is shaded by its absorbance from light to dark blue as Gen5 shades its
 * export, and always shows its value, so the shade is never the only cue (SC 1.4.1). A marked
 * well has a ring and a tag in text (`B`, `Std 2.0`, `S1`).
 *
 * With `selection`, every well is a toggle button (`aria-pressed`) and the row and column headers
 * select their wells. One well is in the tab order; the arrow keys move between wells, Space or
 * Enter selects one, and Shift with Space, Enter or a click selects the block from the last well
 * chosen (SC 2.1.1). A narrow window scrolls the table in its own region (SC 1.4.10).
 */
export function PlateGrid({
  view,
  marks,
  sampleIndex,
  selection,
}: Readonly<{
  view: UploadView;
  marks: PlateMarks;
  sampleIndex: ReadonlyMap<string, number>;
  selection?: PlateSelection;
}>) {
  const id = useId();
  const captionId = `${id}-caption`;
  const buttons = useRef(new Map<WellId, HTMLButtonElement>());
  const [focused, setFocused] = useState<WellId>("A1");
  const [anchor, setAnchor] = useState<WellId | null>(null);
  const absorbance = new Map(view.wells.map((well) => [well.well, well.absorbance]));
  const values = view.wells.flatMap((well) =>
    well.absorbance === null ? [] : [Number(well.absorbance)],
  );
  const low = Math.min(...values);
  const high = Math.max(...values);

  function choose(well: WellId, extend: boolean) {
    if (!selection) return;
    if (extend && anchor !== null) selection.onSelect(wellRectangle(anchor, well), "add");
    else {
      selection.onSelect([well], "toggle");
      setAnchor(well);
    }
  }

  function onClick(well: WellId, event: MouseEvent<HTMLButtonElement>) {
    setFocused(well);
    choose(well, event.shiftKey);
  }

  function onKeyDown(well: WellId, event: KeyboardEvent<HTMLButtonElement>) {
    const next = moved(well, event.key);
    if (next !== null) {
      event.preventDefault();
      setFocused(next);
      buttons.current.get(next)?.focus();
      return;
    }
    if ((event.key === " " || event.key === "Enter") && event.shiftKey) {
      event.preventDefault();
      choose(well, true);
    }
  }

  function headerButton(label: string, wells: readonly WellId[], text: string) {
    return (
      <button
        type="button"
        aria-label={label}
        className="w-full rounded-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => selection?.onSelect(wells, "add")}
      >
        {text}
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p id={captionId} className="text-muted-foreground text-sm">
        {m.upload_plate_caption({
          wavelength: String(view.wavelengthNm),
          serial: view.readerSerialNumber,
        })}
      </p>
      <ScrollRegion label={m.upload_plate_region()}>
        {/* NOTE: #461; fixed columns share the width evenly, so 12 columns fit 64rem. */}
        <Table aria-labelledby={captionId} className="min-w-5xl table-fixed border-separate">
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-12 px-1 text-center">
                {m.upload_plate_row()}
              </TableHead>
              {PLATE_COLUMNS.map((column: PlateColumn) => (
                <TableHead key={column} scope="col" className="px-1 text-center">
                  {selection
                    ? headerButton(
                        m.upload_select_column({ column: String(column) }),
                        columnWells(column),
                        String(column),
                      )
                    : column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {PLATE_ROWS.map((row: PlateRow) => (
              <TableRow key={row} className="hover:bg-transparent">
                <TableHead scope="row" className="px-1 text-center">
                  {selection ? headerButton(m.upload_select_row({ row }), rowWells(row), row) : row}
                </TableHead>
                {PLATE_COLUMNS.map((column) => {
                  const well = wellId(row, column);
                  const value = absorbance.get(well);
                  const mark = marks.get(well);
                  const selected = selection?.selected.has(well) ?? false;
                  const shade =
                    value === null || value === undefined
                      ? "bg-background text-foreground border border-dashed border-muted-foreground"
                      : HEAT_CLASSES[heatLevel(Number(value), low, high) - 1];
                  const valueText =
                    value === undefined
                      ? m.upload_well_no_value()
                      : value === null
                        ? m.upload_well_overflow()
                        : m.upload_well_absorbance({ value: formatDecimal(value) });
                  const content = (
                    <>
                      <span aria-hidden="true" className="text-xs tabular-nums">
                        {value === undefined || value === null
                          ? m.upload_well_overflow_short()
                          : formatDecimal(value)}
                      </span>
                      {mark ? (
                        <span
                          aria-hidden="true"
                          className="rounded-sm bg-background/90 px-1 font-semibold text-[0.65rem] text-foreground leading-4"
                        >
                          {markTag(mark, sampleIndex)}
                        </span>
                      ) : null}
                      {selected ? (
                        <CheckIcon
                          aria-hidden="true"
                          className="absolute top-0.5 right-0.5 size-3.5 rounded-full bg-primary p-0.5 text-primary-foreground"
                        />
                      ) : null}
                    </>
                  );
                  const cellClass = cn(
                    "relative flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-md",
                    shade,
                    mark ? MARK_RING[mark.role] : null,
                    selected ? "outline-3 outline-primary outline-offset-1" : null,
                  );
                  return (
                    <TableCell key={well} className="p-0.5">
                      {selection ? (
                        <button
                          type="button"
                          ref={(element) => {
                            if (element) buttons.current.set(well, element);
                            else buttons.current.delete(well);
                          }}
                          tabIndex={well === focused ? 0 : -1}
                          aria-pressed={selected}
                          aria-label={m.upload_well_name({
                            well,
                            value: valueText,
                            mark: markText(mark, sampleIndex),
                          })}
                          className={cn(
                            cellClass,
                            "focus-visible:outline-3 focus-visible:outline-ring focus-visible:outline-offset-1",
                          )}
                          onClick={(event) => onClick(well, event)}
                          onKeyDown={(event) => onKeyDown(well, event)}
                          onFocus={() => setFocused(well)}
                        >
                          {content}
                        </button>
                      ) : (
                        <div className={cellClass}>
                          <span className="sr-only">
                            {m.upload_well_name({
                              well,
                              value: valueText,
                              mark: markText(mark, sampleIndex),
                            })}
                          </span>
                          {content}
                        </div>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollRegion>
    </div>
  );
}
