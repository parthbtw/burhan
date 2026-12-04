import "server-only";
// Settings the demo backend reads from the environment. Secrets stay on the server.

function numberFrom(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export const demoConfig = {
  get demoMode(): boolean {
    const value = process.env.DEMO_MODE;
    return value === undefined || value === ""
      ? true
      : value.toLowerCase() === "true";
  },
  // Replay timings are multiplied by this number: 1.0 is the recorded speed, 0.1 is ten times faster.
  get replaySpeed(): number {
    return numberFrom("REPLAY_SPEED", 1);
  },
  get resetToken(): string {
    return process.env.DEMO_RESET_TOKEN ?? "";
  },
  get sealRecipientPepper(): string {
    return process.env.SEAL_RECIPIENT_PEPPER ?? "";
  },
  get llmConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY);
  },
};
