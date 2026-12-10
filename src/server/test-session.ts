// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The session and security-log harness of a test that calls a real server function through its
// role middleware: a mocked better-auth, a session of one role, and the log lines it writes.
import { afterEach, beforeEach, expect, type Mock, vi } from "vitest";
import { setSecurityLogWriter } from "./security-log.ts";

/** Returns the module of `../auth.ts` with better-auth's session read replaced by `getSession`. */
export function mockedAuth(getSession: Mock) {
  return {
    getAuth: () => ({
      api: { getSession },
      $context: Promise.resolve({ internalAdapter: { deleteSession: vi.fn() } }),
    }),
  };
}

/** Makes `getSession` answer a session of the user `id` with the stored role string `role`. */
export function sessionWith(getSession: Mock, id: string, role: string): void {
  getSession.mockResolvedValue({
    session: { token: "test-token", createdAt: new Date() },
    user: { id, name: "Test Person", email: `${id}@example.test`, role },
  });
}

/**
 * Captures the security log of every case in the calling `describe` or file, and returns a
 * reader of the lines the current case wrote, parsed.
 */
export function captureSecurityLog(): () => unknown[] {
  let lines: string[] = [];
  let restore: (() => void) | undefined;
  beforeEach(() => {
    lines = [];
    restore = setSecurityLogWriter((line) => lines.push(line));
  });
  afterEach(() => restore?.());
  return () => lines.map((line): unknown => JSON.parse(line));
}

/** Matches the `authz_fail` line of `actor` refused for lacking the role `required`. */
export function roleRefusal(actor: string, required: string) {
  return expect.objectContaining({
    event: "authz_fail",
    actor_id: actor,
    reason: "missing_role",
    status: 403,
    required_roles: required,
  });
}
