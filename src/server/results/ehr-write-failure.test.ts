// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The class of every failed result write (#442, Q-REL-1): a retry can land a transient one, never
// a permanent one (ITS-REST 1.1.0, `overview/Requests_and_responses.md`, "HTTP status codes";
// `contribution_create.yaml`).
import { describe, expect, it } from "vitest";
import type { OpenEhrError } from "../openehr/errors.ts";
import type { LabResultWriteError } from "../openehr/lab-result-writer.ts";
import {
  classifyOpenEhrError,
  classifyWriteError,
  errorCode,
  UID_CONFLICT_ATTEMPTS,
} from "./ehr-write-failure.ts";

const refused = (status: number): OpenEhrError => ({
  kind: "refused",
  target: "ferroehr",
  status,
  code: null,
});

describe("classifyOpenEhrError (#442)", () => {
  it.each([400, 422])(
    "ends a refusal of the body with %i: every attempt sends the same body",
    (status) => {
      expect(classifyOpenEhrError(refused(status))).toEqual({
        class: "permanent",
        reason: "http_client_error",
        httpStatus: status,
      });
    },
  );

  it.each([403, 404, 405, 406, 408, 410, 412, 413, 415, 421, 423, 425, 429, 499])(
    "retries a refusal with %i, which a configuration fix or time can change",
    (status) => {
      expect(classifyOpenEhrError(refused(status))).toEqual({ class: "transient" });
    },
  );

  it.each([500, 501, 502, 503, 504, 302, 399, 600])("retries a refusal with %i", (status) => {
    expect(classifyOpenEhrError(refused(status))).toEqual({ class: "transient" });
  });

  it.each([400, 404, 422, 403])(
    "retries every refusal of the token endpoint, a %i included",
    (status) => {
      expect(
        classifyOpenEhrError({ kind: "refused", target: "token_endpoint", status, code: null }),
      ).toEqual({ class: "transient" });
    },
  );

  it("keeps FerroEHR's problem code when it has the shape of one, and drops anything else", () => {
    const coded = (code: string): OpenEhrError => ({
      kind: "refused",
      target: "ferroehr",
      status: 422,
      code,
    });
    expect(classifyOpenEhrError(coded("validation-failed"))).toEqual({
      class: "permanent",
      reason: "http_client_error",
      httpStatus: 422,
      problemCode: "validation-failed",
    });
    expect(classifyOpenEhrError(coded("Not A Code"))).toEqual({
      class: "permanent",
      reason: "http_client_error",
      httpStatus: 422,
    });
  });

  it.each<[string, OpenEhrError]>([
    ["no connection", { kind: "unreachable", target: "ferroehr", cause: new TypeError("x") }],
    ["a timeout", { kind: "timeout", target: "token_endpoint", cause: undefined }],
    [
      "a refused credential",
      { kind: "auth_refused", target: "ferroehr", status: 403, reason: null },
    ],
    [
      "an unusable success answer",
      { kind: "invalid_response", target: "ferroehr", status: 201, problem: "unexpected_shape" },
    ],
  ])("retries %s", (_name, error) => {
    expect(classifyOpenEhrError(error)).toEqual({ class: "transient" });
  });
});

describe("classifyWriteError (#442)", () => {
  it("ends a value that cannot be a composition (S15: a released result is final)", () => {
    expect(classifyWriteError({ kind: "build", reason: "value_invalid" })).toEqual({
      class: "permanent",
      reason: "value_invalid",
    });
  });

  it("retries an analyser result without its serial number (#158)", () => {
    expect(classifyWriteError({ kind: "build", reason: "no_device_identifier" })).toEqual({
      class: "transient",
    });
  });

  it("ends a foreign_contribution at once", () => {
    expect(classifyWriteError({ kind: "foreign_contribution" })).toEqual({
      class: "permanent",
      reason: "foreign_contribution",
    });
  });

  it("ends a uid_conflict only at its 3rd attempt (review of #451)", () => {
    expect(classifyWriteError({ kind: "uid_conflict" })).toEqual({
      class: "permanent",
      reason: "uid_conflict",
      afterAttempts: UID_CONFLICT_ATTEMPTS,
    });
    expect(UID_CONFLICT_ATTEMPTS).toBe(3);
  });

  it("classifies a FerroEHR failure as the call it came from", () => {
    expect(classifyWriteError({ kind: "openehr", error: refused(422) })).toEqual({
      class: "permanent",
      reason: "http_client_error",
      httpStatus: 422,
    });
    expect(classifyWriteError({ kind: "openehr", error: refused(503) })).toEqual({
      class: "transient",
    });
  });
});

describe("errorCode (#148)", () => {
  it.each<[LabResultWriteError, string]>([
    [{ kind: "build", reason: "value_invalid" }, "build:value_invalid"],
    [{ kind: "openehr", error: refused(422) }, "openehr:refused:422"],
    [
      { kind: "openehr", error: { kind: "unreachable", target: "ferroehr", cause: undefined } },
      "openehr:unreachable",
    ],
    [{ kind: "uid_conflict" }, "uid_conflict"],
    [{ kind: "foreign_contribution" }, "foreign_contribution"],
  ])("stores %j as %s", (error, code) => {
    expect(errorCode(error)).toBe(code);
  });
});
