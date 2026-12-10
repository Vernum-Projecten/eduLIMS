// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The words of a lab's Gen5 upload (S4, #157): each refusal of the server as a place, a problem
// and a fix (WCAG 2.1 SC 3.3.1 and 3.3.3), from the i18n layer (ADR 0011).
import { m } from "@/i18n/messages";
import type { PlateLinkRefusal } from "@/server/upload/plate-links";
import type { UploadFileError, UploadPlainError } from "@/server/upload/uploads";
import type { UploadResultRefusalCode } from "../uploads.ts";

/** One item of an error summary: where the error is, the value in error, and what to do. */
export interface UploadErrorItem {
  readonly where: string;
  readonly value: string | null;
  readonly message: string;
}

/** The largest file the upload takes, as the people who use it read it. */
export function uploadLimitText(): string {
  return m.upload_limit_size();
}

function inCell(cell: string): string {
  return m.upload_error_where_cell({ cell });
}

function inWell(well: string, cell: string): string {
  return m.upload_error_where_well({ well, cell });
}

/** Returns the summary item of one reason the parser or the reader register refused a file. */
export function fileErrorItem(error: UploadFileError): UploadErrorItem {
  const file = m.upload_error_where_file();
  const item = (where: string, message: string): UploadErrorItem => ({
    where,
    value: null,
    message,
  });
  switch (error.kind) {
    case "file_too_large":
      return item(file, m.upload_error_file_too_large({ limit: uploadLimitText() }));
    case "wrong_extension":
      return item(file, m.upload_error_wrong_extension());
    case "not_a_zip":
    case "too_many_entries":
    case "unpacked_too_large":
    case "part_too_large":
    case "entry_size_mismatch":
    case "archive_unsupported":
    case "archive_corrupt":
    case "not_a_workbook":
    case "xml_malformed":
    case "xml_dtd_refused":
    case "xml_too_large":
      return item(file, m.upload_error_unreadable());
    case "sheet_count":
      return item(file, m.upload_error_sheet_count({ count: String(error.count) }));
    case "label_missing":
      return item(inCell(error.cell), m.upload_error_label_missing({ expected: error.expected }));
    case "header_missing":
      return item(inCell(error.cell), m.upload_error_header_missing());
    case "header_invalid":
      return item(inCell(error.cell), m.upload_error_header_invalid());
    case "plate_type_unsupported":
      return item(inCell(error.cell), m.upload_error_plate_type());
    case "read_type_unsupported":
      return item(inCell(error.cell), m.upload_error_read_type());
    case "read_area_unsupported":
      return item(inCell(error.cell), m.upload_error_read_area());
    case "wavelength_count":
      return item(inCell(error.cell), m.upload_error_wavelength_count());
    case "grid_missing":
      return item(file, m.upload_error_grid_missing());
    case "grid_shape":
      return item(inCell(error.cell), m.upload_error_grid_shape());
    case "wavelength_mismatch":
      return item(inCell(error.cell), m.upload_error_wavelength_mismatch());
    case "well_empty":
      return item(inWell(error.well, error.cell), m.upload_error_well_empty());
    case "well_not_a_number":
      return item(inWell(error.well, error.cell), m.upload_error_well_not_a_number());
    case "unexpected_content":
      return item(inCell(error.cell), m.upload_error_unexpected_content());
    case "reader_not_registered":
      return item(file, m.upload_error_reader_not_registered());
    default: {
      const unknown: never = error;
      return unknown;
    }
  }
}

/**
 * Returns the summary item of a refused well or link. `sampleOf` gives the value the team chose
 * for a well, so the item can name it.
 */
export function plateRefusalItem(
  refusal: PlateLinkRefusal,
  sampleOf: (well: string) => string | null,
): UploadErrorItem {
  if (refusal.code === "links_too_many") {
    return {
      where: m.upload_error_where_plate(),
      value: null,
      message: m.upload_error_links_too_many({ limit: String(refusal.limit) }),
    };
  }
  if (refusal.code === "well_outside_plate") {
    return {
      where: m.upload_error_where_plate(),
      value: refusal.position,
      message: m.upload_error_well_outside_plate(),
    };
  }
  const where = m.upload_error_where_well_only({ well: refusal.well });
  const value = sampleOf(refusal.well);
  switch (refusal.code) {
    case "value_out_of_bounds":
      return { where, value: null, message: m.upload_error_value_out_of_bounds() };
    case "value_too_precise":
      return { where, value: null, message: m.upload_error_value_too_precise() };
    case "link_duplicate":
      return { where, value, message: m.upload_error_link_duplicate() };
    case "lab_number_missing":
      return { where, value, message: m.upload_error_lab_number_missing() };
    case "lab_number_invalid":
      return { where, value, message: m.upload_error_lab_number_invalid() };
    case "sample_unknown":
      return { where, value, message: m.upload_error_sample_unknown() };
    default: {
      const unknown: never = refusal;
      return unknown;
    }
  }
}

/** Returns the message of a refused result the team entered. */
export function resultRefusalMessage(code: UploadResultRefusalCode): string {
  switch (code) {
    case "result_duplicate":
      return m.upload_error_result_duplicate();
    case "sample_not_linked":
      return m.upload_error_sample_not_linked();
    case "test_not_requested":
      return m.upload_error_test_not_requested();
    case "not_upload_test":
      return m.upload_error_not_upload_test();
    case "calculated_by_edulims":
      return m.upload_error_calculated_by_edulims();
    case "value_invalid":
      return m.upload_error_value_invalid();
    default: {
      const unknown: never = code;
      return unknown;
    }
  }
}

/** Returns the message of an upload or a link refused as a whole; `null` is a failed request. */
export function uploadPlainMessage(error: UploadPlainError | null): string {
  switch (error) {
    case "not_found":
      return m.upload_error_not_found();
    case "not_running":
      return m.upload_error_not_running();
    case "upload_not_found":
      return m.upload_error_upload_not_found();
    case "already_linked":
      return m.upload_error_already_linked();
    case null:
      return m.upload_error_failed();
    default: {
      const unknown: never = error;
      return unknown;
    }
  }
}
