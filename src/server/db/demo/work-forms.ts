// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The invented paper request forms of the demo simulations (#383), the same set in every lab of a
// simulation, as every lab of a real one gets the same forms. Sample numbers, values, limits and
// tolerances are made up for the demo and plausible only (Q-PRIV-4): nothing comes from a real
// simulation. Relative imports: the seed loads this in plain Node.
import type { LimitKind } from "../../../lib/correct-values.ts";
import type { RequestKind } from "../../../lib/lab-records.ts";

/** The starter-set tests the demo work uses, by their Afinion 2 analyte (D9, #393). */
export const DEMO_ANALYTES = ["HbA1c", "CRP", "Chol"] as const;
export type DemoAnalyte = (typeof DEMO_ANALYTES)[number];

/** One invented request form: what it asks for, on which sample. */
export interface DemoForm {
  kind: RequestKind;
  sampleNumber: string;
  material: string;
  tests: readonly DemoAnalyte[];
  /** Tests the form asks for that the lab does not offer (S12, #398). */
  notOffered: readonly string[];
  /** The invented value the teacher enters as correct, per test, before the simulation's shift. */
  base: Readonly<Partial<Record<DemoAnalyte, number>>>;
}

/** The forms in the order a lab enters them: five patients, then two control samples (S16). */
export const DEMO_FORMS: readonly DemoForm[] = [
  {
    kind: "patient",
    sampleNumber: "S-01",
    material: "Whole blood",
    tests: ["HbA1c"],
    notOffered: [],
    base: { HbA1c: 5.6 },
  },
  {
    kind: "patient",
    sampleNumber: "S-02",
    material: "Whole blood",
    tests: ["CRP"],
    notOffered: [],
    base: { CRP: 42 },
  },
  {
    kind: "patient",
    sampleNumber: "S-03",
    material: "Whole blood",
    tests: ["HbA1c", "Chol"],
    notOffered: [],
    base: { HbA1c: 8.4, Chol: 5.2 },
  },
  {
    kind: "patient",
    sampleNumber: "S-04",
    material: "Whole blood",
    tests: ["CRP", "Chol"],
    notOffered: ["Ferritin"],
    base: { CRP: 6.5, Chol: 7.1 },
  },
  {
    kind: "patient",
    sampleNumber: "S-05",
    material: "Whole blood",
    tests: ["HbA1c"],
    notOffered: [],
    base: { HbA1c: 6.3 },
  },
  {
    kind: "control",
    sampleNumber: "QC-1",
    material: "Control material",
    tests: ["CRP", "HbA1c"],
    notOffered: [],
    base: { CRP: 20, HbA1c: 6.9 },
  },
  {
    kind: "control",
    sampleNumber: "QC-2",
    material: "Control material",
    tests: ["Chol"],
    notOffered: [],
    base: { Chol: 4.4 },
  },
];

/** The accuracy limits a teacher sets per test (D13): invented, one of each kind. */
export const DEMO_LIMITS: Readonly<
  Record<DemoAnalyte, { kind: LimitKind; yellow: string; red: string }>
> = {
  HbA1c: { kind: "absolute", yellow: "0.3", red: "0.6" },
  CRP: { kind: "percent", yellow: "10", red: "20" },
  Chol: { kind: "percent", yellow: "5", red: "10" },
};

/** A team's first tolerance per test (S13), and the one it widens during the simulation. */
export const DEMO_TOLERANCES: Readonly<Record<DemoAnalyte, { lower: string; upper: string }>> = {
  HbA1c: { lower: "4.0", upper: "7.5" },
  CRP: { lower: "0.0", upper: "10.0" },
  Chol: { lower: "3.0", upper: "6.5" },
};

/** The test whose tolerance every lab changes once, and its new limits. */
export const DEMO_CHANGED_TOLERANCE = {
  analyte: "HbA1c",
  lower: "4.0",
  upper: "9.0",
} as const satisfies { analyte: DemoAnalyte; lower: string; upper: string };

/** Invented requesters of the patient forms. */
export const DEMO_REQUESTERS = [
  "Harbour Street GP practice",
  "Outpatient clinic, internal medicine",
  "Riverside health centre",
] as const;

/** The digits after the point of each test's values. */
export const DEMO_DECIMALS: Readonly<Record<DemoAnalyte, number>> = {
  HbA1c: 1,
  CRP: 1,
  Chol: 1,
};
