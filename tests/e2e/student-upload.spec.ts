// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The Gen5 upload screen of the Student portal (S4, #157): a good and a bad export, each by the
// file input and by a drop on the area; the plate as a table with row and column headers; a well
// linked to the team's sample with the result the team calculated; the errors listed with the
// well and a fix, focused; and the axe scan in light, dark and nl. Everything is invented
// (Q-PRIV-4).
import { randomBytes, randomInt } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { formatLabNumber, withCheckDigit } from "../../src/lib/lab-number.ts";
import type { DB } from "../../src/server/db/schema.gen.ts";
import { BAD_FILES } from "../fixtures/gen5/bad-files.ts";
import { gradientFixture } from "../fixtures/gen5/xlsx-builder.ts";
import { copyAccount, type TestAccount } from "./accounts";
import { axe } from "./admin-users-helpers";
import { devLogin, expectHydrated } from "./fixtures";
import { inEachLook, OTHER_LOOKS } from "./looks";
import { finishRunning, keepRunning } from "./running-simulation";

/** The serial number in the header of the invented export (`defaultSpec`). */
const READER_SERIAL = "EX000001";

const suffix = randomBytes(3).toString("hex");
const SAMPLE_NUMBER = `U-${suffix}`;
const TEST_NAME = `Phosphate ${suffix}`;
const LAB_NUMBER = withCheckDigit(String(randomInt(100_000_000, 1_000_000_000)));

// NOTE: #386; one running simulation at a time, so the journeys share one world in order.
test.describe.configure({ mode: "serial" });

let student: TestAccount;
let simulationId = "";

function database(): Kysely<DB> {
  const url = process.env["EDULIMS_E2E_DATABASE_URL"];
  if (!url) throw new Error("EDULIMS_E2E_DATABASE_URL is not set; playwright.config.ts sets it.");
  return new Kysely<DB>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: url, max: 1 }) }),
  });
}

/** A bad file of the contract by the kind of its first error. */
function badFile(kind: string): { name: string; bytes: Uint8Array } {
  const file = BAD_FILES.find((bad) => bad.firstError.kind === kind);
  if (!file) throw new Error(`no bad Gen5 file of kind ${kind}`);
  return { name: file.fileName, bytes: file.bytes() };
}

/** Drops a file with `name` and `bytes` on the upload's drop area, as a pointer user would. */
async function dropFile(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  const area = page.getByTestId("gen5-drop-area");
  const transfer = await page.evaluateHandle(
    ({ fileName, data }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(data)], fileName));
      return dt;
    },
    { fileName: name, data: [...bytes] },
  );
  await area.dispatchEvent("dragover", { dataTransfer: transfer });
  await area.dispatchEvent("drop", { dataTransfer: transfer });
  await expect(page.getByText(`Chosen file: ${name}`)).toBeVisible();
}

/** Opens the upload page and waits until its form reacts. */
async function openUpload(page: Page): Promise<void> {
  await devLogin(page, student.email);
  await page.goto("/student/upload");
  await expect(page.getByRole("heading", { level: 1, name: "Upload" })).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Upload", exact: true }));
}

/** Sends the chosen file with the keyboard: Enter on the focused upload button. */
async function submitWithKeyboard(page: Page): Promise<void> {
  const button = page.getByRole("button", { name: "Upload", exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
}

/** Checks the plate table and links well A1 to the seeded sample with a result. */
async function linkA1(page: Page): Promise<void> {
  await expect(page.getByRole("status").filter({ hasText: "is uploaded" })).toBeVisible();
  const plate = page.getByRole("table", { name: /Plate read at 450 nm/ });
  await expect(plate.getByRole("columnheader")).toHaveCount(13);
  await expect(plate.getByRole("rowheader")).toHaveCount(8);
  await expect(
    page.getByRole("heading", { level: 2, name: "Link the wells to your samples" }),
  ).toBeFocused();
  await page.getByLabel("Sample in well A1", { exact: true }).selectOption({
    label: `${SAMPLE_NUMBER} (lab number ${formatLabNumber(LAB_NUMBER)})`,
  });
  const result = page.getByLabel(`${TEST_NAME} of sample ${SAMPLE_NUMBER}`);
  await expect(result).toBeVisible();
  await expect(page.getByText("In mmol/L. Wells: A1.")).toBeVisible();
  await expect(page.getByText("Links and results are final")).toBeVisible();
  await result.fill("1.25");
  await axe(page);
  await page.getByRole("button", { name: "Save links and results" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "The links are saved: 1 wells linked and 1 results saved." }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "This upload is linked" }),
  ).toBeVisible();
}

test.beforeAll(async () => {
  student = await copyAccount("student@example.test", "upload-screen-student");
  const db = database();
  try {
    await db.transaction().execute(async (trx) => {
      const teacher = await trx
        .selectFrom("user")
        .select("id")
        .where("email", "=", "teacher@example.test")
        .executeTakeFirstOrThrow();
      // NOTE: #386; one simulation runs at a time, so an earlier journey's one is finished.
      await finishRunning(trx);
      const simulation = await trx
        .insertInto("simulations")
        .values({
          name: `Upload screen ${suffix}`,
          created_by: teacher.id,
          state: "running",
          started_at: sql<Date>`now()`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      simulationId = simulation.id;
      const lab = await trx
        .insertInto("labs")
        .values({ simulation_id: simulationId, name: `Plate Pipettes ${suffix}` })
        .returning("id")
        .executeTakeFirstOrThrow();
      await trx
        .insertInto("lab_members")
        .values({
          simulation_id: simulationId,
          lab_id: lab.id,
          user_id: student.id,
          joined_via: "email",
        })
        .execute();
      const catalogueTest = await trx
        .insertInto("catalogue_tests")
        .values({
          name: TEST_NAME,
          unit: "mmol/L",
          material: "serum",
          source: "epoch_upload",
          epoch_calculated_by: "team",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      const request = await trx
        .insertInto("requests")
        .values({
          simulation_id: simulationId,
          lab_id: lab.id,
          kind: "control",
          requester: "Dr. Invented",
          created_by: student.id,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await trx
        .insertInto("request_tests")
        .values({ request_id: request.id, test_id: catalogueTest.id })
        .execute();
      await trx
        .insertInto("samples")
        .values({
          simulation_id: simulationId,
          lab_id: lab.id,
          request_id: request.id,
          sample_number: SAMPLE_NUMBER,
          material: "serum",
          lab_number: LAB_NUMBER,
          created_by: student.id,
        })
        .execute();
      await trx
        .insertInto("analysers")
        .values({
          model: "Epoch 2",
          serial_number: READER_SERIAL,
          location: "Practice lab (invented)",
          route: "excel_upload",
        })
        .onConflict((conflict) => conflict.columns(["model", "serial_number"]).doNothing())
        .execute();
    });
  } finally {
    await db.destroy();
  }
});

// NOTE: #386; a journey of another file may have finished this one's simulation in between.
test.beforeEach(async () => {
  await keepRunning(simulationId);
});

test("the upload page is axe-clean in light, dark and nl, and states the type and size (S4)", async ({
  page,
}) => {
  await openUpload(page);
  const input = page.getByLabel("Gen5 export", { exact: true });
  await expect(input).toHaveAttribute("accept", ".xlsx");
  await expect(
    page.getByText("An Excel file (.xlsx) exported from Gen5, at most 5 MB."),
  ).toBeVisible();
  await axe(page);
  for (const look of OTHER_LOOKS) {
    // NOTE: #386; a journey of another file may finish this simulation between two looks.
    await keepRunning(simulationId);
    await inEachLook(page, [look], async (locale) => {
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: locale === "nl" ? "Upload de export" : "Upload the export",
        }),
      ).toBeVisible();
    });
  }
});

test("a good export by the file input, linked with the keyboard (S4)", async ({ page }) => {
  await openUpload(page);
  await page.getByLabel("Gen5 export", { exact: true }).setInputFiles({
    name: "plate.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(gradientFixture()),
  });
  await submitWithKeyboard(page);
  await linkA1(page);
});

test("a good export by a drop on the area (S4)", async ({ page }) => {
  await openUpload(page);
  await dropFile(page, "plate.xlsx", gradientFixture());
  await submitWithKeyboard(page);
  await linkA1(page);
});

test("a bad export by a drop lists the well and a fix, focused (S4, WCAG 3.3.1)", async ({
  page,
}) => {
  await openUpload(page);
  const bad = badFile("well_not_a_number");
  await dropFile(page, bad.name, bad.bytes);
  await submitWithKeyboard(page);
  await expect(
    page.getByRole("status").filter({ hasText: `${bad.name} was not uploaded.` }),
  ).toBeVisible();
  const summary = page.getByRole("alert").filter({ hasText: "The file was not uploaded" });
  await expect(summary).toBeFocused();
  await expect(summary).toContainText("Well H12 (cell N32)");
  await expect(summary).toContainText("Read the plate again and upload the new export.");
  await axe(page);
});

test("a bad export by the file input lists what to do (S4)", async ({ page }) => {
  await openUpload(page);
  const bad = badFile("not_a_zip");
  await page.getByLabel("Gen5 export", { exact: true }).setInputFiles({
    name: bad.name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(bad.bytes),
  });
  await submitWithKeyboard(page);
  const summary = page.getByRole("alert").filter({ hasText: "The file was not uploaded" });
  await expect(summary).toBeFocused();
  await expect(summary).toContainText("Export the plate from Gen5 again as .xlsx");
});
