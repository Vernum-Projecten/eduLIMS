// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { TableIcon, Trash2Icon } from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddSampleForm } from "@/components/correct-values/add-sample";
import { CellEditor } from "@/components/correct-values/cell-editor";
import {
  cellKey,
  gridOf,
  nextCell,
  type Position,
  sampleRows,
} from "@/components/correct-values/grid-model";
import { EditLimits, LimitsText } from "@/components/correct-values/limits-dialog";
import { ScrollRegion } from "@/components/lab-records/scroll-region";
import { PAGE_TITLE_ID } from "@/components/shell/page-frame";
import { RowActions } from "@/components/shell/row-actions";
import { focusById } from "@/components/simulations/focus";
import { useSimulationAction } from "@/components/simulations/use-simulation-action";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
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
import { formatDecimal, formatNumber } from "@/lib/i18n/format";
import { unitSymbol } from "@/lib/ucum";
import { removeSampleValuesFn, setCorrectValuesFn } from "@/server/correct-values/functions";
import {
  correctValuesInvalidation,
  correctValuesQueryOptions,
} from "@/server/correct-values/query-options";
import { simulationMutationOptions } from "@/server/simulations/query-options";

/** What the page's status line says after a save, and how to take a clear back (WCAG 3.3.4). */
export interface GridStatus {
  message: string;
  undo?: () => Promise<void>;
}

/** The id of the grid's one-line instruction, which every cell editor names too. */
const GRID_HELP = "values-grid-help";
/** The id of the grid's scroll region, where focus goes when the cell it had is gone. */
const GRID_REGION = "values-grid";

/** Returns the id of the button of a cell. */
function cellId(row: number, column: number): string {
  return `values-grid-cell-${row}-${column}`;
}

/** Where focus goes after a change: the same sample and test when they are still there. */
interface Pending {
  sampleKey: string;
  testId: string;
  at: Position;
}

/**
 * The correct values of a simulation as one grid (D10, D13, #401, #462): every active test of
 * the catalogue as a column with its accuracy limits in a second header row, the sample numbers
 * as rows, the correct value in each cell; an empty cell holds no correct value. A teacher adds
 * a sample number above the grid; its row stays on this screen until its first value is saved.
 * Each row's menu removes the row with all its values in one write, with Undo. The grid is one
 * Tab stop: the arrow keys, Home and End move between the cells (a roving tabindex), Enter edits
 * a cell, Enter saves, Escape or leaving the cell cancels, and saving it empty clears the value,
 * with Undo in the page's status line (WCAG 2.1.1, 3.3.4). It scrolls in a named region
 * (WCAG 1.4.10). Teacher-scoped: the read behind it refuses every other caller (Q-SIM-1).
 */
export function ValuesGrid({
  simulationId,
  onSaved,
}: Readonly<{
  simulationId: string;
  /** Takes what a saved or cleared cell says, for the page's status line (WCAG 4.1.3). */
  onSaved: (status: GridStatus) => void;
}>) {
  const { data: page, isFetching } = useSuspenseQuery(correctValuesQueryOptions(simulationId));
  // Sample numbers added on this screen that have no stored value yet (UI state, #462).
  const [added, setAdded] = useState<string[]>([]);
  const grid = useMemo(() => gridOf(page, added), [page, added]);
  const [active, setActive] = useState<Position>({ row: 0, column: 0 });
  const [editing, setEditing] = useState<Position | null>(null);
  const pending = useRef<Pending | null>(null);
  const queryClient = useQueryClient();
  const keys = correctValuesInvalidation.values(simulationId);
  const callSet = useServerFn(setCorrectValuesFn);
  const callRemoveSample = useServerFn(removeSampleValuesFn);
  const restore = useSimulationAction(simulationMutationOptions(queryClient, callSet, keys), {
    success: null,
  });
  const removeSample = useSimulationAction(
    simulationMutationOptions(queryClient, callRemoveSample, keys),
    { success: null },
  );
  const rows = grid.samples.length;
  const columns = grid.tests.length;
  const current = {
    row: Math.min(active.row, Math.max(rows - 1, 0)),
    column: Math.min(active.column, Math.max(columns - 1, 0)),
  };

  // After a change the grid reads anew: focus stays on the sample and test it was on, or moves
  // to the nearest cell when its row or column went, or to the region when no cell is left
  // (WCAG 2.4.3).
  useEffect(() => {
    const target = pending.current;
    if (!target) return;
    pending.current = null;
    const row = grid.samples.findIndex((sample) => sample.toLowerCase() === target.sampleKey);
    const column = grid.tests.findIndex((test) => test.id === target.testId);
    if (rows === 0 || columns === 0) {
      focusById(GRID_REGION);
      if (document.activeElement?.id !== GRID_REGION) focusById(PAGE_TITLE_ID);
      return;
    }
    const next = {
      row: row >= 0 ? row : Math.min(target.at.row, rows - 1),
      column: column >= 0 ? column : Math.min(target.at.column, columns - 1),
    };
    setActive(next);
    focusById(cellId(next.row, next.column));
  }, [grid, rows, columns]);

  const close = useCallback((at: Position, refocus: boolean) => {
    setEditing(null);
    if (refocus) requestAnimationFrame(() => focusById(cellId(at.row, at.column)));
  }, []);

  if (columns === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TableIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{m.correct_values_no_tests_title()}</EmptyTitle>
          <EmptyDescription>{m.correct_values_no_tests_description()}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const firstTest = grid.tests[0]?.id ?? "";

  const addSample = (sampleNumber: string) => {
    pending.current = {
      sampleKey: sampleNumber.toLowerCase(),
      testId: firstTest,
      at: { row: rows, column: 0 },
    };
    setAdded((previous) => [...previous, sampleNumber]);
    onSaved({ message: m.correct_values_add_sample_done({ sample: sampleNumber }) });
  };

  const dropAdded = (sampleNumber: string) =>
    setAdded((previous) =>
      previous.filter((sample) => sample.toLowerCase() !== sampleNumber.toLowerCase()),
    );

  const removeRow = async (sampleNumber: string, row: number) => {
    const here = {
      sampleKey: sampleNumber.toLowerCase(),
      testId: firstTest,
      at: { row, column: 0 },
    };
    const stored = sampleRows(grid, sampleNumber);
    // Set before the write: the grid reads anew while the write settles.
    pending.current = here;
    if (stored.length > 0) {
      try {
        await removeSample.mutateAsync({ simulationId, sampleNumber });
      } catch {
        // NOTE: the mutation's toast names the refusal (WCAG 4.1.3); the row stays as it was.
        pending.current = null;
        return;
      }
    }
    dropAdded(sampleNumber);
    onSaved({
      message: m.correct_values_remove_sample_done({
        sample: sampleNumber,
        count: formatNumber(stored.length),
      }),
      undo: async () => {
        if (stored.length > 0) await restore.mutateAsync({ simulationId, rows: stored });
        else setAdded((previous) => [...previous, sampleNumber]);
        pending.current = here;
        onSaved({ message: m.correct_values_remove_sample_restored({ sample: sampleNumber }) });
      },
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, at: Position) => {
    const next = nextCell(event.key, at, rows, columns);
    if (!next) return;
    event.preventDefault();
    setActive(next);
    focusById(cellId(next.row, next.column));
  };

  return (
    <div className="flex flex-col gap-4" aria-busy={isFetching}>
      <AddSampleForm samples={grid.samples} onAdd={addSample} />
      <div className="flex flex-col gap-2">
        <p id={GRID_HELP} className="text-muted-foreground text-sm">
          {m.correct_values_grid_help()}
        </p>
        <ScrollRegion id={GRID_REGION} label={m.correct_values_grid_region()}>
          <Table>
            <TableCaption className="sr-only">{m.correct_values_grid_caption()}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="sticky left-0 bg-background">
                  {m.correct_values_col_sample()}
                </TableHead>
                <TableHead scope="col" className="w-10">
                  <span className="sr-only">{m.correct_values_col_actions()}</span>
                </TableHead>
                {grid.tests.map((test) => (
                  <TableHead key={test.id} scope="col" className="min-w-40 whitespace-normal">
                    <span className="font-semibold">{test.name}</span>
                    {test.unit && (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        ({unitSymbol(test.unit)})
                      </span>
                    )}
                  </TableHead>
                ))}
              </TableRow>
              <TableRow>
                <TableHead scope="row" className="sticky left-0 bg-background font-normal">
                  {m.correct_values_grid_limits_row()}
                </TableHead>
                <TableCell />
                {grid.tests.map((test) => (
                  <TableHead
                    key={test.id}
                    className="whitespace-normal py-2 align-top font-normal text-xs"
                  >
                    <div className="flex flex-col items-start gap-1.5">
                      <LimitsText test={test} blocksStart={false} />
                      <EditLimits test={test} />
                    </div>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={columns + 2}
                    className="whitespace-normal py-6 text-center text-muted-foreground"
                  >
                    {m.correct_values_no_samples()}
                  </TableCell>
                </TableRow>
              )}
              {grid.samples.map((sampleNumber, row) => (
                <TableRow key={sampleNumber.toLowerCase()}>
                  <TableHead
                    scope="row"
                    className="sticky left-0 bg-background font-medium whitespace-nowrap"
                  >
                    {sampleNumber}
                  </TableHead>
                  <TableCell className="p-1">
                    <RowActions label={m.correct_values_row_actions({ sample: sampleNumber })}>
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => void removeRow(sampleNumber, row)}
                      >
                        <Trash2Icon aria-hidden="true" />
                        {m.correct_values_remove_sample()}
                      </DropdownMenuItem>
                    </RowActions>
                  </TableCell>
                  {grid.tests.map((test, column) => {
                    const at = { row, column };
                    const entry = grid.cells.get(cellKey(sampleNumber, test.id)) ?? null;
                    const name = m.correct_values_grid_cell({
                      test: test.name,
                      sample: sampleNumber,
                    });
                    const shown = entry
                      ? `${formatDecimal(entry.value)}${test.unit ? ` ${unitSymbol(test.unit)}` : ""}`
                      : null;
                    const isEditing = editing?.row === row && editing.column === column;
                    return (
                      <TableCell key={test.id} className="scroll-ml-32 p-1">
                        {isEditing ? (
                          <CellEditor
                            simulationId={simulationId}
                            sampleNumber={sampleNumber}
                            test={test}
                            entry={entry}
                            fieldId={`${cellId(row, column)}-field`}
                            helpText={m.correct_values_grid_help()}
                            onClose={(refocus) => close(at, refocus)}
                            onWritten={(written) => {
                              const here = {
                                sampleKey: sampleNumber.toLowerCase(),
                                testId: test.id,
                                at,
                              };
                              pending.current = here;
                              setEditing(null);
                              const { cleared } = written;
                              onSaved({
                                message: written.message,
                                ...(cleared && {
                                  undo: async () => {
                                    await restore.mutateAsync({
                                      simulationId,
                                      rows: [cleared.row],
                                    });
                                    pending.current = here;
                                    onSaved({ message: cleared.restored });
                                  },
                                }),
                              });
                            }}
                          />
                        ) : (
                          <Button
                            id={cellId(row, column)}
                            type="button"
                            variant="ghost"
                            tabIndex={current.row === row && current.column === column ? 0 : -1}
                            aria-label={`${name}: ${shown ?? m.correct_values_grid_no_value()}`}
                            className="w-full justify-start tabular-nums"
                            onFocus={() => setActive(at)}
                            onClick={() => {
                              setActive(at);
                              setEditing(at);
                            }}
                            onKeyDown={(event) => onKeyDown(event, at)}
                          >
                            {shown ?? (
                              <span aria-hidden="true" className="text-muted-foreground">
                                –
                              </span>
                            )}
                          </Button>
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
    </div>
  );
}
