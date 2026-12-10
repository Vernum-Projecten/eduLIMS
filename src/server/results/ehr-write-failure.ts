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

/**
 * The class of a failed write: retried with its pause, or final with its reason. A permanent
 * failure with `afterAttempts` stays transient until the write has failed that many times.
 */
export type FailureClass =
  | { class: "transient" }
  | {
      class: "permanent";
      reason: PermanentFailureReason;
      httpStatus?: number;
      /** FerroEHR's problem code, when it has the shape of one (`validation-failed`). */
      problemCode?: string;
      afterAttempts?: number;
    };

const TRANSIENT: FailureClass = { class: "transient" };

// NOTE: ITS-REST 1.1.0: `contribution_create.yaml` answers an invalid body with `400`
// (`400_CONTRIBUTION.yaml`), and `422.yaml` is a body that fails template validation.
const BAD_BODY_STATUSES: ReadonlySet<number> = new Set([400, 422]);

// NOTE: FerroEHR book v5.7.0, `using-the-api/problems.md`: a problem code is the type's anchor.
const PROBLEM_CODE = /^[a-z0-9-]{1,64}$/;

// NOTE: #442 (review of #451); no spec governs this: our own design. A `409` whose contribution
// the read-back does not find can be a commit not yet visible, so it ends only at the 3rd attempt,
// after pauses of 1 and 2 minutes.
export const UID_CONFLICT_ATTEMPTS = 3;

/**
 * Returns the class of a failed FerroEHR call.
 *
 * Only a body FerroEHR refuses is permanent, because every attempt sends the same body: the `400`
 * of "Create CONTRIBUTION" (ITS-REST 1.1.0, `contribution_create.yaml`, `400_CONTRIBUTION.yaml`:
 * "the request could not be parsed or is invalid"; `overview/Requests_and_responses.md`, "HTTP
 * status codes": "The client SHOULD NOT repeat the request without modifications") and the `422`
 * of a body that fails validation (`422.yaml`: "semantic validation errors, such as the underlying
 * template is not known or is not validating the supplied resource"). Every other status, no
 * answer, a timeout, a refused credential, an unusable answer and anything from the token
 * endpoint are transient: a configuration fix or time can change them.
 */
export function classifyOpenEhrError(error: OpenEhrError): FailureClass {
  // NOTE: #442 (review of #451); the token endpoint's answers say nothing about the composition.
  if (error.target === "token_endpoint") return TRANSIENT;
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
    case "refused": {
      if (!BAD_BODY_STATUSES.has(error.status)) return TRANSIENT;
      const code = error.code !== null && PROBLEM_CODE.test(error.code) ? error.code : undefined;
      return {
        class: "permanent",
        reason: "http_client_error",
        httpStatus: error.status,
        ...(code === undefined ? {} : { problemCode: code }),
      };
    }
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
      return { class: "permanent", reason: error.kind, afterAttempts: UID_CONFLICT_ATTEMPTS };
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
