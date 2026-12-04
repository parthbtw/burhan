// Settings shared by the Playwright config and the tests.
export const PORT = Number(process.env.E2E_PORT ?? 3100);
export const BASE_URL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
// A local-only token for POST /api/demo/reset on the test server. It protects nothing real.
export const E2E_RESET_TOKEN = process.env.E2E_RESET_TOKEN ?? "e2e-local-reset-token";
