// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { activityUserSearchInput } from "@/server/activity/schemas";
import { analyserListSearchSchema, listAnalysersInput } from "@/server/analysers/schemas";
import { listTestsInput, testListSearchSchema } from "@/server/catalogue/schemas";
import {
  adminSimulationListSearchSchema,
  listAdminSimulationsInput,
} from "@/server/simulations/admin-schemas";
import { listUsersInput, userListSearchSchema } from "@/server/users/schemas";
import { cleanSearchText, isSearchable } from "./search-text.ts";

const NUL = "\u0000";
const LONE_HIGH = "\uD83D";
const LONE_LOW = "\uDE00";
const BIDI = "\u202E";
const PAIR = "😀";

describe("isSearchable (#441)", () => {
  it.each([
    ["a NUL", `ad${NUL}min`],
    ["a lone high surrogate", `ad${LONE_HIGH}min`],
    ["a lone low surrogate", `ad${LONE_LOW}min`],
    ["a bidi override", `ad${BIDI}min`],
    ["a line break", "ad\nmin"],
  ])("refuses %s", (_name, value) => {
    expect(isSearchable(value)).toBe(false);
  });

  it("accepts letters, digits, spaces and a whole surrogate pair", () => {
    expect(isSearchable(`Afinion 2 ${PAIR} ë`)).toBe(true);
  });
});

describe("cleanSearchText (#441)", () => {
  it("removes the characters, trims and keeps the rest", () => {
    expect(cleanSearchText(`  ad${NUL}m${LONE_LOW}in `, 20)).toBe("admin");
  });

  it("returns undefined when nothing is left", () => {
    expect(cleanSearchText(` ${NUL}${BIDI} `, 20)).toBeUndefined();
  });

  it("drops the half of a surrogate pair the cut splits", () => {
    expect(cleanSearchText(`ab${PAIR}`, 3)).toBe("ab");
  });

  it("keeps a whole surrogate pair inside the cut", () => {
    expect(cleanSearchText(`ab${PAIR}`, 4)).toBe(`ab${PAIR}`);
  });
});

describe("the list searches refuse unsearchable text at the server (#441)", () => {
  it.each([
    ["users", listUsersInput],
    ["analysers", listAnalysersInput],
    ["catalogue", listTestsInput],
    ["simulations", listAdminSimulationsInput],
    ["activity users", activityUserSearchInput],
  ] as const)("%s refuses a NUL and a lone surrogate", (_name, schema) => {
    expect(schema.safeParse({ q: `ad${NUL}min` }).success).toBe(false);
    expect(schema.safeParse({ q: `ad${LONE_HIGH}min` }).success).toBe(false);
    expect(schema.safeParse({ q: "admin" }).success).toBe(true);
  });
});

describe("the list URLs drop unsearchable text (#441)", () => {
  it.each([
    ["users", userListSearchSchema],
    ["analysers", analyserListSearchSchema],
    ["catalogue", testListSearchSchema],
    ["simulations", adminSimulationListSearchSchema],
  ] as const)("%s keeps the searchable part of q", (_name, schema) => {
    expect(schema.parse({ q: `ad${NUL}min${LONE_LOW}` }).q).toBe("admin");
  });
});
