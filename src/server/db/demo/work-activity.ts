// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The activity-log events of the demo work (#383, B4), as the services record them for the same
// actions: ids and counts only, at the time the plan gave each step. Relative imports only.
import type { AuditEvent } from "../../audit/events.ts";
import type { DemoSimulation } from "./simulations.ts";
import type { DemoWork } from "./work-types.ts";

const user = (id: string) => ({ type: "user", id }) as const;
const lab = (id: string) => ({ type: "lab", id }) as const;

/** Returns the start and finish events of the simulations that started. */
function runEvents(simulations: readonly DemoSimulation[]): AuditEvent[] {
  const events: AuditEvent[] = [];
  for (const simulation of simulations) {
    const [teacher] = simulation.teachers;
    if (teacher === undefined) continue;
    const target = { type: "simulation", id: simulation.id } as const;
    if (simulation.startedAt !== null) {
      events.push({
        action: "simulation_started",
        actor: user(teacher),
        outcome: "success",
        target,
        occurredAt: simulation.startedAt,
      });
    }
    if (simulation.finishedAt !== null) {
      events.push({
        action: "simulation_finished",
        actor: user(teacher),
        outcome: "success",
        target,
        occurredAt: simulation.finishedAt,
        metadata: { count: 0 },
      });
    }
  }
  return events;
}

/** Returns the events of the labs' work, ordered by their time. */
export function planWorkActivity(
  simulations: readonly DemoSimulation[],
  work: DemoWork,
): AuditEvent[] {
  const events: AuditEvent[] = [...runEvents(simulations)];
  for (const row of work.tolerances) {
    events.push({
      action: "lab_tolerance_set",
      actor: user(row.by),
      outcome: "success",
      target: lab(row.labId),
      occurredAt: row.at,
      metadata: { test_id: row.testId, tolerance_id: row.id },
    });
  }
  for (const row of work.patients) {
    events.push({
      action: "lab_patient_registered",
      actor: user(row.by),
      outcome: "success",
      target: lab(row.labId),
      occurredAt: row.at,
      metadata: { patient_id: row.id },
    });
  }
  for (const row of work.requests) {
    events.push({
      action: "lab_request_recorded",
      actor: user(row.by),
      outcome: "success",
      target: lab(row.labId),
      occurredAt: row.enteredAt,
      metadata: { lab_request_id: row.id, count: 1 },
    });
  }
  for (const row of work.corrections) {
    events.push(
      row.target.kind === "patient"
        ? {
            action: "lab_patient_corrected",
            actor: user(row.by),
            outcome: "success",
            target: lab(row.labId),
            occurredAt: row.at,
            metadata: { patient_id: row.target.patientId },
          }
        : {
            action: "lab_request_corrected",
            actor: user(row.by),
            outcome: "success",
            target: lab(row.labId),
            occurredAt: row.at,
            metadata: { lab_request_id: row.target.requestId },
          },
    );
  }
  const labOf = new Map(work.requests.map((request) => [request.id, request.labId]));
  for (const row of work.measurements) {
    events.push({
      action: "lab_measurement_recorded",
      actor: user(row.by),
      outcome: "success",
      target: lab(row.labId),
      occurredAt: row.at,
      metadata: { lab_request_id: row.requestId, test_id: row.testId, measurement_id: row.id },
    });
  }
  for (const row of work.releases) {
    const labId = labOf.get(row.requestId);
    if (labId === undefined) throw new Error("a demo release names no planned request");
    events.push({
      action: "lab_result_released",
      actor: user(row.by),
      outcome: "success",
      target: lab(labId),
      occurredAt: row.at,
      metadata: {
        lab_request_id: row.requestId,
        test_id: row.testId,
        measurement_id: row.measurementId,
        tolerance_id: row.toleranceId,
      },
    });
  }
  return events.sort((a, b) => (a.occurredAt?.getTime() ?? 0) - (b.occurredAt?.getTime() ?? 0));
}
