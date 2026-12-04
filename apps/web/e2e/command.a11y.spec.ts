import { expect, test } from "@playwright/test";
import { expectNoAxeViolations } from "./a11y";
import { HERO_REF } from "./helpers";

// Accessibility checks on the main Command screens at 1440x900.
const SCREENS = [
  "/command",
  "/command/inbox",
  "/command/cases",
  `/command/cases/${HERO_REF}`,
  `/command/cases/${HERO_REF}/investigation`,
  `/command/cases/${HERO_REF}/evidence`,
  `/command/cases/${HERO_REF}/takedowns`,
  "/command/takedowns",
  "/command/lookalikes",
  "/command/alerts",
  "/command/seals",
  "/command/data",
  "/command/demo",
];

// Known product defects found by this check on 10 Nov 2026 and reported to the orchestrator.
// test.fail keeps the full axe check running: it passes while the defect is there and turns
// red as soon as the screen is fixed, so the entry must then be removed.
const KNOWN_ISSUES: Record<string, string> = {
  "/command/inbox": "link-in-text-block: the case link in the inbox table relies on colour alone",
  "/command/cases": "link-in-text-block: the link in the muted footer line relies on colour alone",
  "/command/data": "link-in-text-block: the Registry link in the small note relies on colour alone",
};

for (const path of SCREENS) {
  test(`axe: ${path}`, async ({ page }) => {
    test.fail(path in KNOWN_ISSUES, KNOWN_ISSUES[path]);
    await page.goto(path);
    // Command has no main landmark (reported as an open issue), so wait for the page title.
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // Let client data load so the scan sees the filled screen, not the skeleton.
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await expectNoAxeViolations(page, path);
  });
}
