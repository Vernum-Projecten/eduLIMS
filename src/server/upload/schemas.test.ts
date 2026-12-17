// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The caps of the upload inputs (security review of #372; ASVS V15.2.2, API4:2023): at most 96
// marks, a well of at most 3 characters, a lab number of at most 16, a concentration of at most
// 32 (#278).
import { describe, expect, it } from "vitest";
import { GEN5_FORM_FIELDS, gen5UploadInput, linkGen5Input, uploadGen5Input } from "./schemas.ts";

const LAB = "0193a1b2-0000-7000-8000-000000000001";
const UPLOAD = "0193a1b2-0000-7000-8000-000000000002";
const TEST = "0193a1b2-0000-7000-8000-000000000003";

function linkInput(marks: number, well = "A1", labNumber = "1234567890") {
  return {
    labId: LAB,
    uploadId: UPLOAD,
    testId: TEST,
    wells: Array.from({ length: marks }, () => ({ well, role: "sample", labNumber })),
  };
}

describe("the link input (#156, #278)", () => {
  it("takes 96 marks and refuses 97", () => {
    expect(linkGen5Input.safeParse(linkInput(96)).success).toBe(true);
    expect(linkGen5Input.safeParse(linkInput(97)).success).toBe(false);
  });

  it("takes a well of 3 characters and refuses one of 4", () => {
    expect(linkGen5Input.safeParse(linkInput(1, "H12")).success).toBe(true);
    expect(linkGen5Input.safeParse(linkInput(1, "H120")).success).toBe(false);
  });

  it("takes a lab number of 16 characters and refuses one of 17", () => {
    expect(linkGen5Input.safeParse(linkInput(1, "A1", "1".repeat(16))).success).toBe(true);
    expect(linkGen5Input.safeParse(linkInput(1, "A1", "1".repeat(17))).success).toBe(false);
  });

  it("takes a concentration of 32 characters and refuses one of 33", () => {
    const standard = (concentration: string) => ({
      ...linkInput(0),
      wells: [{ well: "G7", role: "standard", concentration }],
    });
    expect(linkGen5Input.safeParse(standard("1".repeat(32))).success).toBe(true);
    expect(linkGen5Input.safeParse(standard("1".repeat(33))).success).toBe(false);
  });

  it("takes a blank and refuses a role it does not know", () => {
    const one = (mark: object) => ({ ...linkInput(0), wells: [mark] });
    expect(linkGen5Input.safeParse(one({ well: "A1", role: "blank" })).success).toBe(true);
    expect(linkGen5Input.safeParse(one({ well: "A1", role: "control" })).success).toBe(false);
  });

  it("refuses a link without the plate's test", () => {
    const { testId: _, ...withoutTest } = linkInput(1);
    expect(linkGen5Input.safeParse(withoutTest).success).toBe(false);
  });

  it("lower-cases the ids, so an upper-case id reaches the same row", () => {
    const parsed = linkGen5Input.parse({
      ...linkInput(0),
      labId: LAB.toUpperCase(),
      testId: TEST.toUpperCase(),
    });
    expect([parsed.labId, parsed.testId]).toEqual([LAB, TEST]);
  });
});

describe("the upload form (#156)", () => {
  it("takes the lab's id and one file", () => {
    const form = new FormData();
    form.set(GEN5_FORM_FIELDS.labId, LAB);
    form.set(GEN5_FORM_FIELDS.file, new File([new Uint8Array(4)], "plate.xlsx"));
    expect(uploadGen5Input.safeParse(form).success).toBe(true);
  });

  it("refuses a form without a file, or with text in its place", () => {
    const form = new FormData();
    form.set(GEN5_FORM_FIELDS.labId, LAB);
    expect(uploadGen5Input.safeParse(form).success).toBe(false);
    form.set(GEN5_FORM_FIELDS.file, "plate");
    expect(uploadGen5Input.safeParse(form).success).toBe(false);
  });

  it("refuses anything but a form", () => {
    expect(uploadGen5Input.safeParse({ labId: LAB }).success).toBe(false);
  });
});

describe("the read input", () => {
  it("takes two ids and refuses a malformed one", () => {
    expect(gen5UploadInput.safeParse({ labId: LAB, uploadId: UPLOAD }).success).toBe(true);
    expect(gen5UploadInput.safeParse({ labId: LAB, uploadId: "x" }).success).toBe(false);
  });
});
