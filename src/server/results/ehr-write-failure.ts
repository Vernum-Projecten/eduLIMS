// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Whether a failed result write can still land on a later attempt (#442, Q-REL-1). A transient
// failure keeps the write pending with its pause; a permanent one ends it `failed` at once, so the
// retry schedule stops and the activity log tells the administrators.
import "@tanstack/react-start/server-only";
import type { OpenEhrError } from "../openehr/errors.ts";
import type { LabResultWriteError } from "../openehr/lab-result-writer.ts";

/**
 * Why a write ended `failed`, as the activity log names it: a code the log has words for, never a
 * message or a value.
 */
export type PermanentFailureReason =
  | "release_missing"
  | "release_no_patient"
  | "release_unknown_source"
  | "value_invalid"
  | "http_client_error"
  | "uid_conflict"
  | "foreign_contribution";

/** The class of a failed write: retried with its pause, or final with its reason. */
export type FailureClass =
  | { class: "transient" }
  | { class: "permanent"; reason: PermanentFailureReason; httpStatus?: number };

const TRANSIENT: FailureClass = { class: "transient" };

// NOTE: RFC 9110 §15.5.9 (408) and RFC 6585 §4 (429) ask the client to try again later; every
// other 4xx names a request that fails the same way again.
const RETRYABLE_CLIENT_STATUSES: ReadonlySet<number> = new Set([408, 429]);

/**
 * Returns the class of a failed FerroEHR call.
 *
 * ITS-REST 1.1.0 (`overview/Requests_and_responses.md`, "HTTP status codes"): after a `400` "the
 * client SHOULD NOT repeat the request without modifications", and a write sends the same
 * composition every time, so a `4xx` other than `408` and `429` is permanent; for "Create
 * CONTRIBUTION" (`contribution_create.yaml`) that is the `400` of an invalid contribution, the
 * `404` of an unknown EHR and a `422` of a composition the template refuses. A `5xx`, no answer,
 * a timeout, a refused credential and an unusable success answer are transient.
 */
export function classifyOpenEhrError(error: OpenEhrError): FailureClass {
  switch (error.kind) {
    case "unreachable":
    case "timeout":
      return TRANSIENT;
    case "auth_refused":
      // NOTE: RFC 6750 §3.1; a refused credential is the operator's to fix in the configuration,
      // after which the same write succeeds.
      return TRANSIENT;
    case "invalid_response":
      // NOTE: #148; a success status may mean FerroEHR holds the composition, and only the
      // read-back of a retry learns its version, so stopping would hide a written result.
      return TRANSIENT;
    case "refused":
      return error.status >= 400 &&
        error.status <= 499 &&
        !RETRYABLE_CLIENT_STATUSES.has(error.status)
        ? { class: "permanent", reason: "http_client_error", httpStatus: error.status }
        : TRANSIENT;
    default: {
      const unhandled: never = error;
      return unhandled;
    }
  }
}

/** Returns the class of a failed write of a composition ({@link LabResultWriteError}). */
export function classifyWriteError(error: LabResultWriteError): FailureClass {
  switch (error.kind) {
    case "build":
      switch (error.reason) {
        case "no_device_identifier":
          // TODO(#158): the Afinion 2 route records the analyser's serial number; until then such
          // a result waits pending, so it is written once its device is known.
          return TRANSIENT;
        case "value_invalid":
          // NOTE: S15; a released result is final, so its value never becomes valid.
          return { class: "permanent", reason: "value_invalid" };
        default: {
          const unhandled: never = error.reason;
          return unhandled;
        }
      }
    case "openehr":
      return classifyOpenEhrError(error.error);
    case "uid_conflict":
    case "foreign_contribution":
      // NOTE: #148; the contribution uid derives from the measurement, so every retry meets the
      // same contribution in FerroEHR.
      return { class: "permanent", reason: error.kind };
    default: {
      const unhandled: never = error;
      return unhandled;
    }
  }
}

/** Returns the log-safe code of a failed write, as `last_error` stores it. */
export function errorCode(error: LabResultWriteError): string {
  switch (error.kind) {
    case "build":
      return `build:${error.reason}`;
    case "openehr": {
      const status = "status" in error.error ? `:${error.error.status}` : "";
      return `openehr:${error.error.kind}${status}`;
    }
    case "uid_conflict":
    case "foreign_contribution":
      return error.kind;
    default: {
      const unhandled: never = error;
      return String(unhandled);
    }
  }
}
