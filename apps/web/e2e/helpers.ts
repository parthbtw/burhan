import { devices, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { BASE_URL, E2E_RESET_TOKEN } from "./env";

// The hero scam SMS and the seal texts, exactly as docs/design/DEMO_FACTS.md writes them.
export const HERO_SMS =
  "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours or it will be cancelled: https://fujairah-refund.com/claim";
export const SEALED_SMS =
  "Fujairah Finance Department: Your trade licence fee of AED 1,200 is due on 30 Nov 2026. Pay only through fujairah.ae. Burhan code: 7K4Q-2M9X";
export const COPY_ATTACK_SMS = `${HERO_SMS} Burhan code: 7K4Q-2M9X`;
export const HERO_REF = "BRH-2026-0107";

// Restores the seed state of the in-memory store on the test server.
export async function resetDemo(request: APIRequestContext): Promise<void> {
  const response = await request.post(`${BASE_URL}/api/demo/reset`, { data: { token: E2E_RESET_TOKEN } });
  expect(response.ok(), `demo reset answered ${response.status()}`).toBeTruthy();
}

// Verify runs at phone size, Command at laptop size.
export async function phoneContext(browser: Browser): Promise<BrowserContext> {
  const { defaultBrowserType: _ignored, ...phone } = devices["iPhone 13"];
  void _ignored;
  return browser.newContext({ ...phone, baseURL: BASE_URL, locale: "en-US", timezoneId: "Asia/Dubai" });
}

export async function desktopContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    baseURL: BASE_URL,
    locale: "en-US",
    timezoneId: "Asia/Dubai",
  });
}

// Plays the investigation replay ten times faster than recorded. The UI sends its own
// replay_speed from Demo controls; this rewrites only that number, the stream stays real.
export async function fastReplay(page: Page): Promise<void> {
  await page.route("**/api/command/investigations", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const body = JSON.parse(request.postData() ?? "{}") as Record<string, unknown>;
    await route.continue({ postData: JSON.stringify({ ...body, replay_speed: 0.1 }) });
  });
}

// Switches the View as persona through the switcher in the Command top bar.
export async function viewAs(page: Page, persona: RegExp): Promise<void> {
  await page.getByRole("button", { name: /View as:/ }).click();
  await page.getByRole("menuitemradio", { name: persona }).click();
  await expect(page.getByRole("button", { name: /View as:/ })).toContainText(persona);
}

export async function apiData<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(`${BASE_URL}${path}`);
  expect(response.ok(), `${path} answered ${response.status()}`).toBeTruthy();
  return ((await response.json()) as { data: T }).data;
}
