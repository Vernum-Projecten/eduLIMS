// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The concentration of each sample on an Epoch 2 plate from the standards and blanks the team
// marked (S4, #278). The model is the owner's (2026-11-19, on #278): the mean of the blanks is
// subtracted from every well, a straight line is fitted through the standards by least squares,
// absorbance against concentration, and the mean of a sample's wells is read from that line. It
// uses only the plate and what the team entered, never a correct value (Q-SIM-1). The server and
// the screen run the same function, so the screen shows what the server stores. No `@/` imports.
import { compareDecimals, DECIMAL_FRACTION_DIGITS, parseDecimal } from "./decimal.ts";

/** A standard well: its absorbance as read and the concentration the team entered. */
export interface StandardPoint<W extends string = string> {
  readonly well: W;
  /** A canonical decimal (`parseDecimal`), zero or more. */
  readonly concentration: string;
  /** The absorbance as read, a canonical decimal. */
  readonly absorbance: string;
}

/** The wells of one sample, by a key the caller chooses (the lab number). */
export interface SampleWells<K extends string = string> {
  readonly key: K;
  /** The absorbances of its replicate wells as read, canonical decimals; at least one. */
  readonly absorbances: readonly string[];
}

/** What the calculation takes: the blanks' absorbances, the standards, the samples. */
export interface CalibrationInput<W extends string = string, K extends string = string> {
  readonly blanks: readonly string[];
  readonly standards: readonly StandardPoint<W>[];
  readonly samples: readonly SampleWells<K>[];
}

/**
 * Why no line can be drawn: no blank to subtract, fewer than two different standard
 * concentrations, or standards that all read the same absorbance, so the line has no slope.
 */
export type CalibrationError = "no_blank" | "too_few_standards" | "flat_line";

/** Where a sample falls against the range of the standards (#278: outside gets no number). */
export type SamplePosition = "inside" | "below" | "above";

/** One sample read from the line. */
export interface SampleConcentration<K extends string = string> {
  readonly key: K;
  /** The mean of its wells after the blank is subtracted. */
  readonly absorbance: number;
  /** The concentration rounded to {@link Calibration.decimals}, or `null` outside the range. */
  readonly concentration: string | null;
  readonly position: SamplePosition;
}

/** The line and the concentration of every sample. */
export interface Calibration<W extends string = string, K extends string = string> {
  /** The mean absorbance of the blanks, subtracted from every well. */
  readonly blank: number;
  /** Absorbance = slope × concentration + intercept, on blank-corrected absorbances. */
  readonly slope: number;
  readonly intercept: number;
  /** The coefficient of determination of the fit, 0 to 1. */
  readonly rSquared: number;
  /** The decimals of a concentration: the most the team gave a standard, plus one (max 6). */
  readonly decimals: number;
  /** The lowest and the highest standard concentration. */
  readonly range: { readonly low: string; readonly high: string };
  /** Every standard well with its blank-corrected absorbance, for the chart. */
  readonly points: readonly {
    readonly well: W;
    readonly concentration: string;
    readonly absorbance: number;
  }[];
  readonly samples: readonly SampleConcentration<K>[];
}

/** The outcome of {@link calibrate}. */
export type CalibrationResult<W extends string = string, K extends string = string> =
  | { readonly ok: true; readonly calibration: Calibration<W, K> }
  | { readonly ok: false; readonly error: CalibrationError };

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function fractionDigits(decimal: string): number {
  return decimal.split(".")[1]?.length ?? 0;
}

/** Returns the decimal digits and the power of ten of a finite number, from its 15-digit form. */
function digitsOf(value: number): { readonly digits: bigint; readonly exponent: number } {
  const [mantissa = "0", power = "0"] = value.toExponential(14).split("e");
  const negative = mantissa.startsWith("-");
  const [whole = "0", fraction = ""] = (negative ? mantissa.slice(1) : mantissa).split(".");
  const digits = BigInt(`${whole}${fraction}`);
  return { digits: negative ? -digits : digits, exponent: Number(power) - fraction.length };
}

/**
 * Returns `value` rounded half away from zero to `decimals` as a plain decimal string. It rounds
 * the 15 significant digits of the number, so a binary near miss (`2.675` stored as
 * `2.67499…`) rounds as the decimal it stands for.
 *
 * @throws RangeError when `value` is not finite.
 */
export function roundDecimal(value: number, decimals: number): string {
  if (!Number.isFinite(value)) throw new RangeError("not a finite number");
  const { digits, exponent } = digitsOf(value);
  const shift = exponent + decimals;
  let units: bigint;
  if (shift >= 0) units = digits * 10n ** BigInt(shift);
  else {
    const divisor = 10n ** BigInt(-shift);
    const magnitude = digits < 0n ? -digits : digits;
    const rounded = (magnitude * 2n + divisor) / (divisor * 2n);
    units = digits < 0n ? -rounded : rounded;
  }
  const negative = units < 0n;
  const text = (negative ? -units : units).toString().padStart(decimals + 1, "0");
  const whole = text.slice(0, text.length - decimals);
  const fraction = text.slice(text.length - decimals);
  const plain = decimals === 0 ? whole : `${whole}.${fraction}`;
  return negative && /[1-9]/.test(plain) ? `-${plain}` : plain;
}

/** Returns where a rounded concentration falls against the standards' range. */
function positionOf(concentration: string, low: string, high: string): SamplePosition {
  const parsed = parseDecimal(concentration);
  // NOTE: #278; a value too large for a decimal is far outside any standard, on its sign's side.
  if (parsed === null) return concentration.startsWith("-") ? "below" : "above";
  if (compareDecimals(parsed, low) < 0) return "below";
  if (compareDecimals(parsed, high) > 0) return "above";
  return "inside";
}

/**
 * Calculates the line through the standards and the concentration of every sample (S4, #278).
 *
 * Every standard well is one point, so replicates weigh as wells. A concentration is rounded half
 * away from zero to the most decimals the team gave a standard, plus one, and is compared with the
 * range as a decimal; a sample exactly on the lowest or the highest standard is inside. A sample
 * outside the range gets no number: the team dilutes it and measures again.
 */
export function calibrate<W extends string, K extends string>(
  input: CalibrationInput<W, K>,
): CalibrationResult<W, K> {
  if (input.blanks.length === 0) return { ok: false, error: "no_blank" };
  const concentrations = input.standards.map((point) => point.concentration);
  const [first, ...others] = concentrations;
  if (first === undefined || others.every((other) => compareDecimals(other, first) === 0)) {
    return { ok: false, error: "too_few_standards" };
  }
  const [firstRead, ...otherReads] = input.standards.map((point) => point.absorbance);
  if (firstRead === undefined || otherReads.every((r) => compareDecimals(r, firstRead) === 0)) {
    return { ok: false, error: "flat_line" };
  }
  const blank = mean(input.blanks.map(Number));
  const points = input.standards.map((point) => ({
    well: point.well,
    concentration: point.concentration,
    absorbance: Number(point.absorbance) - blank,
  }));
  const xs = points.map((point) => Number(point.concentration));
  const ys = points.map((point) => point.absorbance);
  const meanX = mean(xs);
  const meanY = mean(ys);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  xs.forEach((x, index) => {
    const dy = (ys[index] ?? meanY) - meanY;
    sxx += (x - meanX) ** 2;
    sxy += (x - meanX) * dy;
    syy += dy ** 2;
  });
  const slope = sxy / sxx;
  if (slope === 0 || !Number.isFinite(slope)) return { ok: false, error: "flat_line" };
  const intercept = meanY - slope * meanX;
  const rSquared = syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  const decimals = Math.min(
    DECIMAL_FRACTION_DIGITS,
    Math.max(...concentrations.map(fractionDigits)) + 1,
  );
  const sorted = [...concentrations].sort(compareDecimals);
  const low = sorted[0] ?? first;
  const high = sorted.at(-1) ?? first;
  const samples = input.samples.map(({ key, absorbances }) => {
    const absorbance = mean(absorbances.map(Number)) - blank;
    const rounded = roundDecimal((absorbance - intercept) / slope, decimals);
    const position = positionOf(rounded, low, high);
    return {
      key,
      absorbance,
      concentration: position === "inside" ? (parseDecimal(rounded) ?? rounded) : null,
      position,
    };
  });
  return {
    ok: true,
    calibration: {
      blank,
      slope,
      intercept,
      rSquared,
      decimals,
      range: { low, high },
      points,
      samples,
    },
  };
}
