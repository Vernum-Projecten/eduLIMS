// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The concentration from a plate's standards and blanks (S4, #278), at its edges. Every value is
// invented (Q-PRIV-4).
import { describe, expect, it } from "vitest";
import { type CalibrationInput, calibrate, roundDecimal } from "./calibration.ts";

/** Standards on the exact line absorbance = 0.5 × concentration, over a blank of 0.05. */
function exactPlate(samples: CalibrationInput["samples"]): CalibrationInput {
  return {
    blanks: ["0.04", "0.06"],
    standards: [
      { well: "G7", concentration: "0", absorbance: "0.05" },
      { well: "G8", concentration: "2", absorbance: "1.05" },
      { well: "G9", concentration: "4", absorbance: "2.05" },
    ],
    samples,
  };
}

function calibrated(input: CalibrationInput) {
  const result = calibrate(input);
  if (!result.ok) throw new Error(result.error);
  return result.calibration;
}

describe("calibrate (S4, #278)", () => {
  it("subtracts the blank and fits the line through the standards", () => {
    const line = calibrated(exactPlate([]));
    expect(line.blank).toBeCloseTo(0.05, 12);
    expect(line.slope).toBeCloseTo(0.5, 12);
    expect(line.intercept).toBeCloseTo(0, 12);
    expect(line.rSquared).toBeCloseTo(1, 12);
    expect(line.range).toEqual({ low: "0", high: "4" });
    expect(line.points.map((point) => point.absorbance)).toEqual([
      expect.closeTo(0, 12),
      expect.closeTo(1, 12),
      expect.closeTo(2, 12),
    ]);
  });

  it("reads a sample from the line as the mean of its wells", () => {
    const line = calibrated(exactPlate([{ key: "s1", absorbances: ["1.25", "1.35", "1.30"] }]));
    expect(line.samples).toEqual([
      { key: "s1", absorbance: expect.closeTo(1.25, 12), concentration: "2.5", position: "inside" },
    ]);
  });

  it("gives a concentration one decimal more than the most precise standard", () => {
    const input = exactPlate([{ key: "s1", absorbances: ["1.2"] }]);
    const line = calibrated({
      ...input,
      standards: input.standards.map((point, index) =>
        index === 1 ? { ...point, concentration: "2.00" } : point,
      ),
    });
    expect(line.decimals).toBe(3);
    expect(line.samples[0]?.concentration).toBe("2.300");
  });

  it("keeps a sample exactly on the lowest and the highest standard inside", () => {
    const line = calibrated(
      exactPlate([
        { key: "low", absorbances: ["0.05"] },
        { key: "high", absorbances: ["2.05"] },
      ]),
    );
    expect(line.samples.map((sample) => [sample.concentration, sample.position])).toEqual([
      ["0.0", "inside"],
      ["4.0", "inside"],
    ]);
  });

  it("gives a sample just above the highest standard no number", () => {
    const line = calibrated(exactPlate([{ key: "s1", absorbances: ["2.1"] }]));
    expect(line.samples[0]).toMatchObject({ concentration: null, position: "above" });
  });

  it("gives a sample just below the lowest standard no number", () => {
    const line = calibrated(exactPlate([{ key: "s1", absorbances: ["0"] }]));
    expect(line.samples[0]).toMatchObject({ concentration: null, position: "below" });
  });

  it("keeps a sample that rounds onto the highest standard inside", () => {
    const line = calibrated(exactPlate([{ key: "s1", absorbances: ["2.07"] }]));
    expect(line.samples[0]).toMatchObject({ concentration: "4.0", position: "inside" });
  });

  it("weighs replicate standards as wells", () => {
    const line = calibrated({
      blanks: ["0"],
      standards: [
        { well: "G7", concentration: "0", absorbance: "0" },
        { well: "H7", concentration: "0", absorbance: "0.2" },
        { well: "G8", concentration: "2", absorbance: "1" },
        { well: "H8", concentration: "2", absorbance: "1.2" },
      ],
      samples: [],
    });
    expect(line.slope).toBeCloseTo(0.5, 12);
    expect(line.intercept).toBeCloseTo(0.1, 12);
    expect(line.rSquared).toBeLessThan(1);
  });

  it("refuses a plate without a blank", () => {
    expect(calibrate({ ...exactPlate([]), blanks: [] })).toEqual({
      ok: false,
      error: "no_blank",
    });
  });

  it("refuses a plate without standards or with one standard", () => {
    const input = exactPlate([]);
    expect(calibrate({ ...input, standards: [] })).toEqual({
      ok: false,
      error: "too_few_standards",
    });
    expect(calibrate({ ...input, standards: input.standards.slice(0, 1) })).toEqual({
      ok: false,
      error: "too_few_standards",
    });
  });

  it("refuses standards that all have one concentration, written differently", () => {
    expect(
      calibrate({
        blanks: ["0"],
        standards: [
          { well: "G7", concentration: "2", absorbance: "1" },
          { well: "G8", concentration: "2.0", absorbance: "1.1" },
        ],
        samples: [],
      }),
    ).toEqual({ ok: false, error: "too_few_standards" });
  });

  it("refuses standards that all read the same absorbance", () => {
    expect(
      calibrate({
        blanks: ["0"],
        standards: [
          { well: "G7", concentration: "1", absorbance: "0.3" },
          { well: "G8", concentration: "2", absorbance: "0.30" },
        ],
        samples: [],
      }),
    ).toEqual({ ok: false, error: "flat_line" });
  });

  it("refuses standards whose fit has no slope", () => {
    expect(
      calibrate({
        blanks: ["0"],
        standards: [
          { well: "G7", concentration: "1", absorbance: "1" },
          { well: "G8", concentration: "2", absorbance: "2" },
          { well: "G9", concentration: "3", absorbance: "1" },
        ],
        samples: [],
      }),
    ).toEqual({ ok: false, error: "flat_line" });
  });
});

describe("roundDecimal", () => {
  it("rounds half away from zero", () => {
    expect(roundDecimal(2.25, 1)).toBe("2.3");
    expect(roundDecimal(-2.25, 1)).toBe("-2.3");
    expect(roundDecimal(2.675, 2)).toBe("2.68");
    expect(roundDecimal(1.005, 2)).toBe("1.01");
  });

  it("writes small and large numbers without an exponent", () => {
    expect(roundDecimal(0.00000123, 6)).toBe("0.000001");
    expect(roundDecimal(1.5e10, 0)).toBe("15000000000");
    expect(roundDecimal(0, 2)).toBe("0.00");
  });

  it("drops the minus of a value that rounds to zero", () => {
    expect(roundDecimal(-0.0001, 2)).toBe("0.00");
  });

  it("refuses a number that is not finite", () => {
    expect(() => roundDecimal(Number.NaN, 2)).toThrow(RangeError);
  });
});
