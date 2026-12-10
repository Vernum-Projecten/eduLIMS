// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// What the planners of the demo work (#383) share: the context of one lab's work and two small
// helpers. Relative imports: the seed loads this in plain Node.
import type { DemoRandom } from "./random.ts";
import type { DemoLab, DemoSimulation } from "./simulations.ts";
import type { DemoAnalyte } from "./work-forms.ts";

/** The catalogue test ids of the demo analytes, as the seed found them. */
export type DemoTestIds = Readonly<Record<DemoAnalyte, string>>;

/** One fictional patient of a simulation's forms, the same on every lab's copy. */
export interface FormPatient {
  name: string;
  /** The name with two letters swapped, as a team first types it. */
  typo: string;
  dateOfBirth: string;
  sex: "female" | "male";
  identifier: string;
}

/** The context of one lab's work. */
export interface LabContext {
  random: DemoRandom;
  simulation: DemoSimulation;
  lab: DemoLab;
  labIndex: number;
  start: Date;
  tests: DemoTestIds;
  patients: readonly FormPatient[];
  labNumbers: Set<string>;
}

/** Returns `at` plus `ms` milliseconds. */
export function after(at: Date, ms: number): Date {
  return new Date(at.getTime() + ms);
}

/** Returns the member at `index`, wrapping around the lab. */
export function memberAt(lab: DemoLab, index: number): string {
  const member = lab.members[index % lab.members.length];
  if (member === undefined) throw new Error(`demo lab ${lab.id} has no members`);
  return member;
}
