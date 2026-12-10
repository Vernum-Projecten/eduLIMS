// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The invented Gen5 exports name a reader the demo set registers, so a demo upload of one is
// accepted (S4); src/ may not import tests/ (#159), so the link is checked from this side.
import { describe, expect, it } from "vitest";
import { DEMO_ANALYSERS } from "../../src/server/db/demo/analysers.ts";
import { defaultSpec } from "../fixtures/gen5/xlsx-builder.ts";

describe("the demo set and the Gen5 fixtures (S4)", () => {
  it("registers the fixtures' reader as a demo Epoch 2 reader", () => {
    const readers = DEMO_ANALYSERS.filter((a) => a.route === "excel_upload").map(
      (a) => a.serialNumber,
    );
    expect(readers).toContain(defaultSpec().readerSerialNumber);
  });
});
