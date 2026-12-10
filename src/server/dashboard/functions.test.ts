// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The dashboard read through its real server function (D11, Q-SIM-1, ASVS V8.2.2, V16.3.2): the
// chain of functions.ts with its role middleware in place, a session from a mocked better-auth,
// and the security log captured. A student or an administrator without the teacher role gets a
// 403 and one `authz_fail` line before the service reads anything; a teacher reaches the service
// as the session user.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const dashboard = vi.fn();
vi.mock("@tanstack/react-start", async (original) =>
  (await import("../test-server-fn.ts")).withCompiledHandlers(
    await original<typeof import("@tanstack/react-start")>(),
  ),
);
vi.mock("../auth.ts", () => ({
  getAuth: () => ({
    api: { getSession },
    $context: Promise.resolve({ internalAdapter: { deleteSession: vi.fn() } }),
  }),
}));
vi.mock("@tanstack/react-start/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start/server")>()),
  getRequestHeaders: () => new Headers(),
}));
vi.mock("./queries.ts", () => ({ readTeacherDashboard: dashboard }));
vi.mock("../db/index.ts", () => ({ getDb: () => ({ kind: "test-db" }) }));

const { getTeacherDashboardFn } = await import("./functions.ts");
const { setSecurityLogWriter } = await import("../security-log.ts");
const { callOnServer } = await import("../test-server-fn.ts");

let lines: string[] = [];
let restore: (() => void) | undefined;

beforeEach(() => {
  getSession.mockReset();
  dashboard.mockReset();
  lines = [];
  restore = setSecurityLogWriter((line) => lines.push(line));
});

afterEach(() => restore?.());

function sessionWith(id: string, role: string) {
  getSession.mockResolvedValue({
    session: { token: "test-token", createdAt: new Date() },
    user: { id, name: "Test Person", email: `${id}@example.test`, role },
  });
}

function logged(): unknown[] {
  return lines.map((line): unknown => JSON.parse(line));
}

const refusal = (actor: string) =>
  expect.objectContaining({
    event: "authz_fail",
    actor_id: actor,
    reason: "missing_role",
    status: 403,
    required_roles: "teacher",
  });

describe("getTeacherDashboardFn (D11, Q-SIM-1, V8.2.2, V16.3.2)", () => {
  it("refuses a student with 403 before any read and logs authz_fail", async () => {
    sessionWith("u-student", "student");
    const answer = await callOnServer(getTeacherDashboardFn, undefined, "GET");
    expect(answer).toEqual({ error: expect.objectContaining({ status: 403 }) });
    expect(dashboard).not.toHaveBeenCalled();
    expect(logged()).toEqual([refusal("u-student")]);
  });

  it("refuses an administrator without the teacher role with 403 before any read", async () => {
    sessionWith("u-admin", "admin");
    const answer = await callOnServer(getTeacherDashboardFn, undefined, "GET");
    expect(answer).toEqual({ error: expect.objectContaining({ status: 403 }) });
    expect(dashboard).not.toHaveBeenCalled();
    expect(logged()).toEqual([refusal("u-admin")]);
  });

  it("brings a teacher to the read as the session user, with the server's time", async () => {
    sessionWith("u-teacher", "teacher");
    dashboard.mockResolvedValue({ kind: "none" });
    const answer = await callOnServer(getTeacherDashboardFn, undefined, "GET");
    expect(answer).toEqual({ result: { kind: "none" } });
    expect(dashboard).toHaveBeenCalledWith(
      { kind: "test-db" },
      expect.objectContaining({ id: "u-teacher", roles: ["teacher"] }),
      expect.any(Date),
    );
    expect(logged()).toEqual([]);
  });
});
