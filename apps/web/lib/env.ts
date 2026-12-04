import "server-only";

// Server-side settings read from the environment. Secrets never leave the server.
function flag(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return value.toLowerCase() === "true";
}

export const env = {
  get engineUrl() {
    return process.env.ENGINE_URL ?? "http://localhost:8000";
  },
  get engineApiKey() {
    return process.env.ENGINE_API_KEY ?? "";
  },
  // A private Hugging Face Space only answers requests that carry a Hugging Face token.
  get engineBearerToken() {
    return process.env.ENGINE_BEARER_TOKEN?.trim() ?? "";
  },
  // Defaults to true so the app runs before the engine exists.
  get engineMock() {
    return flag("ENGINE_MOCK", true);
  },
  get demoMode() {
    return flag("DEMO_MODE", true);
  },
};
