// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { inLocale } from "../../src/lib/i18n/test-helpers.ts";
import {
  calibrationRefusalItem,
  fileErrorItem,
  plateRefusalItem,
  uploadPlainMessage,
} from "../../src/lib/i18n/upload-labels.ts";
import type { UploadCalibrationRefusal } from "../../src/lib/uploads.ts";
import type { PlateLinkRefusal } from "../../src/server/upload/plate-links.ts";
import type { UploadFileError } from "../../src/server/upload/uploads.ts";
import { BAD_FILES } from "../fixtures/gen5/bad-files.ts";

describe("the words of a Gen5 upload (S4, #157, ADR 0011)", () => {
  it("names the well and the cell of a well in error, with a fix (WCAG 3.3.1, 3.3.3)", () => {
    expect(fileErrorItem({ kind: "well_not_a_number", well: "H12", cell: "N32" })).toEqual({
      where: "Well H12 (cell N32)",
      value: null,
      message:
        "The value of the well is not a number. Read the plate again and upload the new export.",
    });
  });

  it("gives every bad file of the contract a place and a message", () => {
    for (const bad of BAD_FILES) {
      const item = fileErrorItem(bad.firstError as UploadFileError);
      expect(item.where).not.toBe("");
      expect(item.message).not.toBe("");
    }
    expect(fileErrorItem({ kind: "reader_not_registered" }).message).toContain(
      "not registered in eduLIMS",
    );
  });

  it("names a refused well with the sample the team chose", () => {
    const refusal: PlateLinkRefusal = { code: "sample_unknown", well: "B3" };
    expect(plateRefusalItem(refusal, () => "123 456 7890")).toEqual({
      where: "Well B3",
      value: "123 456 7890",
      message: "The sample is not one of your lab's samples. Choose the sample again.",
    });
    expect(
      plateRefusalItem({ code: "links_too_many", count: 97, limit: 96 }, () => null).message,
    ).toBe("More than 96 marks were sent. Mark each well once.");
    expect(
      plateRefusalItem({ code: "well_outside_plate", position: "I13", index: 0 }, () => null).value,
    ).toBe("I13");
  });

  it("gives every refused calculation its own message (#278)", () => {
    const refusals: UploadCalibrationRefusal[] = [
      { code: "test_not_upload" },
      { code: "test_not_requested", labNumber: "1234567890" },
      { code: "no_samples" },
      { code: "no_blank" },
      { code: "too_few_standards" },
      { code: "flat_line" },
    ];
    const items = refusals.map(calibrationRefusalItem);
    expect(new Set(items.map((item) => item.message)).size).toBe(refusals.length);
    expect(items[1]?.where).toBe("Sample with lab number 123 456 7890");
  });

  it("says a link is final and a missed well needs a new upload (owner decision on #400)", async () => {
    expect(uploadPlainMessage("already_linked")).toBe(
      "The wells of this upload are already marked, and marks are final. To correct a mistake, upload the file again.",
    );
    expect(await inLocale("nl", () => uploadPlainMessage("already_linked"))).toContain(
      "Upload het bestand opnieuw",
    );
    expect(uploadPlainMessage(null)).toBe(
      "The request failed. Check your connection and try again.",
    );
    expect(uploadPlainMessage("not_running")).toContain("not running");
    expect(uploadPlainMessage("not_found")).toContain("not a member");
    expect(uploadPlainMessage("upload_not_found")).toContain("Upload the file again");
  });
});
