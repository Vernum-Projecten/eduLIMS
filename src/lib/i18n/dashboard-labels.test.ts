// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { asCorrectValue } from "../correct-values";
import type { BoardCell, BoardColumn } from "../dashboard-board";
import {
  accuracyStatusLabel,
  cellLabel,
  formatDuration,
  pendingText,
  valueWithUnit,
} from "./dashboard-labels";
import { inLocale } from "./test-helpers";

const COLUMN: BoardColumn = {
  key: "test-1:s-001",
  sampleNumber: "S-001",
  testId: "test-1",
  testName: "HbA1c (invented)",
  unit: "mmol/mol",
  correctValue: asCorrectValue("48"),
  limits: { kind: "absolute", yellow: "2", red: "5" },
};

const READ_AT = "2026-11-19T10:00:00.000Z";
const BASE = {
  key: COLUMN.key,
  requestId: "request-1",
  enteredAt: "2026-11-19T09:35:00.000Z",
  notOffered: [],
};

describe("the words of the teacher dashboard (D11, G-01, G-03, ADR 0011)", () => {
  it("formats a duration in whole minutes, rounded down", () => {
    expect(formatDuration(0)).toBe("under 1 min");
    expect(formatDuration(59_999)).toBe("under 1 min");
    expect(formatDuration(60_000)).toBe("1 min");
    expect(formatDuration(59 * 60_000 + 59_999)).toBe("59 min");
    expect(formatDuration(65 * 60_000)).toBe("1 h 5 min");
    expect(formatDuration(-5_000)).toBe("under 1 min");
  });

  it("names every accuracy status in text, and a result without limits as such", () => {
    expect(accuracyStatusLabel("green")).toBe("Green");
    expect(accuracyStatusLabel("yellow")).toBe("Yellow");
    expect(accuracyStatusLabel("red")).toBe("Red");
    expect(accuracyStatusLabel(null)).toBe("No limits");
  });

  it("adds the unit when the test has one", () => {
    expect(valueWithUnit("48.5", COLUMN)).toBe("48.5 mmol/mol");
    expect(valueWithUnit("48.5", { unit: null })).toBe("48.5");
  });

  it("names a cell as lab, sample, test: value, status (WCAG 1.4.1, 4.1.2)", () => {
    const released: BoardCell = {
      ...BASE,
      state: "released",
      value: "49",
      releasedAt: READ_AT,
      turnaroundMs: 25 * 60_000,
      status: "green",
    };
    expect(cellLabel("Pipette Pilots", COLUMN, released, READ_AT)).toBe(
      "Pipette Pilots, S-001, HbA1c (invented): 49 mmol/mol, Green",
    );
  });

  it("names a pending cell by its state and how long it has been open", () => {
    const open: BoardCell = { ...BASE, state: "open" };
    const measured: BoardCell = { ...BASE, state: "measured" };
    expect(pendingText(open, READ_AT)).toBe("Open, 25 min");
    expect(pendingText(measured, READ_AT)).toBe("Measured, 25 min");
    expect(cellLabel("Pipette Pilots", COLUMN, measured, READ_AT)).toBe(
      "Pipette Pilots, S-001, HbA1c (invented): Measured, 25 min",
    );
    expect(cellLabel("Pipette Pilots", COLUMN, undefined, READ_AT)).toBe(
      "Pipette Pilots, S-001, HbA1c (invented): Not requested",
    );
  });

  it("speaks Dutch in the nl locale", async () => {
    expect(await inLocale("nl", () => formatDuration(65 * 60_000))).toBe("1 u 5 min");
    expect(await inLocale("nl", () => accuracyStatusLabel(null))).toBe("Geen grenzen");
  });
});
