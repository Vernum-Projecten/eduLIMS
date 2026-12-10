// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Plans the work in the dev-account simulations (#383) without I/O: the correct values and
// accuracy limits of every simulation, and in a running or finished one the patients, requests,
// samples, tolerances and corrections of each lab, in the order a team makes them. Times follow
// the simulation's start, so entry comes before measurement and measurement before release.
// Everything is invented (Q-PRIV-4). Relative imports: the seed loads this in plain Node.
import { withCheckDigit } from "../../../lib/lab-number.ts";
import { FAMILY_NAMES, GIVEN_NAMES } from "./names.ts";
import type { DemoRandom } from "./random.ts";
import { type DemoLab, type DemoSimulation, demoUuid } from "./simulations.ts";
import { planWorkActivity } from "./work-activity.ts";
import {
  after,
  type DemoTestIds,
  type FormPatient,
  type LabContext,
  memberAt,
} from "./work-context.ts";
import {
  DEMO_ANALYTES,
  DEMO_CHANGED_TOLERANCE,
  DEMO_DECIMALS,
  DEMO_FORMS,
  DEMO_LIMITS,
  DEMO_REQUESTERS,
  DEMO_TOLERANCES,
  type DemoAnalyte,
} from "./work-forms.ts";
import { planLabResults } from "./work-results.ts";
import {
  type DemoWork,
  emptyWork,
  type PlannedPatient,
  type PlannedRequest,
  type PlannedTolerance,
} from "./work-types.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** Returns the value `base` times `factor`, as decimal text with the test's digits. */
export function scaled(analyte: DemoAnalyte, base: number, factor: number): string {
  return (base * factor).toFixed(DEMO_DECIMALS[analyte]);
}

/** Returns `name` with the two letters after its first space swapped. */
function typoOf(name: string): string {
  const at = name.indexOf(" ") + 1;
  const first = name.charAt(at + 1);
  const second = name.charAt(at + 2);
  if (first === second) return `${name.slice(0, at + 1)}${name.slice(at + 2)}`;
  return `${name.slice(0, at + 1)}${second}${first}${name.slice(at + 3)}`;
}

function nonEmpty<T>(items: readonly T[]): readonly [T, ...T[]] {
  const [first, ...rest] = items;
  if (first === undefined) throw new Error("the demo plan needs a non-empty list");
  return [first, ...rest];
}

/** Plans the fictional patients of one simulation's patient forms. */
function formPatients(random: DemoRandom): FormPatient[] {
  return DEMO_FORMS.filter((form) => form.kind === "patient").map((_, index) => {
    const name = `${random.pick(nonEmpty(GIVEN_NAMES))} ${random.pick(nonEmpty(FAMILY_NAMES))}`;
    const month = String(random.int(1, 12)).padStart(2, "0");
    const day = String(random.int(1, 28)).padStart(2, "0");
    return {
      name,
      typo: typoOf(name),
      dateOfBirth: `${random.int(1941, 2004)}-${month}-${day}`,
      sex: index % 2 === 0 ? "female" : "male",
      identifier: `DEMO-${random.int(100_000, 999_999)}`,
    };
  });
}

/** Draws a lab number no planned sample holds yet (S12): nine digits and the Damm check digit. */
function labNumber(random: DemoRandom, taken: Set<string>): string {
  for (;;) {
    const body = `${random.int(1, 9)}${String(random.int(0, 99_999_999)).padStart(8, "0")}`;
    const number = withCheckDigit(body);
    if (!taken.has(number)) {
      taken.add(number);
      return number;
    }
  }
}

/** Plans the correct values and the accuracy limits of one simulation (D10, D13). */
function planTeacherWork(
  random: DemoRandom,
  simulation: DemoSimulation,
  tests: DemoTestIds,
  factor: number,
  work: DemoWork,
): void {
  const teacher = simulation.teachers[0];
  if (teacher === undefined) throw new Error(`demo simulation ${simulation.id} has no teacher`);
  const at = after(simulation.createdAt, HOUR);
  for (const form of DEMO_FORMS) {
    for (const analyte of form.tests) {
      const base = form.base[analyte];
      if (base === undefined) throw new Error(`form ${form.sampleNumber} has no ${analyte} value`);
      work.correctValues.push({
        id: demoUuid(random),
        simulationId: simulation.id,
        testId: tests[analyte],
        sampleNumber: form.sampleNumber,
        value: scaled(analyte, base, factor),
        by: teacher,
        at,
      });
    }
  }
  for (const analyte of DEMO_ANALYTES) {
    const limit = DEMO_LIMITS[analyte];
    work.limits.push({
      simulationId: simulation.id,
      testId: tests[analyte],
      kind: limit.kind,
      yellow: limit.yellow,
      red: limit.red,
      by: teacher,
      at,
    });
  }
}

/** Plans a lab's tolerances: each test early on, and one change of {@link DEMO_CHANGED_TOLERANCE}. */
function planTolerances(
  random: DemoRandom,
  simulationId: string,
  lab: DemoLab,
  labIndex: number,
  start: Date,
  tests: DemoTestIds,
): PlannedTolerance[] {
  const rows = DEMO_ANALYTES.map((analyte, index) => ({
    id: demoUuid(random),
    simulationId,
    labId: lab.id,
    testId: tests[analyte],
    ...DEMO_TOLERANCES[analyte],
    by: memberAt(lab, index),
    at: after(start, 3 * MINUTE + index * 30 * SECOND + labIndex * MINUTE),
  }));
  rows.push({
    id: demoUuid(random),
    simulationId,
    labId: lab.id,
    testId: tests[DEMO_CHANGED_TOLERANCE.analyte],
    lower: DEMO_CHANGED_TOLERANCE.lower,
    upper: DEMO_CHANGED_TOLERANCE.upper,
    by: memberAt(lab, 3),
    at: after(start, 30 * MINUTE + labIndex * 3 * MINUTE),
  });
  return rows;
}

/** Plans a lab's patients and requests from the forms, with one correction of each (S11, S12). */
function planRecords(context: LabContext, work: DemoWork): PlannedRequest[] {
  const { random, simulation, lab, labIndex, start } = context;
  const requests: PlannedRequest[] = [];
  let patientIndex = 0;
  DEMO_FORMS.forEach((form, index) => {
    const by = memberAt(lab, index + labIndex);
    const opened = after(start, 8 * MINUTE + index * 6 * MINUTE + labIndex * 2 * MINUTE);
    const at = after(opened, random.int(0, 60) * SECOND);
    let patient: PlannedPatient | null = null;
    if (form.kind === "patient") {
      const source = context.patients[patientIndex];
      patientIndex += 1;
      if (source === undefined) throw new Error("the demo plan has too few patients");
      patient = {
        id: demoUuid(random),
        simulationId: simulation.id,
        labId: lab.id,
        name: source.name,
        dateOfBirth: source.dateOfBirth,
        sex: source.sex,
        identifier: source.identifier,
        ehrId: demoUuid(random),
        by,
        at,
        updatedAt: at,
      };
      work.patients.push(patient);
    }
    const enteredAt = after(at, 90 * SECOND + random.int(0, 30) * SECOND);
    const request: PlannedRequest = {
      id: demoUuid(random),
      simulationId: simulation.id,
      labId: lab.id,
      kind: form.kind,
      patientId: patient?.id ?? null,
      requester:
        form.kind === "patient" ? (DEMO_REQUESTERS[index % DEMO_REQUESTERS.length] ?? null) : null,
      phoneThrough: index === 1,
      remarks: index === 2 ? "Fasting sample." : null,
      by,
      enteredAt,
      updatedBy: by,
      updatedAt: enteredAt,
      testIds: form.tests.map((analyte) => context.tests[analyte]),
      notOffered: [...form.notOffered],
      sample: {
        id: demoUuid(random),
        sampleNumber: form.sampleNumber,
        material: form.material,
        labNumber: labNumber(random, context.labNumbers),
      },
    };
    requests.push(request);
    planCorrection(context, work, index, patient, request);
  });
  work.requests.push(...requests);
  return requests;
}

/** Adds the correction of the first patient's name and of the second request's requester. */
function planCorrection(
  context: LabContext,
  work: DemoWork,
  index: number,
  patient: PlannedPatient | null,
  request: PlannedRequest,
): void {
  const { random, simulation, lab } = context;
  const source = context.patients[0];
  if (index === 0 && patient !== null && source !== undefined) {
    const at = after(patient.at, 45 * SECOND);
    patient.updatedAt = at;
    work.corrections.push({
      id: demoUuid(random),
      simulationId: simulation.id,
      labId: lab.id,
      target: { kind: "patient", patientId: patient.id },
      by: patient.by,
      at,
      changes: [{ field: "name", before: source.typo, after: patient.name }],
    });
  }
  if (index === 1 && request.requester !== null) {
    const at = after(request.enteredAt, 2 * MINUTE);
    const by = memberAt(lab, index + 2);
    request.updatedAt = at;
    request.updatedBy = by;
    const before = DEMO_REQUESTERS.find((name) => name !== request.requester) ?? "Unknown";
    work.corrections.push({
      id: demoUuid(random),
      simulationId: simulation.id,
      labId: lab.id,
      target: { kind: "request", requestId: request.id },
      by,
      at,
      changes: [{ field: "requester", before, after: request.requester }],
    });
  }
}

/**
 * Plans the work of the dev-account simulations: the teacher's values and limits in each, and
 * the labs' work in each one that started. A finished simulation has every requested test
 * released; a running one leaves some measured and some only requested.
 */
export function planDemoWork(
  random: DemoRandom,
  simulations: readonly DemoSimulation[],
  tests: DemoTestIds,
): DemoWork {
  const work = emptyWork();
  const labNumbers = new Set<string>();
  for (const simulation of simulations) {
    // NOTE: #383, Q-PRIV-4; one invented shift per simulation, so their correct values differ.
    const factor = 0.92 + random.int(0, 16) / 100;
    planTeacherWork(random, simulation, tests, factor, work);
    const start = simulation.startedAt;
    if (start === null) continue;
    const patients = formPatients(random);
    simulation.labs.forEach((lab, labIndex) => {
      const context = { random, simulation, lab, labIndex, start, tests, patients, labNumbers };
      const tolerances = planTolerances(random, simulation.id, lab, labIndex, start, tests);
      work.tolerances.push(...tolerances);
      const requests = planRecords(context, work);
      planLabResults(
        context,
        { requests, tolerances, factor, finished: simulation.finishedAt },
        work,
      );
    });
  }
  work.activity = planWorkActivity(simulations, work);
  return work;
}
