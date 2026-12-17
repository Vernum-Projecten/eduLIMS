// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The check of a parsed Gen5 plate and of the team's link from each well to a sample, before any
// value is used (S4, S10, R-06; #155). The export holds no sample number, so the team says which
// well holds which sample, by the sample's lab number. A pure function: the caller loads the
// lab's samples in its own transaction and passes them in. The team also marks the blanks and the
// standards the concentration is calculated from (#278).
import "@tanstack/react-start/server-only";
import {
  DECIMAL_FRACTION_DIGITS,
  DECIMAL_INTEGER_DIGITS,
  parseDecimal,
} from "../../lib/decimal.ts";
import { isLabNumber } from "../../lib/lab-number.ts";
import type { SampleId } from "../../lib/lab-records.ts";
import { type PlateColumn, type PlateRow, plateWells, type WellId } from "../../lib/plate.ts";
import type { LabId } from "../../lib/simulations.ts";
import { boundText } from "./errors.ts";
import type { Gen5Plate } from "./gen5-layout.ts";

/** A sample of the uploader's own lab, as the caller loaded it from the database. */
export interface LabSample {
  readonly id: SampleId;
  readonly labId: LabId;
  /** Ten digits with a Damm check digit, unique across every simulation (S12, R-11). */
  readonly labNumber: string;
  /** The sample number from the paper form; only unique per tube within a lab, so never a key. */
  readonly sampleNumber: string;
}

/**
 * One well the team marked, with the position as it was sent (#278): a blank, a standard with the
 * concentration as typed, or a sample by its lab number.
 */
export type WellLinkInput =
  | { readonly well: string; readonly role: "blank" }
  | { readonly well: string; readonly role: "standard"; readonly concentration: string }
  | { readonly well: string; readonly role: "sample"; readonly labNumber: string };

/**
 * Why a plate or a link is refused. Each names the well it is about, so a message can name it
 * (WCAG 2.1 SC 3.3.1). A position that is no well of the plate is kept as sent, cut to 128
 * characters, with the index of its link. `links_too_many` names no well: it is the only refusal
 * of a list over {@link MAX_LINKS}.
 */
export type PlateLinkRefusal =
  | { readonly code: "well_outside_plate"; readonly position: string; readonly index: number }
  | { readonly code: "links_too_many"; readonly count: number; readonly limit: number }
  | { readonly code: "value_out_of_bounds"; readonly well: WellId }
  | { readonly code: "value_too_precise"; readonly well: WellId }
  | { readonly code: "link_duplicate"; readonly well: WellId }
  | { readonly code: "lab_number_missing"; readonly well: WellId }
  | { readonly code: "lab_number_invalid"; readonly well: WellId }
  | { readonly code: "sample_unknown"; readonly well: WellId }
  | { readonly code: "concentration_invalid"; readonly well: WellId }
  | { readonly code: "well_overflow"; readonly well: WellId };

/** The code of a {@link PlateLinkRefusal}. */
export type PlateLinkRefusalCode = PlateLinkRefusal["code"];

/** The sample a well is linked to: what the team may see of its own sample. */
export interface LinkedSample {
  readonly id: SampleId;
  readonly labNumber: string;
  readonly sampleNumber: string;
}

/** What a checked well was marked as: a blank, a standard and its concentration, or a sample. */
export type WellMark =
  | { readonly role: "blank" }
  | { readonly role: "standard"; readonly concentration: string }
  | { readonly role: "sample"; readonly sample: LinkedSample };

/** One well of a checked plate: its absorbance as an exact decimal, and its mark if any. */
export interface CheckedWell {
  readonly well: WellId;
  readonly row: PlateRow;
  readonly column: PlateColumn;
  /**
   * A canonical decimal of at most 9 digits before the point and 6 after (`parseDecimal`), or
   * `null` for an overflow, which holds no value and so is never linked (W8).
   */
  readonly absorbance: string | null;
  readonly mark: WellMark | null;
}

/** The result of {@link checkPlateLinks}: the 96 checked wells, or every refusal at once. */
export type PlateLinkResult =
  | { readonly ok: true; readonly wells: readonly CheckedWell[] }
  | {
      readonly ok: false;
      readonly refusals: readonly [PlateLinkRefusal, ...PlateLinkRefusal[]];
    };

/** Thrown when the caller passes a sample of another lab: a defect in its query, never input. */
export class ForeignSampleError extends Error {
  override readonly name = "ForeignSampleError";
}

/** Thrown when the caller passes two samples with one lab number: a defect, as the key is unique. */
export class DuplicateLabNumberError extends Error {
  override readonly name = "DuplicateLabNumberError";
}

/** The most links one plate takes: one per well (security review of #372). */
export const MAX_LINKS = 96;

/** The plain decimal text the parser writes for a value: an optional minus, digits, a fraction. */
const PLAIN_DECIMAL = /^-?([0-9]+)(?:\.([0-9]+))?$/;

const WELLS = plateWells();
const WELL_IDS: ReadonlySet<string> = new Set(WELLS.map(({ well }) => well));

function isWellId(value: string): value is WellId {
  return WELL_IDS.has(value);
}

/** Returns the absorbance of each well as an exact decimal, and the wells whose value is not one. */
function checkValues(plate: Pick<Gen5Plate, "wells">): {
  readonly values: ReadonlyMap<WellId, string | null>;
  readonly refusals: readonly PlateLinkRefusal[];
} {
  const values = new Map<WellId, string | null>();
  const refusals: PlateLinkRefusal[] = [];
  for (const { well, absorbance } of plate.wells) {
    if (absorbance === null) {
      values.set(well, null);
      continue;
    }
    // NOTE: the bounds of `checkTolerance` (S15; maintainer on #372); refused, never rounded.
    const parts = PLAIN_DECIMAL.exec(absorbance.text);
    const whole = (parts?.[1] ?? "").replace(/^0+(?=\d)/, "");
    const fraction = parts?.[2] ?? "";
    const decimal = parseDecimal(absorbance.text);
    if (parts === null || whole.length > DECIMAL_INTEGER_DIGITS) {
      refusals.push({ code: "value_out_of_bounds", well });
    } else if (fraction.length > DECIMAL_FRACTION_DIGITS) {
      refusals.push({ code: "value_too_precise", well });
    } else if (decimal === null) {
      refusals.push({ code: "value_out_of_bounds", well });
    } else values.set(well, decimal);
  }
  return { values, refusals };
}

/** Returns the mark of a sample well by its lab number, or why it is refused. */
function sampleMark(
  well: WellId,
  labNumber: string,
  byLabNumber: ReadonlyMap<string, LabSample>,
): WellMark | PlateLinkRefusal {
  if (labNumber.trim() === "") return { code: "lab_number_missing", well };
  if (!isLabNumber(labNumber)) return { code: "lab_number_invalid", well };
  const sample = byLabNumber.get(labNumber);
  if (sample === undefined) return { code: "sample_unknown", well };
  return {
    role: "sample",
    sample: { id: sample.id, labNumber: sample.labNumber, sampleNumber: sample.sampleNumber },
  };
}

/** Returns the mark of one well, or why it is refused. */
function markOf(
  well: WellId,
  link: WellLinkInput,
  byLabNumber: ReadonlyMap<string, LabSample>,
): WellMark | PlateLinkRefusal {
  switch (link.role) {
    case "blank":
      return { role: "blank" };
    case "standard": {
      const concentration = parseDecimal(link.concentration);
      // NOTE: #278; a concentration is a decimal of zero or more within the database's bounds.
      if (concentration === null || concentration.startsWith("-")) {
        return { code: "concentration_invalid", well };
      }
      return { role: "standard", concentration };
    }
    case "sample":
      return sampleMark(well, link.labNumber, byLabNumber);
    default: {
      const unknown: never = link;
      throw new RangeError(`unknown well role: ${String(unknown)}`);
    }
  }
}

/** Returns the mark of each marked well, and the refusals of the marks in the order sent. */
function checkLinks(
  links: readonly WellLinkInput[],
  byLabNumber: ReadonlyMap<string, LabSample>,
): {
  readonly linked: ReadonlyMap<WellId, WellMark>;
  readonly refusals: readonly PlateLinkRefusal[];
} {
  const linked = new Map<WellId, WellMark>();
  const counts = new Map<WellId, number>();
  for (const { well } of links) {
    if (isWellId(well)) counts.set(well, (counts.get(well) ?? 0) + 1);
  }
  const refusals: PlateLinkRefusal[] = [];
  const reported = new Set<WellId>();
  links.forEach((link, index) => {
    const { well } = link;
    if (!isWellId(well)) {
      refusals.push({ code: "well_outside_plate", position: boundText(well), index });
      return;
    }
    if ((counts.get(well) ?? 0) > 1) {
      if (!reported.has(well)) refusals.push({ code: "link_duplicate", well });
      reported.add(well);
      return;
    }
    const mark = markOf(well, link, byLabNumber);
    if ("code" in mark) refusals.push(mark);
    else linked.set(well, mark);
  });
  return { linked, refusals };
}

/**
 * Checks a parsed Gen5 plate and the team's marks of its wells for one lab (S4, R-06, #278).
 *
 * The plate holds one value for each of the 96 wells (its type, `PlateWells`, guarantees it), and
 * each must be an exact decimal of at most 9 digits before the point and 6 after. A mark names a
 * well from A1 to H12, at most once, as a blank, a standard with a concentration of zero or more
 * (`concentration_invalid` otherwise), or a sample by its lab number; a lab number matches only a
 * sample of `labId` (S10), so a sample number shared with another lab never matches. Several
 * wells may hold one sample or one standard (replicates), and an unmarked well stays unused.
 * Every refusal is returned together: the plate's in reading order, then the marks' in the order
 * sent.
 *
 * A list of more than {@link MAX_LINKS} marks is refused with `links_too_many` alone, before
 * anything else is read. A value over the size bounds is `value_out_of_bounds`; one within them
 * with more than 6 decimals is `value_too_precise`. A well Gen5 marked as an overflow has no value
 * and may not be marked (`well_overflow`, W8).
 *
 * @throws ForeignSampleError when `samples` holds a sample of another lab.
 * @throws DuplicateLabNumberError when two of `samples` share a lab number.
 */
export function checkPlateLinks(input: {
  readonly labId: LabId;
  readonly plate: Pick<Gen5Plate, "wells">;
  readonly links: readonly WellLinkInput[];
  readonly samples: readonly LabSample[];
}): PlateLinkResult {
  if (input.links.length > MAX_LINKS) {
    return {
      ok: false,
      refusals: [{ code: "links_too_many", count: input.links.length, limit: MAX_LINKS }],
    };
  }
  const byLabNumber = new Map<string, LabSample>();
  for (const sample of input.samples) {
    if (sample.labId !== input.labId) {
      throw new ForeignSampleError("a sample of another lab was passed to the plate check");
    }
    if (byLabNumber.has(sample.labNumber)) {
      throw new DuplicateLabNumberError("two samples with one lab number were passed");
    }
    byLabNumber.set(sample.labNumber, sample);
  }
  const plate = checkValues(input.plate);
  const links = checkLinks(input.links, byLabNumber);
  // NOTE: W8; an overflow holds no number, so it never becomes a measurement.
  const overflowLinks: PlateLinkRefusal[] = [...links.linked.keys()]
    .filter((well) => plate.values.get(well) === null)
    .map((well) => ({ code: "well_overflow", well }));
  const [first, ...rest] = [...plate.refusals, ...links.refusals, ...overflowLinks];
  if (first !== undefined) return { ok: false, refusals: [first, ...rest] };
  return {
    ok: true,
    wells: input.plate.wells.map(({ well, row, column }) => {
      const absorbance = plate.values.get(well);
      if (absorbance === undefined) throw new RangeError(`no checked value for ${well}`);
      return { well, row, column, absorbance, mark: links.linked.get(well) ?? null };
    }),
  };
}
