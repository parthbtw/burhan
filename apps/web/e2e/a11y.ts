import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

// Runs axe (WCAG 2.0 and 2.1, levels A and AA) on the current page and fails with a short,
// readable list of the rules that were broken and where.
export async function expectNoAxeViolations(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = results.violations.map(
    (violation) =>
      `${violation.impact ?? "unknown"} ${violation.id}: ${violation.help} (${violation.nodes
        .slice(0, 3)
        .map((node) => node.target.join(" "))
        .join(" | ")})`,
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}
