// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The ids and the codes of a lab's Gen5 uploads (S4, #156), shared by the server and the screen.

declare const uploadIdBrand: unique symbol;

/** The id of a Gen5 upload. */
export type UploadId = string & { readonly [uploadIdBrand]: true };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Returns `value` as an {@link UploadId} when it is a UUID in its lower-case text form. */
export function parseUploadId(value: string): UploadId | null {
  return UUID.test(value) ? (value as UploadId) : null;
}

/** The most links and the most results one plate takes: one per well (security review of #372). */
export const UPLOAD_LINKS_MAX = 96;

/** The longest well position a link may send: `H12` (security review of #372). */
export const UPLOAD_WELL_MAX = 3;

/** The longest lab number a link may send: the analyser's patient ID field (S5, #372). */
export const UPLOAD_LAB_NUMBER_MAX = 16;

/** The longest concentration of a standard a team may send as text, before it is parsed. */
export const UPLOAD_CONCENTRATION_MAX = 32;

/** What the team marks a well as on the plate (S4, #278). */
export const WELL_ROLES = ["blank", "standard", "sample"] as const;
export type WellRole = (typeof WELL_ROLES)[number];

/**
 * Why the calculation of a marked plate is refused (S4, #278): a test that is no Epoch 2 upload
 * test, a sample whose request lacks the test, no sample, no blank, fewer than two different
 * standard concentrations, or standards that all read the same.
 */
export type UploadCalibrationRefusal =
  | { readonly code: "test_not_upload" }
  | { readonly code: "test_not_requested"; readonly labNumber: string }
  | { readonly code: "no_samples" }
  | { readonly code: "no_blank" }
  | { readonly code: "too_few_standards" }
  | { readonly code: "flat_line" };

/** The code of an {@link UploadCalibrationRefusal}. */
export type UploadCalibrationRefusalCode = UploadCalibrationRefusal["code"];
