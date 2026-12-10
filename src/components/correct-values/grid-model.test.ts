// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The grid model of the correct values (D10, #462): every active test is a column from the
// start, a sample number added on screen is a row until it has a value, and the paste example
// uses the catalogue's names with invented sample numbers (Q-PRIV-4).
import { describe, expect, it } from "vitest";
import { asCorrectValue } from "@/lib/correct-values";
import type { CorrectValuesPage } from "@/server/correct-values/queries";
import { cellKey, gridOf, nextCell, pasteExample, sampleRows } from "./grid-model";

const SIM = "01960000-0000-7000-8000-000000000001";
const UREA = "01960000-0000-7000-8000-00000000000a";
const GLUCOSE = "01960000-0000-7000-8000-00000000000b";
const RETIRED = "01960000-0000-7000-8000-00000000000c";

function page(overrides: Partial<CorrectValuesPage> = {}): CorrectValuesPage {
  return {
    simulationId: SIM,
    state: "prepared",
    values: [],
    tests: [],
    options: [
      { id: UREA, name: "Urea (invented)", unit: "mmol/L" },
      { id: GLUCOSE, name: "Glucose (invented)", unit: "mmol/L" },
    ],
    ...overrides,
  };
}

function entry(id: string, sampleNumber: string, testId: string, value: string) {
  return {
    id,
    sampleNumber,
    testId,
    value: asCorrectValue(value),
    updatedAt: "2026-12-01T10:00:00.000Z",
  };
}

describe("the columns of the grid (#462)", () => {
  it("shows every active catalogue test before any value is stored, by name, without limits", () => {
    const grid = gridOf(page(), []);
    expect(grid.tests.map((test) => [test.name, test.limits, test.simulationId])).toEqual([
      ["Glucose (invented)", null, SIM],
      ["Urea (invented)", null, SIM],
    ]);
    expect(grid.samples).toEqual([]);
  });

  it("keeps a used test's limits, and a retired test the simulation still uses", () => {
    const limits = { kind: "percent" as const, yellow: "5", red: "10" };
    const grid = gridOf(
      page({
        tests: [
          { id: UREA, name: "Urea (invented)", unit: "mmol/L", retired: false, values: 1, limits },
          {
            id: RETIRED,
            name: "Albumin (invented)",
            unit: null,
            retired: true,
            values: 1,
            limits: null,
          },
        ],
      }),
      [],
    );
    expect(grid.tests.map((test) => [test.id, test.limits])).toEqual([
      [RETIRED, null],
      [GLUCOSE, null],
      [UREA, limits],
    ]);
  });
});

describe("the rows of the grid (#462)", () => {
  it("puts the stored sample numbers first, then the added ones in the order added", () => {
    const grid = gridOf(
      page({ values: [entry("v1", "S-101", UREA, "1.5"), entry("v2", "S-101", GLUCOSE, "2")] }),
      ["S-300", "S-200"],
    );
    expect(grid.samples).toEqual(["S-101", "S-300", "S-200"]);
    expect(grid.cells.get(cellKey("s-101", UREA))?.value).toBe("1.5");
  });

  it("drops an added sample number once it has a stored value, regardless of case", () => {
    const grid = gridOf(page({ values: [entry("v1", "S-101", UREA, "1.5")] }), ["s-101", "S-102"]);
    expect(grid.samples).toEqual(["S-101", "S-102"]);
  });

  it("gives the stored values of one sample as the rows that store them again (Undo)", () => {
    const grid = gridOf(
      page({ values: [entry("v1", "S-101", UREA, "1.5"), entry("v2", "S-101", GLUCOSE, "2")] }),
      [],
    );
    expect(sampleRows(grid, "S-101")).toEqual([
      { sampleNumber: "S-101", testId: GLUCOSE, value: "2" },
      { sampleNumber: "S-101", testId: UREA, value: "1.5" },
    ]);
    expect(sampleRows(grid, "S-999")).toEqual([]);
  });
});

describe("the example of the paste dialog (#462, Q-PRIV-4)", () => {
  it("uses at most three catalogue test names and two invented sample numbers", () => {
    const example = pasteExample([{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }]);
    expect(example).toEqual({
      tests: ["A", "B", "C"],
      rows: [
        { sampleNumber: "S-001", values: ["4.8", "1.25", "7"] },
        { sampleNumber: "S-002", values: ["5.1", "", ""] },
      ],
    });
  });

  it("is null for an empty catalogue", () => {
    expect(pasteExample([])).toBeNull();
  });
});

describe("moving between cells (#401)", () => {
  it("moves with the arrow keys, Home and End, and stays inside the grid", () => {
    const at = { row: 0, column: 0 };
    expect(nextCell("ArrowRight", at, 2, 3)).toEqual({ row: 0, column: 1 });
    expect(nextCell("ArrowUp", at, 2, 3)).toEqual(at);
    expect(nextCell("ArrowDown", { row: 1, column: 2 }, 2, 3)).toEqual({ row: 1, column: 2 });
    expect(nextCell("End", at, 2, 3)).toEqual({ row: 0, column: 2 });
    expect(nextCell("Home", { row: 1, column: 2 }, 2, 3)).toEqual({ row: 1, column: 0 });
    expect(nextCell("ArrowLeft", at, 2, 3)).toEqual(at);
    expect(nextCell("Enter", at, 2, 3)).toBeNull();
  });
});
