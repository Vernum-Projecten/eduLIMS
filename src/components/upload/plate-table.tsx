// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { type ReactNode, useId } from "react";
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
import { PLATE_COLUMNS, PLATE_ROWS, type WellId, wellId } from "@/lib/plate";
import type { UploadView } from "@/server/upload/uploads";

/**
 * A plate of 96 wells as a table of 8 rows by 12 columns with row and column headers (WCAG 2.1
 * SC 1.3.1): each cell shows the well's absorbance and what `renderWell` gives for it, which can
 * point `aria-describedby` at the absorbance's id. The cells are compact, so the whole plate
 * fits a laptop screen beside the sidebar (#461); a narrower window scrolls the table in its own
 * region, so the page reflows at 320 px (SC 1.4.10). The name sits above the region, so it reads
 * in full whatever the table's width.
 */
export function PlateTable({
  view,
  renderWell,
}: Readonly<{
  view: UploadView;
  renderWell: (well: WellId, absorbanceId: string) => ReactNode;
}>) {
  const id = useId();
  const captionId = `${id}-caption`;
  const absorbance = new Map(view.wells.map((well) => [well.well, well.absorbance]));
  return (
    <div className="flex flex-col gap-2">
      <p id={captionId} className="text-muted-foreground text-sm">
        {m.upload_plate_caption({
          wavelength: String(view.wavelengthNm),
          serial: view.readerSerialNumber,
        })}
      </p>
      <ScrollRegion label={m.upload_plate_region()}>
        {/* NOTE: #461; fixed columns share the width evenly and a select's longest option never
            widens its column, so 12 columns fit 64rem; below that the region scrolls. */}
        <Table aria-labelledby={captionId} className="min-w-5xl table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-12 px-1 text-center">
                {m.upload_plate_row()}
              </TableHead>
              {PLATE_COLUMNS.map((column) => (
                <TableHead key={column} scope="col" className="px-1 text-center">
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {PLATE_ROWS.map((row) => (
              <TableRow key={row}>
                <TableHead scope="row" className="px-1 text-center">
                  {row}
                </TableHead>
                {PLATE_COLUMNS.map((column) => {
                  const well = wellId(row, column);
                  const value = absorbance.get(well);
                  const absorbanceId = `${id}-${well}`;
                  return (
                    <TableCell key={well} className="whitespace-normal p-1 align-top">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span id={absorbanceId} className="sr-only">
                          {value === undefined
                            ? m.upload_well_no_value()
                            : m.upload_well_absorbance({ value: formatDecimal(value) })}
                        </span>
                        {/* The short value for the eye; the line above reads it in full. */}
                        <span
                          aria-hidden="true"
                          className="text-muted-foreground text-xs tabular-nums"
                        >
                          {value === undefined ? m.upload_well_no_value() : formatDecimal(value)}
                        </span>
                        {renderWell(well, absorbanceId)}
                      </div>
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
