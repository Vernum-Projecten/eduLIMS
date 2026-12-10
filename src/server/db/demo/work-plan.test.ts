// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { isLabNumber } from "../../../lib/lab-number.ts";
import { checkMeasuredValue } from "../../../lib/tolerance.ts";
import { auditEventSchema } from "../../audit/events.ts";
import { planDevAccountSimulations } from "./dev-simulations.ts";
import { FAMILY_NAMES, GIVEN_NAMES } from "./names.ts";
import { demoRandom } from "./random.ts";
import { DEMO_FORMS } from "./work-forms.ts";
import { planDemoWork } from "./work-plan.ts";
import { measurementCount, plannedState, toleranceAt } from "./work-results.ts";

const NOW = new Date("2026-11-11T12:00:00Z");
const TESTS = {
  HbA1c: "0190f0a0-0000-7000-8000-000000000001",
  CRP: "0190f0a0-0000-7000-8000-000000000002",
  Chol: "0190f0a0-0000-7000-8000-000000000003",
} as const;

function plan() {
  const simulations = planDevAccountSimulations(demoRandom(1), NOW, {
    accounts: { student: "u-student", teacher: "u-teacher", coordinator: "u-coordinator" },
    roster: {
      aurora: ["a1", "a2", "a3", "a4", "a5"],
      borealis: ["b1", "b2", "b3", "b4", "b5", "b6"],
      zenith: ["z1", "z2", "z3", "z4", "z5", "z6"],
    },
  }).simulations;
  return { simulations, work: planDemoWork(demoRandom(7), simulations, TESTS) };
}

describe("planDemoWork (#383)", () => {
  it("plans the same work for the same seed, so a reset shows the same screens", () => {
    expect(plan().work).toEqual(plan().work);
  });

  it("gives every simulation a correct value per form test and limits per test (D10, D13)", () => {
    const { simulations, work } = plan();
    const perForm = DEMO_FORMS.reduce((n, form) => n + form.tests.length, 0);
    for (const simulation of simulations) {
      const values = work.correctValues.filter((row) => row.simulationId === simulation.id);
      expect(values).toHaveLength(perForm);
      expect(work.limits.filter((row) => row.simulationId === simulation.id)).toHaveLength(3);
    }
  });

  it("plans no lab work in the prepared simulation", () => {
    const { simulations, work } = plan();
    const prepared = simulations.find((simulation) => simulation.state === "prepared");
    expect(work.requests.filter((row) => row.simulationId === prepared?.id)).toEqual([]);
    expect(work.tolerances.filter((row) => row.simulationId === prepared?.id)).toEqual([]);
  });

  it("gives every sample a unique lab number with a valid check digit (S12)", () => {
    const numbers = plan().work.requests.map((row) => row.sample.labNumber);
    expect(new Set(numbers).size).toBe(numbers.length);
    for (const number of numbers) expect(isLabNumber(number)).toBe(true);
  });

  it("orders entry, measurement and release, inside the simulation's run (Q-SIM-2)", () => {
    const { simulations, work } = plan();
    const requests = new Map(work.requests.map((row) => [row.id, row]));
    const measurements = new Map(work.measurements.map((row) => [row.id, row]));
    for (const row of work.measurements) {
      const entered = requests.get(row.requestId)?.enteredAt.getTime() ?? Number.NaN;
      expect(row.at.getTime()).toBeGreaterThan(entered);
    }
    for (const row of work.releases) {
      const measured = measurements.get(row.measurementId);
      expect(row.at.getTime()).toBeGreaterThan(measured?.at.getTime() ?? Number.NaN);
      const simulation = simulations.find((s) => s.id === measured?.simulationId);
      const end = simulation?.finishedAt ?? NOW;
      expect(row.at.getTime()).toBeLessThan(end.getTime());
    }
  });

  it("releases with the tolerance of the lab and test in force at the release (S13, S15)", () => {
    const { work } = plan();
    for (const row of work.releases) {
      const lab = work.requests.find((request) => request.id === row.requestId)?.labId;
      const tolerances = work.tolerances.filter((t) => t.labId === lab);
      expect(toleranceAt(tolerances, row.testId, row.at)?.id).toBe(row.toleranceId);
    }
  });

  it("releases inside and outside the team's tolerance in every running lab (S15)", () => {
    const { simulations, work } = plan();
    const running = simulations.find((simulation) => simulation.state === "running");
    for (const lab of running?.labs ?? []) {
      const checks = work.releases
        .filter((row) => work.requests.find((r) => r.id === row.requestId)?.labId === lab.id)
        .map((row) => {
          const value = work.measurements.find((m) => m.id === row.measurementId)?.value ?? "";
          const tolerance = work.tolerances.find((t) => t.id === row.toleranceId);
          return tolerance ? checkMeasuredValue(value, tolerance) : null;
        });
      expect(checks).toContain("inside");
      expect(checks.some((check) => check === "above" || check === "below")).toBe(true);
    }
  });

  it("corrects only before the first release of the record (S11, S12)", () => {
    const { work } = plan();
    for (const row of work.corrections) {
      const requests = work.requests.filter((r) =>
        row.target.kind === "patient"
          ? r.patientId === row.target.patientId
          : r.id === row.target.requestId,
      );
      const first = Math.min(
        ...work.releases
          .filter((release) => requests.some((r) => r.id === release.requestId))
          .map((release) => release.at.getTime()),
      );
      expect(row.at.getTime()).toBeLessThan(first);
    }
  });

  it("invents every patient from the demo name lists (Q-PRIV-4)", () => {
    for (const patient of plan().work.patients) {
      const [given, family] = patient.name.split(" ");
      expect(GIVEN_NAMES).toContain(given);
      expect(FAMILY_NAMES).toContain(family);
      expect(patient.identifier).toMatch(/^DEMO-\d{6}$/);
    }
  });

  it("logs valid events with ids only, never a name (B4)", () => {
    const { work } = plan();
    for (const event of work.activity) expect(auditEventSchema.safeParse(event).success).toBe(true);
    const text = JSON.stringify(work.activity);
    for (const patient of work.patients) expect(text).not.toContain(patient.name);
  });
});

describe("the state of a requested test in the plan", () => {
  it("releases everything in a finished simulation", () => {
    expect(plannedState(9, 0, true)).toBe("released");
  });

  it("leaves the last ones measured or requested while the simulation runs", () => {
    expect([5, 6, 7, 8].map((i) => plannedState(i, 0, false))).toEqual([
      "released",
      "measured",
      "measured",
      "requested",
    ]);
    expect(plannedState(6, 1, false)).toBe("released");
  });

  it("measures a requested test never, once, twice or three times", () => {
    expect(measurementCount(0, "requested")).toBe(0);
    expect(measurementCount(0, "released")).toBe(1);
    expect(measurementCount(1, "measured")).toBe(2);
    expect(measurementCount(3, "released")).toBe(3);
  });
});
