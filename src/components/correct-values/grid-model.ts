// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The model behind the grid of correct values (D10, #401, #462): which tests are its columns,
// which sample numbers its rows, and the example layout the paste dialog shows. Pure, so the
// unit tests cover it without a browser.
import type { TestRow } from "@/components/correct-values/limits-dialog";
import type { CorrectValueEntry, CorrectValuesPage } from "@/server/correct-values/queries";

/** The grid of a simulation: its tests as columns, its sample numbers as rows, values by cell. */
export interface Grid {
  tests: TestRow[];
  samples: string[];
  cells: Map<string, CorrectValueEntry>;
}

/** Returns the key of a sample number and a test, the sample number regardless of case. */
export function cellKey(sampleNumber: string, testId: string): string {
  return `${sampleNumber.toLowerCase()}\u0000${testId}`;
}

function byName(a: { name: string; id: string }, b: { name: string; id: string }): number {
  return a.name.localeCompare(b.name, "en") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Returns the grid of a page (#462). The columns are every active test of the catalogue, so a
 * teacher can type a value before anything is stored, plus a retired test the simulation still
 * has values or limits for; by name. The rows are the stored sample numbers in the server's
 * order, then each sample number the teacher `added` on this screen that has no value yet, in
 * the order added. Sample numbers match regardless of case.
 */
export function gridOf(page: CorrectValuesPage, added: readonly string[]): Grid {
  const samples: string[] = [];
  const seen = new Set<string>();
  const cells = new Map<string, CorrectValueEntry>();
  for (const value of page.values) {
    const key = value.sampleNumber.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      samples.push(value.sampleNumber);
    }
    cells.set(cellKey(value.sampleNumber, value.testId), value);
  }
  for (const sample of added) {
    const key = sample.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    samples.push(sample);
  }
  const used = new Set(page.tests.map((test) => test.id));
  const tests: TestRow[] = [
    ...page.tests.map((test) => ({ ...test, simulationId: page.simulationId })),
    ...page.options
      .filter((option) => !used.has(option.id))
      .map((option) => ({
        ...option,
        retired: false,
        values: 0,
        limits: null,
        simulationId: page.simulationId,
      })),
  ].sort(byName);
  return { tests, samples, cells };
}

/** A cell by its position. */
export interface Position {
  row: number;
  column: number;
}

/** Returns the cell a key moves to from `at`, or `null` for a key the grid does not take. */
export function nextCell(
  key: string,
  at: Position,
  rows: number,
  columns: number,
): Position | null {
  const clamp = (value: number, size: number) => Math.min(Math.max(value, 0), size - 1);
  switch (key) {
    case "ArrowUp":
      return { row: clamp(at.row - 1, rows), column: at.column };
    case "ArrowDown":
      return { row: clamp(at.row + 1, rows), column: at.column };
    case "ArrowLeft":
      return { row: at.row, column: clamp(at.column - 1, columns) };
    case "ArrowRight":
      return { row: at.row, column: clamp(at.column + 1, columns) };
    case "Home":
      return { row: at.row, column: 0 };
    case "End":
      return { row: at.row, column: columns - 1 };
    default:
      return null;
  }
}

/** The values of one sample number in the grid, as the rows that store them again. */
export function sampleRows(
  grid: Grid,
  sampleNumber: string,
): { sampleNumber: string; testId: string; value: string }[] {
  return grid.tests.flatMap((test) => {
    const entry = grid.cells.get(cellKey(sampleNumber, test.id));
    return entry ? [{ sampleNumber: entry.sampleNumber, testId: test.id, value: entry.value }] : [];
  });
}

/** How many test columns the paste example shows at most. */
const EXAMPLE_TESTS = 3;
/** Invented values for the example; they are no correct value of any simulation (Q-PRIV-4). */
const EXAMPLE_VALUES = ["4.8", "1.25", "7"] as const;

/**
 * Returns the example layout of the paste dialog (#462): the first catalogue tests by name as
 * the header, and two invented sample numbers (Q-PRIV-4). The first sample has a value under
 * each test; the second only under the first, so the example shows an empty cell too. `null`
 * when the catalogue has no test.
 */
export function pasteExample(
  tests: readonly { name: string }[],
): { tests: string[]; rows: { sampleNumber: string; values: string[] }[] } | null {
  const names = tests.slice(0, EXAMPLE_TESTS).map((test) => test.name);
  if (names.length === 0) return null;
  return {
    tests: names,
    rows: [
      { sampleNumber: "S-001", values: names.map((_name, i) => EXAMPLE_VALUES[i] ?? "") },
      { sampleNumber: "S-002", values: names.map((_name, i) => (i === 0 ? "5.1" : "")) },
    ],
  };
}
