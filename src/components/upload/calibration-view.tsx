// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { defineChart, dot, lineY } from "@tanstack/charts";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { InfoIcon, TriangleAlertIcon } from "lucide-react";
import { useMemo } from "react";
import { EduChart } from "@/components/charts/edu-chart";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import type { Calibration, CalibrationResult } from "@/lib/calibration";
import { chartSeriesColor } from "@/lib/charts/palette";
import type { ChartTableColumn } from "@/lib/charts/table";
import { formatDecimal, formatNumber } from "@/lib/i18n/format";
import { getLocale } from "@/lib/i18n/locale";
import { formatLabNumber } from "@/lib/lab-number";
import type { WellId } from "@/lib/plate";
import type { MarkGroup } from "@/lib/plate-marks";
import { unitSymbol } from "@/lib/ucum";

/** One point of the chart: a standard well, or an end of the fitted line. */
interface CurvePoint {
  readonly key: string;
  readonly kind: "standard" | "line";
  readonly concentration: number;
  readonly absorbance: number;
  readonly well: WellId | null;
}

const number = (value: number) => formatNumber(value, { maximumFractionDigits: 4 });

function points(calibration: Calibration<WellId, string>): CurvePoint[] {
  const low = Number(calibration.range.low);
  const high = Number(calibration.range.high);
  return [
    ...calibration.points.map((point) => ({
      key: point.well,
      kind: "standard" as const,
      concentration: Number(point.concentration),
      absorbance: point.absorbance,
      well: point.well,
    })),
    ...[low, high].map((x, index) => ({
      key: `line-${index}`,
      kind: "line" as const,
      concentration: x,
      absorbance: calibration.slope * x + calibration.intercept,
      well: null,
    })),
  ];
}

function definition(rows: readonly CurvePoint[], unit: string) {
  return defineChart({
    marks: [
      lineY(
        rows.filter((row) => row.kind === "line"),
        {
          id: "line",
          x: "concentration",
          y: "absorbance",
          key: "key",
          stroke: chartSeriesColor(1),
        },
      ),
      dot(
        rows.filter((row) => row.kind === "standard"),
        {
          id: "standards",
          x: "concentration",
          y: "absorbance",
          key: "key",
          r: 5,
          fill: chartSeriesColor(0),
        },
      ),
    ],
    scales: {
      x: {
        scale: scaleLinear,
        nice: true,
        grid: true,
        axis: { label: m.upload_chart_axis_x({ unit }), ticks: { format: number } },
      },
      y: {
        scale: scaleLinear,
        nice: true,
        grid: true,
        axis: { label: m.upload_chart_axis_y(), ticks: { format: number } },
      },
    },
  });
}

function columns(unit: string): ChartTableColumn<CurvePoint>[] {
  return [
    { id: "well", header: m.upload_col_well(), cell: (row) => row.well ?? "" },
    {
      id: "concentration",
      header: m.upload_chart_axis_x({ unit }),
      cell: (row) => number(row.concentration),
      numeric: true,
    },
    {
      id: "absorbance",
      header: m.upload_chart_axis_y(),
      cell: (row) => number(row.absorbance),
      numeric: true,
    },
  ];
}

/** Returns what the team still has to mark, for a line that cannot be drawn yet. */
function waitingText(error: "no_blank" | "too_few_standards" | "flat_line"): string {
  switch (error) {
    case "no_blank":
      return m.upload_calibration_no_blank();
    case "too_few_standards":
      return m.upload_calibration_too_few_standards();
    case "flat_line":
      return m.upload_calibration_flat_line();
  }
}

/**
 * The calibration line eduLIMS calculated from the team's marks and the concentration of every
 * marked sample (S4, #278): the line through `EduChart` with its table view, the fit in numbers,
 * and a table of the samples. A sample outside the range of the standards shows no number, with
 * an icon and text (SC 1.4.1). It shows what the team entered and the plate only: no correct
 * value (Q-SIM-1).
 */
export function CalibrationView({
  result,
  groups,
  unit,
  sampleNumbers,
}: Readonly<{
  result: CalibrationResult<WellId, string>;
  groups: readonly MarkGroup[];
  unit: string | null;
  sampleNumbers: ReadonlyMap<string, string>;
}>) {
  const locale = getLocale();
  const symbol = unit === null ? "" : unitSymbol(unit);
  const calibration = result.ok ? result.calibration : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the locale is what the labels read.
  const chart = useMemo(
    () => (calibration ? definition(points(calibration), symbol) : null),
    [calibration, symbol, locale],
  );
  if (!result.ok || calibration === null || chart === null) {
    return (
      <Alert>
        <InfoIcon aria-hidden="true" />
        <AlertTitle>{m.upload_calibration_heading()}</AlertTitle>
        <AlertDescription>{waitingText(result.ok ? "flat_line" : result.error)}</AlertDescription>
      </Alert>
    );
  }
  const samples = groups.flatMap((group) => (group.role === "sample" ? [group] : []));
  const byKey = new Map(calibration.samples.map((sample) => [sample.key, sample]));
  const rows = points(calibration).filter((row) => row.kind === "standard");
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby="calibration-heading">
        <h3 id="calibration-heading" className="font-medium text-lg">
          {m.upload_calibration_heading()}
        </h3>
        <p className="text-sm tabular-nums">
          {m.upload_calibration_numbers({
            slope: number(calibration.slope),
            intercept: number(calibration.intercept),
            rSquared: formatNumber(calibration.rSquared, { maximumFractionDigits: 4 }),
            blank: number(calibration.blank),
          })}
        </p>
        <EduChart
          definition={chart}
          ariaLabel={m.upload_chart_label()}
          description={m.upload_chart_description()}
          height={320}
          legend={[
            { id: "standards", label: m.upload_chart_standards(), shape: "circle", colorIndex: 0 },
            { id: "line", label: m.upload_chart_line(), shape: "square", colorIndex: 1 },
          ]}
          table={{
            caption: m.upload_chart_label(),
            rows,
            columns: columns(symbol),
            rowKey: (row) => row.key,
          }}
        />
      </section>
      <Table>
        <TableCaption className="caption-top text-left font-medium text-foreground text-lg">
          {m.upload_concentrations_heading()}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{m.upload_col_sample()}</TableHead>
            <TableHead scope="col">{m.upload_col_wells()}</TableHead>
            <TableHead scope="col" className="text-right">
              {m.upload_col_absorbance()}
            </TableHead>
            <TableHead scope="col">{m.upload_col_concentration()}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {samples.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-muted-foreground">
                {m.upload_concentrations_none()}
              </TableCell>
            </TableRow>
          ) : (
            samples.map((group) => {
              const sample = byKey.get(group.labNumber);
              return (
                <TableRow key={group.labNumber}>
                  <TableHead scope="row" className="font-normal">
                    {m.upload_group_sample({
                      index: String(group.index),
                      sample: sampleNumbers.get(group.labNumber) ?? "",
                      labNumber: formatLabNumber(group.labNumber),
                    })}
                  </TableHead>
                  <TableCell>{group.wells.join(", ")}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {sample ? number(sample.absorbance) : ""}
                  </TableCell>
                  <TableCell>
                    {sample?.concentration ? (
                      <span className="font-medium tabular-nums">
                        {formatDecimal(sample.concentration)} {symbol}
                      </span>
                    ) : (
                      <span className="flex items-start gap-1.5">
                        <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                        {sample?.position === "below"
                          ? m.upload_outside_below()
                          : m.upload_outside_above()}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}
