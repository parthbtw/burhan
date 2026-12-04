import "server-only";
import type { z } from "zod";
import {
  analyzeMessageRequestSchema,
  analyzeMessageResponseSchema,
  analyzeUrlRequestSchema,
  analyzeUrlResponseSchema,
  clusterRequestSchema,
  clusterResponseSchema,
  engineHealthSchema,
  explainRequestSchema,
  explainResponseSchema,
  investigationEventSchema,
  lookalikesCheckRequestSchema,
  lookalikesCheckResponseSchema,
  lookalikesGenerateRequestSchema,
  lookalikesGenerateResponseSchema,
  scoreRequestSchema,
  scoreResponseSchema,
  type AnalyzeMessageRequest,
  type AnalyzeUrlRequest,
  type ClusterRequest,
  type ExplainRequest,
  type InvestigationEvent,
  type LookalikesCheckRequest,
  type LookalikesGenerateRequest,
  type ScoreRequest,
} from "@/lib/contracts";
import { env } from "@/lib/env";
import mockAnalyzeMessage from "@/lib/contracts/mocks/engine/analyze-message.hero.json";
import mockAnalyzeUrl from "@/lib/contracts/mocks/engine/analyze-url.hero.json";
import mockCluster from "@/lib/contracts/mocks/engine/cluster.hero.json";
import mockExplain from "@/lib/contracts/mocks/engine/explain.hero.json";
import mockHealth from "@/lib/contracts/mocks/engine/health.json";
import mockInvestigation from "@/lib/contracts/mocks/engine/investigate-events.hero.json";
import mockLookalikesCheck from "@/lib/contracts/mocks/engine/lookalikes-check.demo.json";
import mockLookalikesGenerate from "@/lib/contracts/mocks/engine/lookalikes-generate.fujairah.json";
import mockScore from "@/lib/contracts/mocks/engine/score.hero.json";

// Client for the Burhan Engine. With ENGINE_MOCK=true every call returns a fixture
// from lib/contracts/mocks, so UI work does not wait for the engine.

export class EngineUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineUnavailableError";
  }
}

const TIMEOUT_MS = 10_000;

export interface CallOptions {
  // Shorter limit for calls on a citizen's critical path, such as the check.
  timeoutMs?: number;
}

async function call<Req extends z.ZodType, Res extends z.ZodType>(
  path: string,
  requestSchema: Req | null,
  responseSchema: Res,
  body: unknown,
  mock: unknown,
  options: CallOptions = {},
): Promise<z.infer<Res>> {
  const payload = requestSchema ? requestSchema.parse(body) : undefined;
  if (env.engineMock) return responseSchema.parse(mock);

  let response: Response;
  try {
    response = await fetch(`${env.engineUrl}${path}`, {
      method: requestSchema ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        "x-engine-key": env.engineApiKey,
        ...(env.engineBearerToken
          ? { authorization: `Bearer ${env.engineBearerToken}` }
          : {}),
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new EngineUnavailableError("The Burhan Engine could not be reached.");
  }
  if (!response.ok) {
    throw new EngineUnavailableError(
      `The Burhan Engine returned status ${response.status}.`,
    );
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new EngineUnavailableError(
      "The Burhan Engine sent a response that is not JSON.",
    );
  }
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) {
    throw new EngineUnavailableError(
      "The Burhan Engine response did not match the contract.",
    );
  }
  return parsed.data;
}

export const engine = {
  isMock: () => env.engineMock,
  health: () =>
    call("/health", null, engineHealthSchema, undefined, mockHealth),
  analyzeMessage: (body: AnalyzeMessageRequest, options?: CallOptions) =>
    call(
      "/v1/analyze/message",
      analyzeMessageRequestSchema,
      analyzeMessageResponseSchema,
      body,
      mockAnalyzeMessage,
      options,
    ),
  analyzeUrl: (body: AnalyzeUrlRequest, options?: CallOptions) =>
    call(
      "/v1/analyze/url",
      analyzeUrlRequestSchema,
      analyzeUrlResponseSchema,
      body,
      mockAnalyzeUrl,
      options,
    ),
  score: (body: ScoreRequest) =>
    call("/v1/score", scoreRequestSchema, scoreResponseSchema, body, mockScore),
  explain: (body: ExplainRequest) =>
    call(
      "/v1/explain",
      explainRequestSchema,
      explainResponseSchema,
      body,
      mockExplain,
    ),
  cluster: (body: ClusterRequest) =>
    call(
      "/v1/cluster",
      clusterRequestSchema,
      clusterResponseSchema,
      body,
      mockCluster,
    ),
  lookalikesGenerate: (body: LookalikesGenerateRequest) =>
    call(
      "/v1/lookalikes/generate",
      lookalikesGenerateRequestSchema,
      lookalikesGenerateResponseSchema,
      body,
      mockLookalikesGenerate,
    ),
  lookalikesCheck: (body: LookalikesCheckRequest) =>
    call(
      "/v1/lookalikes/check",
      lookalikesCheckRequestSchema,
      lookalikesCheckResponseSchema,
      body,
      mockLookalikesCheck,
    ),
  // Mock investigation events in order. The real SSE proxy arrives with task T4.06.
  mockInvestigationEvents: (): InvestigationEvent[] =>
    investigationEventSchema.array().parse(mockInvestigation),
};
