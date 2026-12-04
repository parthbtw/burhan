import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const engineMock = vi.hoisted(() => ({
  isMock: vi.fn(() => false),
  lookalikesGenerate: vi.fn(),
  lookalikesCheck: vi.fn(),
}));

vi.mock("@/lib/engine", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/engine")>();
  return { ...original, engine: engineMock };
});

import { POST as scanRoute } from "@/app/api/command/lookalikes/scan/route";
import { GET as listRoute } from "@/app/api/command/lookalikes/route";
import {
  lookalikeScanResponseSchema,
  type LookalikeScanResponse,
  type LookalikesCheckResponse,
} from "@/lib/contracts";
import { EngineUnavailableError } from "@/lib/engine";
import { NEW_TODAY_LOOKALIKE } from "@/lib/demo/fixtures/lookalikes";
import { addNewTodayLookalike } from "@/lib/demo/lookalikes";
import { getStore, resetDemo } from "@/lib/demo/store";
import { DEMO_NOW, apiRequest, readEnvelope } from "./helpers";

type CheckResult = LookalikesCheckResponse["results"][number];

function result(
  candidate: string,
  overrides: Partial<CheckResult> = {},
): CheckResult {
  return {
    candidate,
    registered: false,
    registered_at: null,
    registrar: null,
    has_dns: false,
    has_mx: false,
    has_website: false,
    has_cert: false,
    cert_first_seen_at: null,
    page_title: null,
    risk: "unregistered",
    simulated: false,
    ...overrides,
  };
}

const LIVE_CANDIDATES = [
  { candidate: "fujairah-refund.com", fuzzer: "combosquat", similarity: 0.6 },
  {
    candidate: NEW_TODAY_LOOKALIKE.candidate,
    fuzzer: "combosquat",
    similarity: 0.6,
  },
  { candidate: "fujairah.net", fuzzer: "tld_swap", similarity: 0.83 },
  { candidate: "fujarah.ae", fuzzer: "omission", similarity: 0.91 },
  { candidate: "fujairah.xyz", fuzzer: "tld_swap", similarity: 0.8 },
];

const registeredNet = result("fujairah.net", {
  registered: true,
  registered_at: "2001-03-05T11:40:37Z",
  registrar: "Example Registrar",
  has_dns: true,
  risk: "warning",
});

function liveEngine(results: CheckResult[]) {
  engineMock.isMock.mockReturnValue(false);
  engineMock.lookalikesGenerate.mockResolvedValue({
    official_domain: "fujairah.ae",
    candidates: LIVE_CANDIDATES,
  });
  engineMock.lookalikesCheck.mockImplementation(
    async ({ candidates }: { candidates: string[] }) => ({
      results: candidates.map(
        (name) =>
          results.find((item) => item.candidate === name) ?? result(name),
      ),
    }),
  );
}

async function scan(body?: unknown): Promise<LookalikeScanResponse> {
  const envelope = await readEnvelope<LookalikeScanResponse>(
    await scanRoute(
      apiRequest("/api/command/lookalikes/scan", { method: "POST", body }),
      {},
    ),
  );
  expect(envelope.status).toBe(200);
  return lookalikeScanResponseSchema.parse(envelope.data);
}

const liveRows = () =>
  getStore().lookalikes.filter((row) => row.id.startsWith("la-live-"));
const lookalikeSignals = () =>
  getStore().signals.filter((row) => row.source === "lookalike_watch");

describe("Look-alike Watch scan", () => {
  beforeEach(() => {
    resetDemo(DEMO_NOW);
    vi.clearAllMocks();
  });

  it("keeps the simulated scan when live is not asked for", async () => {
    const before = getStore().lookalikes.length;
    const body = await scan();
    expect(body).toMatchObject({
      simulated: true,
      fallback: null,
      changed: 0,
      scanned: before,
    });
    expect(engineMock.lookalikesGenerate).not.toHaveBeenCalled();
  });

  it("checks fresh candidates live and leaves seeded demo rows alone", async () => {
    liveEngine([registeredNet]);
    const seededRefund = structuredClone(
      getStore().lookalikes.find(
        (row) => row.candidate === "fujairah-refund.com",
      ),
    );
    const signalsBefore = lookalikeSignals().length;

    const body = await scan({ live: true });

    expect(body.simulated).toBe(false);
    expect(body.fallback).toBeNull();
    // Seeded and trigger candidates are never sent to the live check.
    const checked = engineMock.lookalikesCheck.mock.calls.flatMap(
      ([arg]) => arg.candidates,
    );
    expect(checked).toEqual(["fujairah.net", "fujarah.ae", "fujairah.xyz"]);
    expect(liveRows().map((row) => [row.candidate, row.risk])).toEqual([
      ["fujairah.net", "warning"],
      ["fujarah.ae", "unregistered"],
      ["fujairah.xyz", "unregistered"],
    ]);
    expect(body.changed).toBe(3);
    const refund = getStore().lookalikes.find(
      (row) => row.candidate === "fujairah-refund.com",
    );
    expect({ ...refund, last_checked_at: null }).toEqual({
      ...seededRefund,
      last_checked_at: null,
    });

    const net = body.lookalikes.find((row) => row.candidate === "fujairah.net");
    expect(net).toMatchObject({
      live: true,
      registrar: "Example Registrar",
      fuzzer: "tld_swap",
    });
    expect(net?.status_history).toEqual([
      { at: expect.any(String), from: null, to: "warning" },
    ]);
    expect(net?.first_detected_at).toBe(net?.status_history[0].at);
    expect(
      body.lookalikes.find((row) => row.candidate === "fujairah-refund.com")
        ?.live,
    ).toBe(false);
    // A close unregistered name goes on the defensive list.
    expect(
      liveRows().find((row) => row.candidate === "fujarah.ae")?.defensive_flag,
    ).toBe(true);

    // The warning raises one review signal; the wording never calls the domain fake.
    const signals = lookalikeSignals();
    expect(signals).toHaveLength(signalsBefore + 1);
    const signal = signals[signals.length - 1];
    expect(signal.content_redacted).toContain("needs review");
    expect(signal.content_redacted).not.toMatch(/fake|scam/i);
    const indicator = getStore().indicators.find(
      (row) => row.id === signal.indicator_ids[0],
    );
    expect(indicator).toMatchObject({
      value: "fujairah.net",
      status: "unknown",
    });
  });

  it("records status history and raises no second signal when nothing changes", async () => {
    liveEngine([registeredNet]);
    await scan({ live: true });
    const signals = lookalikeSignals().length;

    const again = await scan({ live: true });
    expect(again.changed).toBe(0);
    expect(lookalikeSignals()).toHaveLength(signals);

    liveEngine([{ ...registeredNet, has_dns: true, risk: "watch" }]);
    const later = await scan({ live: true });
    expect(later.changed).toBe(1);
    const net = liveRows().find((row) => row.candidate === "fujairah.net");
    expect(net?.status_history.map((entry) => [entry.from, entry.to])).toEqual([
      [null, "warning"],
      ["warning", "watch"],
    ]);
    expect(lookalikeSignals()).toHaveLength(signals);
  });

  it("falls back to the simulated scan when the engine is mocked", async () => {
    engineMock.isMock.mockReturnValue(true);
    const body = await scan({ live: true });
    expect(body).toMatchObject({
      simulated: true,
      fallback: "engine_unavailable",
    });
    expect(liveRows()).toHaveLength(0);
  });

  it("falls back when the engine is unreachable", async () => {
    engineMock.isMock.mockReturnValue(false);
    engineMock.lookalikesGenerate.mockRejectedValue(
      new EngineUnavailableError("down"),
    );
    const body = await scan({ live: true });
    expect(body).toMatchObject({
      simulated: true,
      fallback: "engine_unavailable",
    });
    expect(liveRows()).toHaveLength(0);
  });

  it("falls back when the engine's live lookups are off", async () => {
    liveEngine([result("fujairah.net", { simulated: true })]);
    const body = await scan({ live: true });
    expect(body).toMatchObject({
      simulated: true,
      fallback: "live_lookups_off",
    });
    expect(liveRows()).toHaveLength(0);
  });

  it("keeps the new today trigger working after a live scan", async () => {
    liveEngine([registeredNet]);
    await scan({ live: true });
    const { created } = addNewTodayLookalike(DEMO_NOW);
    expect(created).toBe(true);
  });

  it("rejects a body that is not valid", async () => {
    const response = await scanRoute(
      apiRequest("/api/command/lookalikes/scan", {
        method: "POST",
        body: { live: "yes" },
      }),
      {},
    );
    expect((await readEnvelope(response)).error?.code).toBe("VALIDATION_ERROR");
  });

  it("lists live rows with the live flag", async () => {
    liveEngine([registeredNet]);
    await scan({ live: true });
    const listed = await readEnvelope<{
      lookalikes: Array<{ candidate: string; live: boolean }>;
    }>(await listRoute(apiRequest("/api/command/lookalikes"), {}));
    const flags = new Map(
      listed.data?.lookalikes.map((row) => [row.candidate, row.live]),
    );
    expect(flags.get("fujairah.net")).toBe(true);
    expect(flags.get("fujairah-refund.com")).toBe(false);
  });
});
