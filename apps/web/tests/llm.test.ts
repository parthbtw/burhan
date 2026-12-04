import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { AskRequest } from "@/lib/contracts";
import { answerAsk } from "@/lib/demo/ask";
import { saveAlertDraft } from "@/lib/demo/alerts";
import { explainReasons } from "@/lib/demo/explain";
import { HERO_SMS_EN } from "@/lib/demo/fixtures/scenario";
import { resetDemo } from "@/lib/demo/store";
import { draftWarning, type WarningFacts } from "@/lib/demo/warning-draft";
import {
  cacheKey,
  generateStructured,
  sanitizeText,
  setLlmTransportForTests,
  stripContactFields,
  writeCache,
  type LlmTransport,
  type PromptSpec,
} from "@/lib/llm";
import { ASK_PROMPT } from "@/lib/prompts/ask";
import { analyst } from "./helpers";

// No test here touches the network: every call goes to a fake transport.

type CreateParams = Parameters<LlmTransport["create"]>[0];
type StreamParams = Parameters<LlmTransport["stream"]>[0];

function fakeTransport(options: {
  json?: unknown | (() => unknown);
  rounds?: Array<Array<Record<string, unknown>>>;
}) {
  const created: CreateParams[] = [];
  const streamed: StreamParams[] = [];
  let round = 0;
  const transport: LlmTransport = {
    async create(params) {
      created.push(structuredClone(params));
      const value =
        typeof options.json === "function"
          ? (options.json as () => unknown)()
          : options.json;
      return {
        status: "completed",
        output_text: typeof value === "string" ? value : JSON.stringify(value),
        usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
      } as unknown as Awaited<ReturnType<LlmTransport["create"]>>;
    },
    async stream(params) {
      streamed.push(structuredClone(params));
      const events = options.rounds?.[round] ?? [];
      round += 1;
      return (async function* () {
        for (const event of events) yield event;
      })() as unknown as Awaited<ReturnType<LlmTransport["stream"]>>;
    },
  };
  return { transport, created, streamed };
}

function textRound(...pieces: string[]) {
  return [
    ...pieces.map((delta) => ({ type: "response.output_text.delta", delta })),
    {
      type: "response.completed",
      response: {
        output: [
          {
            type: "message",
            id: "msg_1",
            role: "assistant",
            status: "completed",
            content: [
              { type: "output_text", text: pieces.join(""), annotations: [] },
            ],
          },
        ],
        usage: { input_tokens: 5, output_tokens: 5, total_tokens: 10 },
      },
    },
  ];
}

function toolRound(name: string, args: Record<string, unknown>) {
  return [
    {
      type: "response.completed",
      response: {
        output: [
          {
            type: "function_call",
            id: "fc_1",
            call_id: "call_1",
            name,
            arguments: JSON.stringify(args),
            status: "completed",
          },
        ],
        usage: { input_tokens: 5, output_tokens: 5, total_tokens: 10 },
      },
    },
  ];
}

async function readAll(stream: AsyncIterable<string> | undefined) {
  let text = "";
  if (stream) for await (const piece of stream) text += piece;
  return text;
}

const ask = (content: string, extra: Partial<AskRequest> = {}): AskRequest => ({
  messages: [{ role: "user", content }],
  ...extra,
});

const PROMPT: PromptSpec = {
  id: "test",
  version: "test-v1",
  instructions: "Test.",
};

let cacheDir: string;

beforeEach(() => {
  resetDemo();
  cacheDir = mkdtempSync(path.join(tmpdir(), "burhan-llm-"));
  vi.stubEnv("LLM_CACHE_DIR", cacheDir);
  vi.stubEnv("LLM_CACHE", "true");
  vi.stubEnv("OPENAI_API_KEY", "");
});

afterEach(() => {
  setLlmTransportForTests(undefined);
  vi.unstubAllEnvs();
  rmSync(cacheDir, { recursive: true, force: true });
});

describe("fallback without a key", () => {
  it("uses the template for structured output", async () => {
    const result = await generateStructured({
      feature: "test",
      prompt: PROMPT,
      tier: "fast",
      input: { a: 1 },
      schemaName: "x",
      jsonSchema: {},
      parse: () => ({ from: "model" }),
      fallback: () => ({ from: "template" }),
    });
    expect(result).toEqual({ value: { from: "template" }, source: "template" });
  });

  it("answers Ask Burhan from the template", async () => {
    const answer = await answerAsk(ask(`Is this real? ${HERO_SMS_EN}`), {
      useLocalAnalyzer: true,
    });
    expect(answer.source).toBe("template");
    expect(answer.stream).toBeUndefined();
    expect(answer.text).toContain("Confirmed fake");
  });

  it("drafts a warning from the template with ai_generated false", async () => {
    const record = await saveAlertDraft({ case_id: "case-0097" }, analyst);
    expect(record.ai_generated).toBe(false);
    expect(record.title.en).toContain("Scam warning");
  });
});

describe("demo cache", () => {
  it("returns a cached structured answer without calling the model", async () => {
    const fake = fakeTransport({ json: { from: "model" } });
    setLlmTransportForTests(fake.transport);
    writeCache(cacheKey("test-v1", { a: 1 }), "test-v1", "m", {
      from: "cache",
    });
    const result = await generateStructured({
      feature: "test",
      prompt: PROMPT,
      tier: "fast",
      input: { a: 1 },
      schemaName: "x",
      jsonSchema: {},
      parse: (value) => value as { from: string },
      fallback: () => ({ from: "template" }),
    });
    expect(result).toEqual({ value: { from: "cache" }, source: "cache" });
    expect(fake.created).toHaveLength(0);
  });

  it("writes a live answer to the cache and serves it next time", async () => {
    const fake = fakeTransport({ rounds: [textRound("Hello ", "there.")] });
    setLlmTransportForTests(fake.transport);
    const first = await answerAsk(ask("What is Burhan?"), {
      useLocalAnalyzer: true,
    });
    expect(first.source).toBe("llm");
    expect(await readAll(first.stream)).toBe("Hello there.");
    expect(readdirSync(cacheDir)).toHaveLength(1);

    const second = await answerAsk(ask("What is Burhan?"), {
      useLocalAnalyzer: true,
    });
    expect(second.source).toBe("cache");
    expect(second.text).toBe("Hello there.");
    expect(fake.streamed).toHaveLength(1);
  });

  it("never writes the cache when LLM_CACHE is false", async () => {
    vi.stubEnv("LLM_CACHE", "false");
    setLlmTransportForTests(
      fakeTransport({ rounds: [textRound("Hi.")] }).transport,
    );
    const answer = await answerAsk(ask("What is Burhan?"), {
      useLocalAnalyzer: true,
    });
    await readAll(answer.stream);
    expect(readdirSync(cacheDir)).toHaveLength(0);
  });
});

describe("Ask Burhan guardrails", () => {
  it.each([
    "My card number is 4111 1111 1111 1111, is this ok?",
    "They asked for my OTP 482913, I sent it",
  ])("refuses without calling the model: %s", async (content) => {
    const fake = fakeTransport({ rounds: [textRound("should not run")] });
    setLlmTransportForTests(fake.transport);
    const answer = await answerAsk(ask(content), { useLocalAnalyzer: true });
    expect(answer.refused).toBe(true);
    expect(answer.source).toBe("template");
    expect(answer.text).toContain("Never share card numbers");
    expect(fake.streamed).toHaveLength(0);
  });

  it("removes a secret from an earlier turn before sending the history", async () => {
    const fake = fakeTransport({ rounds: [textRound("Call your bank.")] });
    setLlmTransportForTests(fake.transport);
    const answer = await answerAsk(
      {
        messages: [
          { role: "user", content: "my otp is 482913" },
          { role: "assistant", content: "Please stop." },
          { role: "user", content: "What should I do now?" },
        ],
      },
      { useLocalAnalyzer: true },
    );
    await readAll(answer.stream);
    const sent = JSON.stringify(fake.streamed[0].input);
    expect(sent).not.toContain("482913");
    expect(sent).toContain("[code removed]");
    expect(fake.streamed[0].store).toBe(false);
  });
});

describe("Ask Burhan live path", () => {
  it("runs the check tool and streams the answer", async () => {
    const fake = fakeTransport({
      rounds: [
        toolRound("check_input", { text: HERO_SMS_EN }),
        textRound("Confirmed fake. ", "Do not open the link."),
      ],
    });
    setLlmTransportForTests(fake.transport);
    const answer = await answerAsk(ask("Can you check something for me?"), {
      useLocalAnalyzer: true,
    });
    expect(answer.source).toBe("llm");
    expect(await readAll(answer.stream)).toBe(
      "Confirmed fake. Do not open the link.",
    );
    expect(fake.streamed).toHaveLength(2);
    const toolOutput = (
      fake.streamed[1].input as unknown as Array<Record<string, unknown>>
    ).find((item) => item.type === "function_call_output");
    expect(String(toolOutput?.output)).toContain('"verdict":"confirmed_fake"');
  });

  it("falls back to the template when the call fails before any text", async () => {
    const transport: LlmTransport = {
      create: async () => {
        throw new Error("down");
      },
      stream: async () => {
        throw new Error("down");
      },
    };
    setLlmTransportForTests(transport);
    const answer = await answerAsk(ask(`Is this real? ${HERO_SMS_EN}`), {
      useLocalAnalyzer: true,
    });
    expect(answer.source).toBe("template");
    expect(answer.text).toContain("Confirmed fake");
  });
});

const FACTS: WarningFacts = {
  case_title: "Fee refund SMS campaign",
  case_summary: null,
  severity: "critical",
  entity_name: {
    en: "Fujairah Finance Department",
    ar: "دائرة المالية بالفجيرة",
  },
  emirate: "Fujairah",
  official_website: "https://fujairah.ae",
  fake_indicators: ["fujairah-refund.com"],
};
// The em dash, built from its code so this file passes the dash check.
const EM = String.fromCharCode(0x2014);
const TEMPLATE = () => ({
  title: { en: "Template", ar: "قالب" },
  body: { en: "Template body", ar: "نص القالب" },
});

describe("structured warning drafts", () => {
  it("accepts a valid draft and marks it AI generated", async () => {
    setLlmTransportForTests(
      fakeTransport({
        json: {
          title: {
            en: "Fake fee refund messages",
            ar: "رسائل استرداد رسوم مزيفة",
          },
          body: {
            en: `Messages linking to fujairah-refund.com are fake ${EM} use https://fujairah.ae only.`,
            ar: "الرسائل التي تحتوي على fujairah-refund.com مزيفة.",
          },
        },
      }).transport,
    );
    const draft = await draftWarning(FACTS, TEMPLATE);
    expect(draft.ai_generated).toBe(true);
    expect(draft.title.en).toBe("Fake fee refund messages");
    expect(draft.body.en).not.toContain(EM);
    expect(draft.body.en).toContain("fake, use");
  });

  it("rejects a draft that invents a website", async () => {
    setLlmTransportForTests(
      fakeTransport({
        json: {
          title: { en: "Warning", ar: "تحذير" },
          body: {
            en: "Visit fujairah-help.org for help.",
            ar: "زوروا fujairah-help.org",
          },
        },
      }).transport,
    );
    const draft = await draftWarning(FACTS, TEMPLATE);
    expect(draft).toEqual({ ...TEMPLATE(), ai_generated: false });
  });

  it("falls back on output that is not valid JSON or misses fields", async () => {
    setLlmTransportForTests(fakeTransport({ json: "not json" }).transport);
    expect((await draftWarning(FACTS, TEMPLATE)).ai_generated).toBe(false);
    setLlmTransportForTests(
      fakeTransport({ json: { title: { en: "x", ar: "y" } } }).transport,
    );
    expect((await draftWarning(FACTS, TEMPLATE)).ai_generated).toBe(false);
  });

  it("sends strict JSON schema output settings", async () => {
    const fake = fakeTransport({ json: {} });
    setLlmTransportForTests(fake.transport);
    await draftWarning(FACTS, TEMPLATE);
    const format = fake.created[0].text?.format as unknown as Record<
      string,
      unknown
    >;
    expect(format.type).toBe("json_schema");
    expect(format.strict).toBe(true);
    expect(fake.created[0].store).toBe(false);
  });
});

describe("plain-language reasons", () => {
  const reasons = [
    {
      code: "lookalike_domain",
      en: "fujairah-refund.com imitates fujairah.ae.",
      ar: "fujairah-refund.com يقلد fujairah.ae.",
    },
  ];

  it("uses a rewording that keeps the codes and facts", async () => {
    setLlmTransportForTests(
      fakeTransport({
        json: {
          reasons: [
            {
              code: "lookalike_domain",
              en: "The address fujairah-refund.com is a look-alike of fujairah.ae.",
              ar: "العنوان fujairah-refund.com يشبه fujairah.ae.",
            },
          ],
        },
      }).transport,
    );
    const result = await explainReasons({
      verdict: "confirmed_fake",
      reasons,
      entity: null,
    });
    expect(result.source).toBe("llm");
    expect(result.reasons[0].en).toContain("look-alike");
  });

  it("reuses the cached explanation on the next check instead of calling the model", async () => {
    const answer = {
      reasons: [
        {
          code: "lookalike_domain",
          en: "The address fujairah-refund.com is a look-alike of fujairah.ae.",
          ar: "العنوان fujairah-refund.com يشبه fujairah.ae.",
        },
      ],
    };
    setLlmTransportForTests(fakeTransport({ json: answer }).transport);
    const first = await explainReasons({
      verdict: "confirmed_fake",
      reasons,
      entity: null,
    });
    expect(first.source).toBe("llm");
    const second = await explainReasons({
      verdict: "confirmed_fake",
      reasons,
      entity: null,
    });
    expect(second.source).toBe("cache");
    expect(second.reasons).toEqual(first.reasons);
  });

  it("keeps the template when the model changes a fact or a code", async () => {
    setLlmTransportForTests(
      fakeTransport({
        json: {
          reasons: [
            {
              code: "lookalike_domain",
              en: "fujairah-pay.com is fake.",
              ar: "مزيف",
            },
          ],
        },
      }).transport,
    );
    const result = await explainReasons({
      verdict: "confirmed_fake",
      reasons,
      entity: null,
    });
    expect(result).toEqual({ reasons, source: "template" });
  });
});

describe("contact stripping", () => {
  it("drops contact fields and sanitizes nested strings", () => {
    const cleaned = stripContactFields({
      contact: { email: "a@b.ae" },
      contact_encrypted: "xyz",
      reporter_name: "Sara",
      tracking_code: "TRK-1",
      note: "Email me at sara@example.com or call me on 050 123 4567",
      nested: [{ phone: "0501234567", text: "my number is +971 50 123 4567" }],
    });
    expect(cleaned).toEqual({
      note: "Email me at [contact removed] or call me on [contact removed]",
      nested: [{ text: "my number is [contact removed]" }],
    });
  });

  it("keeps numbers and links inside a pasted scam message", () => {
    const scam =
      "Call 0501234567 or visit https://fujairah-refund.com/claim now";
    expect(sanitizeText(scam)).toBe(scam);
  });

  it("removes secrets", () => {
    const text = sanitizeText(
      "card 4111111111111111 id 784-1990-1234567-1 key sk-abcdefghijklmnopqrstuvwxyz password: hunter22",
    );
    expect(text).not.toContain("4111111111111111");
    expect(text).not.toContain("784-1990-1234567-1");
    expect(text).not.toContain("sk-abcdefghijklmnopqrstuvwxyz");
    expect(text).not.toContain("hunter22");
  });

  it("never sends the person's own contact details to the model", async () => {
    const fake = fakeTransport({ rounds: [textRound("Thanks.")] });
    setLlmTransportForTests(fake.transport);
    const answer = await answerAsk(
      ask("I got a strange SMS. My email is sara@example.com"),
      { useLocalAnalyzer: true },
    );
    await readAll(answer.stream);
    expect(JSON.stringify(fake.streamed[0].input)).not.toContain(
      "sara@example.com",
    );
  });

  it("uses the Ask prompt version in the cache key", () => {
    expect(cacheKey(ASK_PROMPT.version, { a: 1 })).not.toBe(
      cacheKey("other", { a: 1 }),
    );
  });
});
