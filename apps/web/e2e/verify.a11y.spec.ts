import { expect, test } from "@playwright/test";
import { expectNoAxeViolations } from "./a11y";
import { HERO_SMS } from "./helpers";

// Accessibility checks on the main Verify screens at phone size.
const SCREENS = ["/verify", "/verify/check", "/verify/seal", "/verify/recover", "/verify/directory", "/verify/ask"];

for (const path of SCREENS) {
  test(`axe: ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    await expectNoAxeViolations(page, path);
  });
}

test("axe: the Confirmed fake result", async ({ page }) => {
  await page.goto("/verify");
  await page.getByRole("textbox", { name: "Check a message or link" }).fill(HERO_SMS);
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Confirmed fake" })).toBeVisible({ timeout: 20_000 });
  await expectNoAxeViolations(page, "/verify/result");
});
