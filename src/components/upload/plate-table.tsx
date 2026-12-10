// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import type { ReactNode } from "react";
import { ScrollRegion } from "@/components/lab-records/scroll-region";
import {
  Table,
  TableBody,
  TableCaption,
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
 * SC 1.3.1): each cell shows the well's absorbance and what `renderWell` gives for it. The table
 * scrolls in its own region, so the page reflows at 320 px (SC 1.4.10).
 */
export function PlateTable({
  view,
  renderWell,
}: Readonly<{ view: UploadView; renderWell: (well: WellId) => ReactNode }>) {
  const absorbance = new Map(view.wells.map((well) => [well.well, well.absorbance]));
  return (
    <ScrollRegion label={m.upload_plate_region()}>
      <Table>
        <TableCaption className="mt-0 mb-2 caption-top">
          {m.upload_plate_caption({
            wavelength: String(view.wavelengthNm),
            serial: view.readerSerialNumber,
          })}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{m.upload_plate_row()}</TableHead>
            {PLATE_COLUMNS.map((column) => (
              <TableHead key={column} scope="col" className="text-center">
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {PLATE_ROWS.map((row) => (
            <TableRow key={row}>
              <TableHead scope="row" className="text-center">
                {row}
              </TableHead>
              {PLATE_COLUMNS.map((column) => {
                const well = wellId(row, column);
                const value = absorbance.get(well);
                return (
                  <TableCell key={well} className="align-top">
                    <div className="flex min-w-32 flex-col gap-1">
                      <span className="text-muted-foreground text-xs">
                        {value === undefined
                          ? m.upload_well_no_value()
                          : m.upload_well_absorbance({ value: formatDecimal(value) })}
                      </span>
                      {renderWell(well)}
                    </div>
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollRegion>
  );
}
