import { request } from "@playwright/test";
import { BASE_URL, E2E_RESET_TOKEN } from "./env";

// Every run starts from the seed state, even when an already running server is reused.
export default async function globalSetup(): Promise<void> {
  const api = await request.newContext();
  const response = await api.post(`${BASE_URL}/api/demo/reset`, { data: { token: E2E_RESET_TOKEN } });
  if (!response.ok()) {
    throw new Error(
      `POST /api/demo/reset answered ${response.status()}. The test server needs DEMO_MODE=true and DEMO_RESET_TOKEN=${"<E2E_RESET_TOKEN>"}.`,
    );
  }
  await api.dispose();
}
