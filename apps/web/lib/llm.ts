import "server-only";
// The one wrapper for every OpenAI call in the web app.
// It owns the model choice (from env), timeouts, one retry, structured output by JSON
// schema, streamed text with tool calls, token-count logging (never content), the demo
// cache in data/demo/llm-cache, and the redaction of secrets and contact details.
// Every caller passes a deterministic fallback, so a missing key or a failed call never
// breaks a screen. The LLM only words things; verdicts never come from it (rule 3.5.8).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";
import type {
  Response as ModelResponse,
  ResponseCreateParamsNonStreaming,
  ResponseCreateParamsStreaming,
  ResponseInputItem,
  ResponseStreamEvent,
  ResponseUsage,
} from "openai/resources/responses/responses";
import { logger } from "./logger";

export type LlmSource = "llm" | "cache" | "template";
export type ModelTier = "agent" | "fast";

// A versioned prompt. Changing the instructions means bumping the version, which also
// retires every cached answer made with the old wording.
export interface PromptSpec {
  id: string;
  version: string;
  instructions: string;
}

function flag(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return value.toLowerCase() === "true";
}

export const llmSettings = {
  get apiKey(): string {
    return process.env.OPENAI_API_KEY?.trim() ?? "";
  },
  get modelAgent(): string {
    return process.env.OPENAI_MODEL_AGENT?.trim() || "gpt-6-astra";
  },
  get modelFast(): string {
    return process.env.OPENAI_MODEL_FAST?.trim() || "gpt-6-luna";
  },
  // Same default as the engine (llm_cache = True). The demo runs with it on.
  get cacheEnabled(): boolean {
    return flag("LLM_CACHE", true);
  },
  get timeoutMs(): number {
    const seconds = Number(process.env.LLM_TIMEOUT_SECONDS);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 12_000;
  },
  // Tests stay hermetic: under Vitest the shared cache folder is used only when a test
  // points LLM_CACHE_DIR somewhere on purpose.
  get cacheDir(): string | null {
    const configured = process.env.LLM_CACHE_DIR?.trim();
    if (configured) return configured;
    if (process.env.VITEST) return null;
    return path.join(repoRoot(), "data", "demo", "llm-cache");
  },
};

export function modelFor(tier: ModelTier): string {
  return tier === "agent" ? llmSettings.modelAgent : llmSettings.modelFast;
}

function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

// The two calls Burhan makes. A small interface so tests can swap in a fake.
export interface LlmTransport {
  create(
    params: ResponseCreateParamsNonStreaming,
    signal: AbortSignal,
  ): Promise<ModelResponse>;
  stream(
    params: ResponseCreateParamsStreaming,
    signal: AbortSignal,
  ): Promise<AsyncIterable<ResponseStreamEvent>>;
}

let override: LlmTransport | null | undefined;
let shared: { key: string; client: OpenAI } | null = null;

// Tests only: undefined restores the real client, null means "no key".
export function setLlmTransportForTests(
  transport: LlmTransport | null | undefined,
): void {
  override = transport;
}

function transport(): LlmTransport | null {
  if (override !== undefined) return override;
  const key = llmSettings.apiKey;
  if (!key) return null;
  if (!shared || shared.key !== key) {
    // maxRetries 1: the SDK retries once on connection errors, 408, 409, 429, and 5xx.
    shared = {
      key,
      client: new OpenAI({
        apiKey: key,
        timeout: llmSettings.timeoutMs,
        maxRetries: 1,
      }),
    };
  }
  const client = shared.client;
  return {
    create: (params, signal) => client.responses.create(params, { signal }),
    stream: (params, signal) => client.responses.create(params, { signal }),
  };
}

export function llmAvailable(): boolean {
  return transport() !== null;
}

// Redaction. Applied to everything before it is sent.

function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let value = Number(digits[i]);
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}

// Removes secrets a person must never share and that Burhan must never send on:
// card numbers, Emirates ID numbers, one-time codes, CVVs, passwords, API keys, keys.
export function redactSecrets(text: string): string {
  return text
    .replace(
      /-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g,
      "[key removed]",
    )
    .replace(/\b(?:sk|pk|rk|sb)[-_][A-Za-z0-9_-]{16,}\b/g, "[secret removed]")
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
      "[secret removed]",
    )
    .replace(/(?<!\d)784[- ]?\d{4}[- ]?\d{7}[- ]?\d(?!\d)/g, "[ID removed]")
    .replace(/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g, (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 13 && digits.length <= 19 && luhnValid(digits)
        ? "[card number removed]"
        : match;
    })
    .replace(
      /((?:otp|one[- ]time (?:code|password|pin)|verification code|security code|cvv|cvc|pin|رمز التحقق|الرمز السري|رمز الأمان|رمز الامان)\D{0,24}?)\d{3,8}(?!\d)/giu,
      "$1[code removed]",
    )
    .replace(
      /((?:password|passcode|كلمة المرور|كلمه المرور|الرقم السري)\s*(?:is|:|=|هي|هو)\s*)\S{3,}/giu,
      "$1[password removed]",
    );
}

// Removes the person's own contact details ("my number is ...", "email me at ...").
// Numbers and addresses inside a pasted scam message are kept: they are what gets checked.
export function stripContactDetails(text: string): string {
  const contact =
    /((?:my (?:phone|mobile|number|cell|whatsapp|email|e-mail|address)(?: number)?(?: is)?|contact me (?:at|on)|call me (?:at|on)|reach me (?:at|on)|email me (?:at)?|text me (?:at|on)|رقمي(?: هو)?|رقم هاتفي(?: هو)?|جوالي(?: هو)?|بريدي(?: الإلكتروني)?(?: هو)?|ايميلي(?: هو)?|إيميلي(?: هو)?|تواصل(?:وا)? معي على)\s*[:=]?\s*)([+\d][\d\s()-]{6,}\d|[^\s@]+@[^\s@]+\.[^\s@.,;]+)/giu;
  return text.replace(contact, "$1[contact removed]");
}

export function sanitizeText(text: string): string {
  return stripContactDetails(redactSecrets(text));
}

const CONTACT_KEY =
  /^(?:contact(?:_.*)?|reporter(?:_.*)?|email|phone|mobile|recipient(?:_.*)?|tracking_code)$/i;

// Deep copy with contact fields dropped and every string sanitized.
export function stripContactFields<T>(value: T): T {
  if (typeof value === "string") return sanitizeText(value) as T;
  if (Array.isArray(value)) return value.map(stripContactFields) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (CONTACT_KEY.test(key)) continue;
      out[key] = stripContactFields(item);
    }
    return out as T;
  }
  return value;
}

// Copy rule 3.1: no em or en dashes in anything Burhan shows. Built from char codes so
// this file itself stays free of the characters.
const EM_DASH = new RegExp(`\\s*${String.fromCharCode(0x2014)}\\s*`, "g");
const EN_DASH = new RegExp(String.fromCharCode(0x2013), "g");
export function withoutDashes(text: string): string {
  return text.replace(EM_DASH, ", ").replace(EN_DASH, "-");
}

// The demo cache: one JSON file per answer, keyed by SHA-256 of prompt version and input.
// Only the key and the output are written, never the input.

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
}

export function cacheKey(promptVersion: string, input: unknown): string {
  return createHash("sha256")
    .update(`${promptVersion}\n${stableStringify(input)}`)
    .digest("hex");
}

interface CacheEntry {
  key: string;
  prompt_version: string;
  model: string;
  created_at: string;
  output: unknown;
}

export function readCache(key: string): unknown {
  const dir = llmSettings.cacheDir;
  if (!llmSettings.cacheEnabled || !dir || !/^[0-9a-f]{64}$/.test(key))
    return null;
  try {
    const file = path.join(dir, `${key}.json`);
    if (!existsSync(file)) return null;
    const entry = JSON.parse(readFileSync(file, "utf8")) as CacheEntry;
    return entry.key === key ? entry.output : null;
  } catch {
    return null;
  }
}

export function writeCache(
  key: string,
  promptVersion: string,
  model: string,
  output: unknown,
): void {
  const dir = llmSettings.cacheDir;
  if (!llmSettings.cacheEnabled || !dir || !/^[0-9a-f]{64}$/.test(key)) return;
  try {
    mkdirSync(dir, { recursive: true });
    const entry: CacheEntry = {
      key,
      prompt_version: promptVersion,
      model,
      created_at: new Date().toISOString(),
      output,
    };
    writeFileSync(
      path.join(dir, `${key}.json`),
      `${JSON.stringify(entry, null, 2)}\n`,
    );
  } catch (error) {
    // A read-only disk (for example a hosted build) only means no cache.
    logger.warn("llm cache write failed", { error: errorName(error) });
  }
}

function errorName(error: unknown): string {
  if (error instanceof OpenAI.APIError)
    return `${error.name}:${error.status ?? ""}`;
  return error instanceof Error ? error.name : "unknown";
}

function logUsage(
  feature: string,
  model: string,
  promptVersion: string,
  usage: ResponseUsage | null | undefined,
  startedAt: number,
  extra: Record<string, unknown> = {},
) {
  logger.info("llm call", {
    feature,
    model,
    prompt_version: promptVersion,
    input_tokens: usage?.input_tokens ?? null,
    output_tokens: usage?.output_tokens ?? null,
    total_tokens: usage?.total_tokens ?? null,
    ms: Date.now() - startedAt,
    ...extra,
  });
}

// Structured output. The model must answer with JSON matching jsonSchema (strict mode);
// parse() then validates it again with zod, and anything off falls back to the template.

export interface StructuredOptions<T> {
  feature: string;
  prompt: PromptSpec;
  tier: ModelTier;
  // Facts for the model. Contact fields are dropped and strings sanitized before sending.
  input: unknown;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  parse: (value: unknown) => T | null;
  fallback: () => T;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export async function generateStructured<T>(
  options: StructuredOptions<T>,
): Promise<{ value: T; source: LlmSource }> {
  const facts = stripContactFields(options.input);
  const key = cacheKey(options.prompt.version, facts);
  const cached = readCache(key);
  if (cached !== null) {
    const value = options.parse(cached);
    if (value !== null) return { value, source: "cache" };
  }
  const client = transport();
  if (!client) return { value: options.fallback(), source: "template" };

  const model = modelFor(options.tier);
  const startedAt = Date.now();
  try {
    const response = await client.create(
      {
        model,
        instructions: options.prompt.instructions,
        input: JSON.stringify(facts),
        text: {
          format: {
            type: "json_schema",
            name: options.schemaName,
            schema: options.jsonSchema,
            strict: true,
          },
        },
        max_output_tokens: options.maxOutputTokens ?? 1200,
        store: false,
      },
      AbortSignal.timeout(options.timeoutMs ?? llmSettings.timeoutMs),
    );
    logUsage(
      options.feature,
      model,
      options.prompt.version,
      response.usage,
      startedAt,
      { status: response.status ?? null },
    );
    if (response.status === "incomplete")
      throw new Error("incomplete response");
    const value = options.parse(JSON.parse(response.output_text));
    if (value === null) throw new Error("output failed validation");
    writeCache(key, options.prompt.version, model, value);
    return { value, source: "llm" };
  } catch (error) {
    logger.warn("llm fallback", {
      feature: options.feature,
      model,
      error: errorName(error),
      ms: Date.now() - startedAt,
    });
    return { value: options.fallback(), source: "template" };
  }
}

// Streamed text with function tools (Ask Burhan). Tool calls are run on the server and
// their results sent back, for a few rounds, then the model must answer in text.

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  run: (args: unknown) => Promise<unknown>;
}

export interface ToolStreamOptions {
  feature: string;
  prompt: PromptSpec;
  tier: ModelTier;
  input: ResponseInputItem[];
  tools: ToolSpec[];
  maxToolRounds?: number;
  maxOutputTokens?: number;
  // Deadline for the whole answer, tool rounds included.
  deadlineMs?: number;
}

export interface ToolStream {
  model: string;
  first: string;
  rest: AsyncGenerator<string, void, undefined>;
}

// Starts the stream and waits for the first piece of text, so the caller can still pick
// the template if the call fails early. Returns null when no key is set. Throws when the
// call fails before any text arrived.
export async function startToolStream(
  options: ToolStreamOptions,
): Promise<ToolStream | null> {
  const client = transport();
  if (!client) return null;
  const model = modelFor(options.tier);
  const generator = runToolStream(client, model, options);
  const first = await generator.next();
  if (first.done || !first.value) {
    await generator.return(undefined);
    throw new Error("empty answer");
  }
  return { model, first: first.value, rest: generator };
}

async function* runToolStream(
  client: LlmTransport,
  model: string,
  options: ToolStreamOptions,
): AsyncGenerator<string, void, undefined> {
  const signal = AbortSignal.timeout(
    options.deadlineMs ?? llmSettings.timeoutMs * 2,
  );
  const maxRounds = options.maxToolRounds ?? 3;
  const tools = options.tools.map((tool) => ({
    type: "function" as const,
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    strict: true,
  }));
  const input: ResponseInputItem[] = [...options.input];
  const startedAt = Date.now();
  let toolCalls = 0;

  for (let round = 0; round <= maxRounds; round++) {
    const stream = await client.stream(
      {
        model,
        instructions: options.prompt.instructions,
        input,
        tools,
        // The last round must answer in text.
        tool_choice: round === maxRounds ? "none" : "auto",
        max_output_tokens: options.maxOutputTokens ?? 700,
        // Conversations are not stored. Reasoning is carried
        // between tool rounds in encrypted form instead.
        store: false,
        include: ["reasoning.encrypted_content"],
        stream: true,
      },
      signal,
    );
    let completed: ModelResponse | null = null;
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") {
        if (event.delta) yield withoutDashes(event.delta);
      } else if (event.type === "response.completed") {
        completed = event.response;
      } else if (event.type === "response.incomplete") {
        completed = event.response;
      } else if (event.type === "response.failed") {
        throw new Error("response failed");
      } else if (event.type === "error") {
        throw new Error(`stream error ${event.code ?? ""}`);
      }
    }
    if (!completed) throw new Error("stream ended early");
    logUsage(
      options.feature,
      model,
      options.prompt.version,
      completed.usage,
      startedAt,
      { round, tool_calls: toolCalls },
    );

    const calls = completed.output.filter(
      (item) => item.type === "function_call",
    );
    if (calls.length === 0) return;
    input.push(...toResponseInputItems(completed.output));
    for (const call of calls) {
      toolCalls += 1;
      const tool = options.tools.find((item) => item.name === call.name);
      let output: unknown;
      try {
        if (!tool) throw new Error("unknown tool");
        output = await tool.run(JSON.parse(call.arguments || "{}"));
      } catch (error) {
        logger.warn("llm tool failed", {
          feature: options.feature,
          tool: call.name,
          error: errorName(error),
        });
        output = { error: "The tool could not answer. Say you are not sure." };
      }
      input.push({
        type: "function_call_output",
        call_id: call.call_id,
        output: JSON.stringify(stripContactFields(output)),
      });
    }
  }
}
