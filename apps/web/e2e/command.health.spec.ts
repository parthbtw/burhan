import { expect, test } from "@playwright/test";
import { resetDemo } from "./helpers";

// The health panel on Demo controls shows web, engine, data store, seed state, replay and AI
// status from GET /api/health, without any secret.
test("the Demo controls health panel shows every component after a reset", async ({ page, request }) => {
  await resetDemo(request);
  const health = await request.get("/api/health");
  const body = (await health.json()) as { data: Record<string, unknown> };
  expect(JSON.stringify(body)).not.toMatch(/sk-|secret|token/i);
  expect(body.data).toMatchObject({ web: "ok", replay: { hero_ready: true } });

  await page.goto("/command/demo");
  const panel = page.locator(".b-card").filter({ has: page.getByRole("heading", { name: /health/i }) });
  await expect(panel).toBeVisible();
  for (const row of ["Web", "Engine", "Data store", "Seed state", "Investigation replay", "AI model"]) {
    await expect(panel.getByText(row, { exact: true })).toBeVisible();
  }
  // The test server runs with ENGINE_MOCK=true, the in-memory store and no OpenAI key.
  await expect(panel.getByText("Mock responses")).toBeVisible();
  await expect(panel.getByText("In memory, not a database")).toBeVisible();
  await expect(panel.getByText(/BRH-2026-0107 has 40 reports, as after a reset/)).toBeVisible();
  await expect(panel.getByText(/1 recorded investigation, including the hero case/)).toBeVisible();
  await expect(panel.getByText(/No OpenAI key on this server/)).toBeVisible();
});
