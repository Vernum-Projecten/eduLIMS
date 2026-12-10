// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The teacher dashboard (D11, D13, G-01, G-03, #271, #386): the running simulation's board in
// the leaderboard order and by lab name, a cell's details on focus, a release that arrives
// without a reload and keeps focus, the empty state, the error state, and a student kept out.
// Axe in light, dark and Dutch, and reflow at 320 px. Every name and value is invented
// (Q-PRIV-4).
import { randomBytes } from "node:crypto";
import { expect, type Page, type Route, test } from "@playwright/test";
import { axe, dutch } from "./admin-users-helpers";
import {
  type DashboardWorld,
  overtakeWithSecond,
  releaseOpenCell,
  seedDashboard,
} from "./dashboard-seed";
import { devLogin, expectHydrated } from "./fixtures";
import { appUrl } from "./run-env";
import { finishRunningSimulations } from "./running-simulation";

const TEACHER = "teacher@example.test";

function suffix(): string {
  return randomBytes(3).toString("hex").toUpperCase();
}

function board(page: Page, world: DashboardWorld) {
  return page.getByRole("region", { name: `Board of ${world.simulation}` });
}

/** The lab names of the board's rows, top to bottom. */
async function rowOrder(page: Page, world: DashboardWorld): Promise<string[]> {
  const headers = board(page, world).getByRole("rowheader");
  return (await headers.allInnerTexts()).map((text) => text.trim());
}

async function openDashboard(page: Page): Promise<void> {
  await page.goto("/teacher/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
}

test.afterEach(async () => {
  await finishRunningSimulations();
});

test("a teacher follows the running simulation on one board, by the keyboard (D11, G-01, G-03)", async ({
  page,
}) => {
  // Two refreshes of up to DASHBOARD_REFETCH_MS (15 s) each, on top of the journey itself.
  test.setTimeout(90_000);
  const world = await seedDashboard(suffix());
  await devLogin(page, TEACHER);
  await openDashboard(page);
  await expect(page.getByText(`${world.simulation}, running since`)).toBeVisible();
  await expect(page.getByText(/^Last updated /)).toBeVisible();

  // The leaderboard order: most green first; the position is a header-labelled column.
  expect(await rowOrder(page, world)).toEqual([world.first, world.second]);
  const region = board(page, world);
  await expect(region.getByRole("columnheader", { name: "Median turnaround" })).toBeVisible();

  // Each cell is named "lab, sample, test: value, status", with an icon and text beside it.
  const green = region.getByRole("button", {
    name: `${world.first}, ${world.samples[0]}, ${world.test}: 10.4 mmol/L, Green`,
  });
  const red = region.getByRole("button", {
    name: `${world.second}, ${world.samples[0]}, ${world.test}: 12 mmol/L, Red`,
  });
  const open = region.getByRole("button", {
    name: new RegExp(`^${world.first}, ${world.samples[1]}, ${world.test}: Open, `),
  });
  await expect(green).toBeVisible();
  await expect(red).toBeVisible();
  await expect(open).toBeVisible();
  await expect(
    region.getByRole("button", {
      name: `${world.second}, ${world.samples[1]}, ${world.test}: Not requested`,
    }),
  ).toBeVisible();

  // A visible legend names each colour in words (WCAG 1.4.1).
  await expect(page.getByRole("list", { name: "What the colours mean" })).toContainText(
    "Red: beyond the red limit",
  );

  // Tab goes from the sort toggle into the region, then to the first cell; Enter opens its
  // details, Escape closes them and returns focus to the cell.
  await expectHydrated(green);
  const leaderboard = page.getByRole("radio", { name: "Leaderboard" });
  await leaderboard.focus();
  await page.keyboard.press("Tab");
  await expect(region).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(green).toBeFocused();
  await page.keyboard.press("Enter");
  const details = page.getByRole("dialog");
  await expect(details).toContainText("Correct value");
  await expect(details).toContainText("10 mmol/L");
  await axe(page);
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(green).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(open).toBeFocused();
  await releaseOpenCell(world);
  const releasedName = `${world.first}, ${world.samples[1]}, ${world.test}: 10.8 mmol/L, Yellow`;
  await expect(region.getByRole("button", { name: releasedName })).toBeFocused({
    timeout: 25_000,
  });
  await expect(page.getByRole("status").filter({ hasText: "Results released since" })).toHaveText(
    "Results released since the last update: 1.",
  );

  // The toggle sorts by lab name and keeps each lab's leaderboard position; Space chooses.
  await page.getByRole("radio", { name: "Lab name" }).click();
  await expect(page).toHaveURL(/sort=name/);
  await expect.poll(() => rowOrder(page, world)).toEqual([world.second, world.first]);
  await expect(region.getByRole("row").nth(1).getByRole("cell").first()).toContainText(
    "Position 2",
  );
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("radio", { name: "Leaderboard" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page).not.toHaveURL(/sort=name/);
  await expect.poll(() => rowOrder(page, world)).toEqual([world.first, world.second]);

  // A refresh that reorders the rows and fills the focused cell keeps focus on it (WCAG 2.4.3).
  await region
    .getByRole("button", {
      name: `${world.second}, ${world.samples[1]}, ${world.test}: Not requested`,
    })
    .focus();
  await overtakeWithSecond(world);
  await expect
    .poll(() => rowOrder(page, world), { timeout: 25_000 })
    .toEqual([world.second, world.first]);
  await expect(
    region.getByRole("button", {
      name: `${world.second}, ${world.samples[1]}, ${world.test}: 10 mmol/L, Green`,
    }),
  ).toBeFocused();
});

test("the board reflows at 320 px and passes axe in light, dark and Dutch (WCAG 1.4.10)", async ({
  page,
}) => {
  const world = await seedDashboard(suffix());
  await devLogin(page, TEACHER);
  await page.setViewportSize({ width: 320, height: 720 });
  await openDashboard(page);
  const region = board(page, world);
  await expect(region).toBeVisible();
  const scrolls = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(scrolls).toBe(false);
  await axe(page);

  // The last cell of the first row, reached by Tab, sits wholly inside the region and clear of
  // the sticky lab column.
  const last = region.getByRole("button", {
    name: `${world.first}, ${world.samples[2]}, ${world.test}: Not requested`,
  });
  await expectHydrated(last);
  await region.focus();
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("Tab");
  await expect(last).toBeFocused();
  const box = await last.boundingBox();
  const area = await region.boundingBox();
  const lab = await region.getByRole("rowheader", { name: world.first }).boundingBox();
  if (!box || !area || !lab) throw new Error("no layout box");
  expect(box.x).toBeGreaterThanOrEqual(lab.x + lab.width - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width + 1);
  expect(box.y).toBeGreaterThanOrEqual(area.y - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height + 1);
  for (const [theme, locale] of [
    ["dark", "en"],
    ["light", "nl"],
    ["dark", "nl"],
  ] as const) {
    await page.context().addCookies([
      { name: "EDULIMS_THEME", value: theme, url: appUrl() },
      { name: "EDULIMS_LOCALE", value: locale, url: appUrl() },
    ]);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const name = locale === "nl" ? dutch("nav_dashboard") : "Dashboard";
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await axe(page);
  }
});

test("with no simulation running the dashboard says so and links to the simulations (#386)", async ({
  page,
}) => {
  await finishRunningSimulations();
  await devLogin(page, TEACHER);
  await openDashboard(page);
  await expect(
    page.getByRole("heading", { level: 2, name: "No simulation is running" }),
  ).toBeVisible();
  await axe(page);
  await page.getByRole("link", { name: "Open your simulations" }).click();
  await expect(page).toHaveURL(/\/teacher\/simulations$/);
});

test("the dashboard shows its error state and the retry recovers", async ({ page }) => {
  const world = await seedDashboard(suffix());
  await devLogin(page, TEACHER);
  await expect(page).toHaveURL(/\/teacher$/);
  const pattern = "**/_serverFn/**";
  const handler = async (route: Route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.text();
    return body.includes(world.simulation)
      ? route.fulfill({ status: 500, body: "forced failure" })
      : route.fulfill({ response, body });
  };
  await page.route(pattern, handler);
  const link = page.getByRole("link", { name: "Dashboard" }).first();
  await expectHydrated(link);
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeVisible();
  await page.unroute(pattern, handler);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(board(page, world)).toBeVisible();
});

test("a student does not reach the dashboard (D11, Q-SIM-1)", async ({ page }) => {
  const world = await seedDashboard(suffix());
  await devLogin(page, "student@example.test");
  await page.goto("/teacher/dashboard");
  await expect(page.getByText(world.simulation)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toHaveCount(0);
});
