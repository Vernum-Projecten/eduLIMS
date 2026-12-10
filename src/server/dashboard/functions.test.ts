// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The dashboard read through its real server function (D11, Q-SIM-1, ASVS V8.2.2, V16.3.2): the
// chain of functions.ts with its role middleware in place, a session from a mocked better-auth,
// and the security log captured. A student or an administrator without the teacher role gets a
// 403 and one `authz_fail` line before the service reads anything; a teacher reaches the service
// as the session user.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureSecurityLog, roleRefusal, sessionWith } from "../test-session.ts";

const getSession = vi.fn();
const dashboard = vi.fn();
vi.mock("@tanstack/react-start", async (original) =>
  (await import("../test-server-fn.ts")).withCompiledHandlers(
    await original<typeof import("@tanstack/react-start")>(),
  ),
);
vi.mock("../auth.ts", async () => (await import("../test-session.ts")).mockedAuth(getSession));
vi.mock("@tanstack/react-start/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start/server")>()),
  getRequestHeaders: () => new Headers(),
}));
vi.mock("./queries.ts", () => ({ readTeacherDashboard: dashboard }));
vi.mock("../db/index.ts", () => ({ getDb: () => ({ kind: "test-db" }) }));

const { getTeacherDashboardFn } = await import("./functions.ts");
const { callOnServer } = await import("../test-server-fn.ts");

const logged = captureSecurityLog();

beforeEach(() => {
  getSession.mockReset();
  dashboard.mockReset();
});

describe("getTeacherDashboardFn (D11, Q-SIM-1, V8.2.2, V16.3.2)", () => {
  it.each([
    ["a student", "u-student", "student"],
    ["an administrator without the teacher role", "u-admin", "admin"],
  ])("refuses %s with 403 before any read and logs authz_fail", async (_who, id, role) => {
    sessionWith(getSession, id, role);
    const answer = await callOnServer(getTeacherDashboardFn, undefined, "GET");
    expect(answer).toEqual({ error: expect.objectContaining({ status: 403 }) });
    expect(dashboard).not.toHaveBeenCalled();
    expect(logged()).toEqual([roleRefusal(id, "teacher")]);
  });

  it("brings a teacher to the read as the session user, with the server's time", async () => {
    sessionWith(getSession, "u-teacher", "teacher");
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
