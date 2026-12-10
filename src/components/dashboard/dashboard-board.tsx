// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { type FocusEvent, type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { LabLogo } from "@/components/simulations/lab-logo";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
import type { AccuracyStatus, BoardSort } from "@/lib/dashboard";
import { orderBoard } from "@/lib/dashboard";
import type { BoardCell, BoardColumn, BoardLab } from "@/lib/dashboard-board";
import {
  accuracyStatusLabel,
  cellLabel,
  formatDuration,
  pendingText,
  valueWithUnit,
} from "@/lib/i18n/dashboard-labels";
import { formatDecimal, formatList, formatNumber } from "@/lib/i18n/format";
import { labLogoSrc } from "@/lib/lab-logo";
import { cn } from "@/lib/utils";
import { cellLook, STATUS_MARK } from "./accuracy-mark";

// NOTE: owner 2026-11-20 on #271; the lab and its summary stay in view while the cells scroll.
// Below `sm` only a narrow lab column stays and below `xl` the position too (WCAG 1.4.10).
const STICKY = "sticky z-10 bg-background";
const POSITION_COLUMN = "w-12 min-w-12 bg-background sm:sticky sm:left-0 sm:z-10";
const LAB_COLUMN = cn(STICKY, "left-0 w-28 min-w-28 sm:left-12 sm:w-48 sm:min-w-48");
const SUMMARY = [
  { id: "green", width: "w-16 min-w-16", left: "xl:left-[15rem]" },
  { id: "yellow", width: "w-16 min-w-16", left: "xl:left-[19rem]" },
  { id: "red", width: "w-16 min-w-16", left: "xl:left-[23rem]" },
  { id: "released", width: "w-24 min-w-24", left: "xl:left-[27rem]" },
  { id: "median", width: "w-28 min-w-28", left: "xl:left-[33rem]" },
] as const;
type SummaryId = (typeof SUMMARY)[number]["id"];
const STATUSES: readonly AccuracyStatus[] = ["green", "yellow", "red"];

function summaryHeader(id: SummaryId): string {
  switch (id) {
    case "green":
      return m.dashboard_col_green();
    case "yellow":
      return m.dashboard_col_yellow();
    case "red":
      return m.dashboard_col_red();
    case "released":
      return m.dashboard_col_released();
    case "median":
      return m.dashboard_col_median();
    default: {
      const unknown: never = id;
      return unknown;
    }
  }
}

function summaryText(id: SummaryId, summary: BoardLab["summary"]): string {
  switch (id) {
    case "green":
    case "yellow":
    case "red":
      return formatNumber(summary[id]);
    case "released":
      return m.dashboard_released_of({
        released: formatNumber(summary.released),
        requested: formatNumber(summary.requested),
      });
    case "median":
      return summary.medianTurnaroundMs === null
        ? m.dashboard_median_none()
        : formatDuration(summary.medianTurnaroundMs);
    default: {
      const unknown: never = id;
      return unknown;
    }
  }
}

/** Returns the stable id of a cell: its lab and its column, the same across every refresh. */
function cellId(labId: string, columnKey: string): string {
  return `${labId}/${columnKey}`;
}

/**
 * Keeps keyboard focus on the focused cell across a refresh (WCAG 2.4.3, 2.4.7). The region's
 * focus events record the focused cell by its stable id; when a refresh leaves focus on the body
 * (a browser may drop it from a node that moves or is replaced), the cell is found again by that
 * id and focused without scrolling. A cell the user leaves for the page is forgotten.
 */
function useKeepCellFocus(region: RefObject<HTMLElement | null>) {
  const focused = useRef<string | null>(null);
  const onFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    focused.current = event.target.dataset["cell"] ?? null;
  }, []);
  const onBlur = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      const next = event.relatedTarget;
      if (next instanceof Node && region.current?.contains(next)) return;
      const left = event.target;
      // A cell still in the document was left by the user; a removed one was replaced.
      queueMicrotask(() => {
        if (left.isConnected) focused.current = null;
      });
    },
    [region],
  );
  useLayoutEffect(() => {
    const id = focused.current;
    const active = document.activeElement;
    if (id === null || (active !== null && active !== document.body)) return;
    const target = region.current?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`);
    target?.focus({ preventScroll: true });
  });
  return { onFocus, onBlur };
}

function Detail({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * One cell of the board: its value or state as text with an icon. It opens its details in a
 * popover on Enter, Space, a click or a tap; Escape closes it and returns focus to the cell.
 */
function Cell({
  lab,
  column,
  cell,
  readAt,
}: Readonly<{
  lab: BoardLab;
  column: BoardColumn;
  cell: BoardCell | undefined;
  readAt: string;
}>) {
  const look = cellLook(cell);
  const Icon = look.icon;
  const label = cellLabel(lab.name, column, cell, readAt);
  let text: string = m.dashboard_state_not_requested();
  if (cell?.state === "released") text = formatDecimal(cell.value);
  else if (cell !== undefined) text = pendingText(cell, readAt);
  // The popover wraps every cell, so a cell that changes state keeps its button and its focus.
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          data-cell={cellId(lab.labId, column.key)}
          className={cn(
            "flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring",
            look.className,
          )}
        >
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate tabular-nums">{text}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" aria-label={label} className="w-64">
        <p className="font-medium">{label}</p>
        <dl className="flex flex-col gap-1">
          <Detail
            label={m.dashboard_detail_correct()}
            value={valueWithUnit(column.correctValue, column)}
          />
          {cell === undefined ? null : cell.state === "released" ? (
            <>
              <Detail
                label={m.dashboard_detail_value()}
                value={valueWithUnit(cell.value, column)}
              />
              <Detail
                label={m.dashboard_detail_turnaround()}
                value={formatDuration(cell.turnaroundMs)}
              />
              <Detail
                label={m.dashboard_detail_status()}
                value={accuracyStatusLabel(cell.status)}
              />
            </>
          ) : (
            <Detail
              label={m.dashboard_detail_open()}
              value={formatDuration(Date.parse(readAt) - Date.parse(cell.enteredAt))}
            />
          )}
          {cell !== undefined && (
            <Detail
              label={m.dashboard_detail_not_offered()}
              value={
                cell.notOffered.length === 0
                  ? m.dashboard_detail_none()
                  : formatList(cell.notOffered)
              }
            />
          )}
        </dl>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The board of the running simulation (D11, G-01, G-03; owner 2026-11-20 on #271): a row per
 * lab with its position, its summary and a cell per sample and test of the answer model. A real
 * table with row and column headers, in a named region that scrolls and takes keyboard focus
 * (WCAG 1.3.1, 2.1.1, 1.4.10). Every value comes from the server's read; the order is the one
 * tested rule {@link orderBoard}.
 */
export function DashboardBoard({
  name,
  columns,
  labs,
  readAt,
  sort,
}: Readonly<{
  name: string;
  columns: readonly BoardColumn[];
  labs: readonly BoardLab[];
  readAt: string;
  sort: BoardSort;
}>) {
  const rows = orderBoard(
    labs.map((lab) => ({
      ...lab,
      green: lab.summary.green,
      red: lab.summary.red,
      medianTurnaroundMs: lab.summary.medianTurnaroundMs,
    })),
    sort,
  );
  const region = useRef<HTMLElement>(null);
  const focus = useKeepCellFocus(region);
  return (
    <section
      ref={region}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
      aria-label={m.dashboard_board_label({ name })}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard (WCAG 2.1.1).
      tabIndex={0}
      className="relative max-h-[70svh] scroll-pt-20 scroll-pl-28 overflow-auto rounded-lg border outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:scroll-pl-60 xl:scroll-pl-[40rem] [&>[data-slot=table-container]]:overflow-visible"
    >
      <Table>
        <TableCaption className="sr-only">{m.dashboard_board_caption()}</TableCaption>
        <TableHeader className="sticky top-0 z-20 bg-background shadow-[inset_0_-1px_0_var(--color-border)]">
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={POSITION_COLUMN}>
              <span className="sr-only">{m.dashboard_col_position()}</span>
              <span aria-hidden="true">#</span>
            </TableHead>
            <TableHead scope="col" className={LAB_COLUMN}>
              {m.dashboard_col_lab()}
            </TableHead>
            {SUMMARY.map((column) => {
              const status = STATUSES.find((s) => s === column.id);
              const Icon = status ? STATUS_MARK[status].icon : null;
              return (
                <TableHead
                  key={column.id}
                  scope="col"
                  className={cn(column.width, "bg-background xl:sticky xl:z-10", column.left)}
                >
                  <span className="inline-flex items-center gap-1">
                    {Icon && status && (
                      <Icon
                        aria-hidden="true"
                        className={cn("size-3.5", STATUS_MARK[status].text)}
                      />
                    )}
                    {summaryHeader(column.id)}
                  </span>
                </TableHead>
              );
            })}
            <TableHead scope="col" className="w-24 min-w-24">
              {m.dashboard_col_not_offered()}
            </TableHead>
            {columns.map((column) => (
              <TableHead key={column.key} scope="col" className="h-auto min-w-32 py-2 align-bottom">
                <span className="flex flex-col whitespace-normal">
                  <span className="font-semibold">{column.sampleNumber}</span>
                  <span className="font-normal text-muted-foreground">{column.testName}</span>
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((lab) => {
            const cells = new Map(lab.cells.map((cell) => [cell.key, cell]));
            return (
              <TableRow key={lab.labId} className="hover:bg-transparent">
                <TableCell className={cn(POSITION_COLUMN, "font-semibold tabular-nums")}>
                  <span className="sr-only">
                    {m.dashboard_position({ position: String(lab.position) })}
                  </span>
                  <span aria-hidden="true">{formatNumber(lab.position)}</span>
                </TableCell>
                <TableHead
                  scope="row"
                  className={cn(LAB_COLUMN, "whitespace-normal font-medium sm:whitespace-nowrap")}
                >
                  <span className="flex items-center gap-2">
                    <LabLogo
                      src={lab.logoVersion === null ? null : labLogoSrc(lab.labId, lab.logoVersion)}
                      alt=""
                      size="sm"
                    />
                    <span className="min-w-0 break-words sm:truncate">{lab.name}</span>
                  </span>
                </TableHead>
                {SUMMARY.map((column) => (
                  <TableCell
                    key={column.id}
                    className={cn("bg-background tabular-nums xl:sticky xl:z-10", column.left)}
                  >
                    {summaryText(column.id, lab.summary)}
                  </TableCell>
                ))}
                <TableCell className="tabular-nums">{formatNumber(lab.notOffered)}</TableCell>
                {columns.map((column) => (
                  <TableCell key={column.key} className="p-1">
                    <Cell lab={lab} column={column} cell={cells.get(column.key)} readAt={readAt} />
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
}
