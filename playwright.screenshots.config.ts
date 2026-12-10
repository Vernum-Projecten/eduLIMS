// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// `pnpm docs:screenshots` (#458): the screenshots of docs/screens.md, taken from the e2e build on
// a run database with the demo seed, so every image shows invented data only (Q-PRIV-4). The web
// server, the run database and its teardown are the e2e suite's own (playwright.config.ts); only
// the specs and the browser differ. `pnpm test:e2e` never runs these: its testDir is tests/e2e.
import { defineConfig, devices } from "@playwright/test";
import e2e from "./playwright.config.ts";

export default defineConfig({
  ...e2e,
  testDir: "tests/screenshots",
  // One worker in file order: the upload screen adds an upload to the demo lab, and the screens
  // before it show the seed as it is.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  projects: [
    {
      name: "screenshots",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        colorScheme: "light",
        reducedMotion: "reduce",
        locale: "en-US",
        timezoneId: "Europe/Amsterdam",
      },
    },
  ],
});
