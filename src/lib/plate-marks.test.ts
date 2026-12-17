// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The marks of a plate on the screen (S4, #278). Every value is invented (Q-PRIV-4).
import { describe, expect, it } from "vitest";
import type { WellId } from "./plate.ts";
import {
  calibrationInput,
  columnWells,
  heatLevel,
  markGroups,
  markSamples,
  markStandards,
  markWells,
  type PlateMark,
  type PlateMarks,
  parseSeries,
  rowWells,
  sampleSeries,
  sentMarks,
  seriesDirectionOf,
  standardSeries,
  unmarkedWells,
  wellRectangle,
} from "./plate-marks.ts";

const LAB_A = "1234567890";
const LAB_B = "2345678901";

function marked(entries: [WellId, Parameters<typeof markWells>[2]][]): PlateMarks {
  return entries.reduce<PlateMarks>(
    (marks, [well, mark]) => markWells(marks, [well], mark),
    new Map(),
  );
}

describe("the wells a selection covers", () => {
  it("takes the rectangle between two corners, whichever corner comes first", () => {
    expect(wellRectangle("G7", "H8")).toEqual(["G7", "G8", "H7", "H8"]);
    expect(wellRectangle("E6", "C4")).toEqual([
      "C4",
      "C5",
      "C6",
      "D4",
      "D5",
      "D6",
      "E4",
      "E5",
      "E6",
    ]);
    expect(wellRectangle("A1", "A1")).toEqual(["A1"]);
  });

  it("takes a whole row and a whole column", () => {
    expect(rowWells("G")).toHaveLength(12);
    expect(rowWells("G")[11]).toBe("G12");
    expect(columnWells(4)).toEqual(["A4", "B4", "C4", "D4", "E4", "F4", "G4", "H4"]);
  });
});

describe("heatLevel", () => {
  it("spreads the plate's range over six shades", () => {
    expect(heatLevel(0, 0, 3)).toBe(1);
    expect(heatLevel(1.49, 0, 3)).toBe(3);
    expect(heatLevel(2.9, 0, 3)).toBe(6);
    expect(heatLevel(3, 0, 3)).toBe(6);
  });

  it("draws a plate of one value in the lightest shade", () => {
    expect(heatLevel(0.045, 0.045, 0.045)).toBe(1);
  });
});

describe("markGroups", () => {
  it("lists the blanks, the standards from low to high, then the samples by first well", () => {
    const marks = marked([
      ["H1", { role: "standard", concentration: "10" }],
      ["G1", { role: "standard", concentration: "2.0" }],
      ["H2", { role: "standard", concentration: "2" }],
      ["C4", { role: "sample", labNumber: LAB_B }],
      ["B4", { role: "sample", labNumber: LAB_A }],
      ["D4", { role: "sample", labNumber: LAB_B }],
      ["A2", { role: "blank" }],
      ["A1", { role: "blank" }],
    ]);
    expect(markGroups(marks)).toEqual([
      { role: "blank", wells: ["A1", "A2"] },
      { role: "standard", concentration: "2.0", wells: ["G1", "H2"] },
      { role: "standard", concentration: "10", wells: ["H1"] },
      { role: "sample", labNumber: LAB_A, index: 1, wells: ["B4"] },
      { role: "sample", labNumber: LAB_B, index: 2, wells: ["C4", "D4"] },
    ]);
  });

  it("unmarks wells", () => {
    const marks = markWells(marked([["A1", { role: "blank" }]]), ["A1"], null);
    expect(markGroups(marks)).toEqual([]);
  });
});

describe("calibrationInput and sentMarks", () => {
  const marks = marked([
    ["A1", { role: "blank" }],
    ["G1", { role: "standard", concentration: "0" }],
    ["G2", { role: "standard", concentration: "2" }],
    ["G6", { role: "standard", concentration: "4" }],
    ["B1", { role: "sample", labNumber: LAB_A }],
  ]);
  const absorbances = new Map<WellId, string | null>([
    ["A1", "0.05"],
    ["G1", "0.05"],
    ["G2", "0.25"],
    ["G6", null],
    ["B1", "0.15"],
  ]);

  it("takes the values of the marked wells and leaves an overflow out", () => {
    expect(calibrationInput(absorbances, marks)).toEqual({
      blanks: ["0.05"],
      standards: [
        { well: "G1", concentration: "0", absorbance: "0.05" },
        { well: "G2", concentration: "2", absorbance: "0.25" },
      ],
      samples: [{ key: LAB_A, absorbances: ["0.15"] }],
    });
  });

  it("sends the marks in reading order", () => {
    expect(sentMarks(marks)).toEqual([
      { well: "A1", role: "blank" },
      { well: "B1", role: "sample", labNumber: LAB_A },
      { well: "G1", role: "standard", concentration: "0" },
      { well: "G2", role: "standard", concentration: "2" },
      { well: "G6", role: "standard", concentration: "4" },
    ]);
  });
});

describe("a standard series (#278)", () => {
  const duplicate: WellId[] = ["G4", "G5", "G6", "H4", "H5", "H6"];

  it("reads a list split by semicolons or spaces, with a comma or a point", () => {
    expect(parseSeries("10; 7,5 5\n2.5")).toEqual(["10", "7.5", "5", "2.5"]);
    expect(parseSeries("")).toBeNull();
    expect(parseSeries("1; x")).toBeNull();
    expect(parseSeries("-1")).toBeNull();
  });

  it("gives each column its value, the rows as replicates", () => {
    const result = standardSeries(duplicate, "10; 5; 2,5", "columns");
    expect(result).toEqual({
      ok: true,
      standards: new Map([
        ["G4", "10"],
        ["H4", "10"],
        ["G5", "5"],
        ["H5", "5"],
        ["G6", "2.5"],
        ["H6", "2.5"],
      ]),
    });
  });

  it("gives each row its value when the series runs down", () => {
    const result = standardSeries(duplicate, "1; 2", "rows");
    expect(result.ok && result.standards.get("G6")).toBe("1");
    expect(result.ok && result.standards.get("H4")).toBe("2");
  });

  it("marks every well with one value", () => {
    const result = standardSeries(duplicate, "4", "columns");
    expect(result.ok && [...result.standards.values()]).toEqual(Array(6).fill("4"));
  });

  it("refuses a list that does not match the columns, naming their number", () => {
    expect(standardSeries(duplicate, "1; 2", "columns")).toEqual({
      ok: false,
      error: "count",
      groups: 3,
    });
    expect(standardSeries(duplicate, "a", "columns")).toEqual({ ok: false, error: "invalid" });
  });

  it("runs along the longer side of the selection", () => {
    expect(seriesDirectionOf(duplicate)).toBe("columns");
    expect(seriesDirectionOf(["A1", "B1", "C1", "A2", "B2", "C2"])).toBe("rows");
  });

  it("marks the standards and keeps the other marks", () => {
    const marks = markStandards(
      new Map([["A1", { role: "blank" } as const]]),
      new Map([["G1", "2"]]),
    );
    expect([...marks]).toEqual([
      ["A1", { role: "blank" }],
      ["G1", { role: "standard", concentration: "2" }],
    ]);
  });
});

describe("samples over a block of wells (#278)", () => {
  const block: WellId[] = ["C4", "C5", "D4", "D5"];
  const labNumbers = ["111", "222", "333", "444", "555"];

  it("gives every well its own sample, row by row", () => {
    const result = sampleSeries(block, labNumbers, "wells-rows");
    expect(result.ok && [...result.samples]).toEqual([
      ["C4", "111"],
      ["C5", "222"],
      ["D4", "333"],
      ["D5", "444"],
    ]);
  });

  it("gives every well its own sample, column by column", () => {
    const result = sampleSeries(block, labNumbers, "wells-columns");
    expect(result.ok && result.samples.get("D4")).toBe("222");
    expect(result.ok && result.samples.get("C5")).toBe("333");
  });

  it("gives each column one sample with the rows as replicates, or each row", () => {
    const columns = sampleSeries(block, labNumbers, "columns");
    expect(columns.ok && [columns.samples.get("C4"), columns.samples.get("D4")]).toEqual([
      "111",
      "111",
    ]);
    const rows = sampleSeries(block, labNumbers, "rows");
    expect(rows.ok && [rows.samples.get("D4"), rows.samples.get("D5")]).toEqual(["222", "222"]);
  });

  it("puts one sample in every well", () => {
    const result = sampleSeries(block, labNumbers, "all");
    expect(result.ok && new Set(result.samples.values())).toEqual(new Set(["111"]));
  });

  it("refuses a layout that needs more samples than are left", () => {
    expect(sampleSeries(block, ["111", "222"], "wells-rows")).toEqual({
      ok: false,
      needed: 4,
      available: 2,
    });
  });

  it("marks the samples and keeps the other marks", () => {
    const marks = markSamples(
      new Map([["A1", { role: "blank" } as const]]),
      new Map([["C4", "1"]]),
    );
    expect(marks.get("C4")).toEqual({ role: "sample", labNumber: "1" });
    expect(marks.get("A1")).toEqual({ role: "blank" });
  });
});

describe("unmarkedWells (#278)", () => {
  it("returns every well without a mark, leaving out an overflow", () => {
    const absorbances = new Map<WellId, string | null>(
      ["A1", "A2", "A3", "B1"].map((well) => [well as WellId, "0.05"]),
    );
    absorbances.set("A3", null);
    const marks = new Map<WellId, PlateMark>([["A2", { role: "blank" }]]);
    expect(unmarkedWells(marks, absorbances)).toEqual(["A1", "B1"]);
  });
});
