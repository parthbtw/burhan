import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, E2E_RESET_TOKEN, PORT } from "./e2e/env";

// End to end tests for the 3-minute demo path.
// The web app runs on its own port with the in-memory demo store, so a run never touches
// Supabase, OpenAI, or the dev server on port 3000. Every run starts from a reset.

const phone = devices["iPhone 13"];

export default defineConfig({
  testDir: "./e2e",
  // One shared demo store: the demo path steps run in order, one at a time.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  // Traces and screenshots go under node_modules: next dev watches the app folder, and new
  // files there made the dev server reload the page in the middle of a test.
  outputDir: process.env.E2E_OUTPUT_DIR ?? "node_modules/.cache/e2e-results",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "en-US",
    timezoneId: "Asia/Dubai",
  },
  projects: [
    {
      // Verify is a phone app: iPhone 13 size and touch, rendered by Chromium.
      name: "verify-mobile",
      testMatch: /verify\..*\.spec\.ts/,
      use: {
        ...phone,
        defaultBrowserType: "chromium",
      },
    },
    {
      name: "command-desktop",
      testMatch: /command\..*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      // The demo path crosses both apps. It opens a phone context for Verify steps and a
      // 1440x900 context for Command steps (see e2e/helpers.ts).
      name: "demo-path",
      testMatch: /demo-path\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    // A production build by default: next dev recompiles on first visit and reloads open
    // pages, which broke tests at random on a cold server. E2E_DEV=1 runs next dev instead.
    command: process.env.E2E_DEV
      ? `pnpm exec next dev -p ${PORT}`
      : `pnpm exec next build && pnpm exec next start -p ${PORT}`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      DATA_BACKEND: "memory",
      DEMO_MODE: "true",
      DEMO_RESET_TOKEN: E2E_RESET_TOKEN,
      // Ten times faster than the recorded replay keeps the investigation step short.
      REPLAY_SPEED: "0.1",
      ENGINE_MOCK: "true",
      // Templates and the demo cache only: no network calls to OpenAI during the run.
      OPENAI_API_KEY: "",
    },
  },
});
