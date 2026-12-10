// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The screenshots of docs/screens.md (#458), one PNG per screen in docs/screenshots/, from the
// demo seed only (Q-PRIV-4, R-13). Run with `pnpm docs:screenshots`; the release cut renews them.
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import type { DB } from "../../src/server/db/schema.gen.ts";
import { devLogin, expectHydrated, usePreferences as setPreferences } from "../e2e/fixtures";
import { defaultSpec } from "../fixtures/gen5/xlsx-builder.ts";

const OUT_DIR = fileURLToPath(new URL("../../docs/screenshots/", import.meta.url));

/** The demo accounts of `pnpm db:seed` (src/server/demo-accounts.ts). */
const ACCOUNT = {
  student: "student@example.test",
  teacher: "teacher@example.test",
  admin: "admin@example.test",
} as const;

/** The running simulation of the dev accounts (src/server/db/demo/dev-simulations.ts). */
const RUNNING_SIMULATION = "Demo simulation";

/** The invented good export of the fixtures: the gradient plate read at 450 nm. */
const GOOD_EXPORT = fileURLToPath(
  new URL("../fixtures/gen5/epoch2-endpoint-450nm-gradient.xlsx", import.meta.url),
);

/** One screen: its file name in docs/screenshots/ and its path, or a way to reach it. */
interface Screen {
  readonly file: string;
  readonly path: string;
}

/** Busy markers that mean the page still waits for its data. */
const BUSY = '[data-slot="skeleton"], [data-slot="spinner"], [aria-busy="true"]';

/** Waits until the page shows its data: hydrated, no request in flight, no skeleton or spinner. */
async function settle(page: Page): Promise<void> {
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  await expectHydrated(heading);
  await page.waitForLoadState("networkidle");
  await expect(page.locator(BUSY)).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

/** Opens `screen` and writes its PNG. */
async function capture(page: Page, screen: Screen): Promise<void> {
  await page.goto(screen.path);
  await shoot(page, screen.file);
}

/** Writes the PNG of the settled page as `file`. */
async function shoot(page: Page, file: string): Promise<void> {
  await settle(page);
  // Move the pointer and the focus off the content, so no hover or focus state shows.
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.screenshot({
    path: `${OUT_DIR}${file}`,
    animations: "disabled",
    caret: "hide",
  });
}

/**
 * Registers the reader of {@link GOOD_EXPORT} for the Excel upload in this run's database. The
 * demo readers' serial numbers hold hyphens, which no Gen5 header the parser accepts can carry.
 */
async function registerFixtureReader(): Promise<void> {
  const url = process.env["EDULIMS_E2E_DATABASE_URL"];
  if (!url) throw new Error("EDULIMS_E2E_DATABASE_URL is not set; playwright.config.ts sets it.");
  const db = new Kysely<DB>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: url, max: 1 }) }),
  });
  try {
    await db
      .insertInto("analysers")
      .values({
        model: "BioTek Epoch 2",
        serial_number: defaultSpec().readerSerialNumber,
        location: "Lab A, bench 3",
        route: "excel_upload",
        status: "in_use",
      })
      .onConflict((conflict) => conflict.columns(["model", "serial_number"]).doNothing())
      .execute();
  } finally {
    await db.destroy();
  }
}

/** Signs in as `email` in the light theme and English. */
async function signIn(page: Page, email: string): Promise<void> {
  await setPreferences(page.context(), "light", "en");
  await devLogin(page, email);
}

/** Returns the path of the running demo simulation in the Teacher portal. */
async function runningSimulationPath(page: Page): Promise<string> {
  await page.goto("/teacher/simulations");
  await settle(page);
  const link = page.getByRole("link", { name: RUNNING_SIMULATION, exact: true }).first();
  const href = await link.getAttribute("href");
  if (!href) throw new Error(`The simulations list has no link to "${RUNNING_SIMULATION}".`);
  return href;
}

test.describe("Student portal", () => {
  const screens: readonly Screen[] = [
    { file: "student-overview.png", path: "/student" },
    { file: "student-patients.png", path: "/student/patients" },
    { file: "student-requests.png", path: "/student/requests" },
    { file: "student-tolerances.png", path: "/student/tolerances" },
    { file: "student-results.png", path: "/student/results" },
  ];
  for (const screen of screens) {
    test(screen.file, async ({ page }) => {
      await signIn(page, ACCOUNT.student);
      await capture(page, screen);
    });
  }
});

test.describe("Teacher portal", () => {
  test("teacher-dashboard.png", async ({ page }) => {
    await signIn(page, ACCOUNT.teacher);
    await capture(page, { file: "teacher-dashboard.png", path: "/teacher/dashboard" });
  });

  test("teacher-simulations.png", async ({ page }) => {
    await signIn(page, ACCOUNT.teacher);
    await capture(page, { file: "teacher-simulations.png", path: "/teacher/simulations" });
  });

  test("teacher-simulation.png and teacher-simulation-labs.png", async ({ page }) => {
    await signIn(page, ACCOUNT.teacher);
    const path = await runningSimulationPath(page);
    await capture(page, { file: "teacher-simulation.png", path });
    await capture(page, { file: "teacher-simulation-labs.png", path: `${path}/labs` });
  });
});

test.describe("Admin portal", () => {
  const screens: readonly Screen[] = [
    { file: "admin-overview.png", path: "/admin" },
    { file: "admin-catalogue.png", path: "/admin/catalogue" },
    { file: "admin-simulations.png", path: "/admin/simulations" },
    { file: "admin-users.png", path: "/admin/users" },
    { file: "admin-activity.png", path: "/admin/activity" },
    { file: "admin-system.png", path: "/admin/system" },
  ];
  for (const screen of screens) {
    test(screen.file, async ({ page }) => {
      await signIn(page, ACCOUNT.admin);
      await capture(page, screen);
    });
  }
});

// Last: the upload adds a plate to the demo lab, which the screens above show as seeded.
test.describe("Student portal upload", () => {
  test("student-upload.png", async ({ page }) => {
    await registerFixtureReader();
    await signIn(page, ACCOUNT.student);
    await page.goto("/student/upload");
    await settle(page);
    const upload = page.getByRole("button", { name: "Upload", exact: true });
    await expectHydrated(upload);
    await page.getByLabel("Gen5 export", { exact: true }).setInputFiles(GOOD_EXPORT);
    await upload.click();
    const plate = page.getByRole("table", { name: /Plate read at 450 nm/ });
    await expect(plate).toBeVisible();
    await plate.scrollIntoViewIfNeeded();
    await shoot(page, "student-upload.png");
  });
});
