"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Send } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Ev } from "@/components/shared/evidence";
import { BurhanLogo } from "@/components/shared/logo";
import { MAX_TEXT_LENGTH, type AskRequest, type CheckResult } from "@/lib/contracts";
import { EvText, splitEvidence } from "./evidence-text";
import { StreamWord } from "./motion";
import { Screen } from "./screen";
import { ErrorBanner } from "./states";
import { storageKeys, useStoredResult, writeStored, type ReportDraft } from "./storage";

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  state: "done" | "streaming" | "failed";
}

type Block = { kind: "p"; text: string } | { kind: "ol" | "ul"; items: string[] };

const PROMPTS = ["real", "code", "clicked"] as const;
// The request contract allows 30 messages; older turns are dropped first.
const HISTORY_LIMIT = 30;

// Answers arrive as plain text. Numbered and dashed lines become lists; light markdown marks are dropped.
function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\*\*/g, "").replace(/^#+\s*/, "").trim();
    if (!line) continue;
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    const dashed = /^[-•*]\s+(.*)$/.exec(line);
    const kind = numbered ? "ol" : dashed ? "ul" : "p";
    const last = blocks[blocks.length - 1];
    const item = (numbered ?? dashed)?.[1] ?? "";
    if (kind === "p") blocks.push({ kind, text: line });
    else if (last && last.kind === kind) last.items.push(item);
    else blocks.push({ kind, items: [item] });
  }
  return blocks;
}

function Words({ text }: { text: string }) {
  return text.split(/(\s+)/).map((token, index) =>
    /^\s*$/.test(token) ? (
      <Fragment key={index}>{token}</Fragment>
    ) : (
      <StreamWord key={index}>
        {splitEvidence(token).map((part, inner) =>
          part.evidence ? <Ev key={inner}>{part.text}</Ev> : <Fragment key={inner}>{part.text}</Fragment>,
        )}
      </StreamWord>
    ),
  );
}

function Answer({ text }: { text: string }) {
  const blocks = useMemo(() => toBlocks(text), [text]);
  return blocks.map((block, index) => {
    if (block.kind === "p") {
      return (
        <p key={index}>
          <Words text={block.text} />
        </p>
      );
    }
    const List = block.kind;
    return (
      <List key={index}>
        {block.items.map((item, inner) => (
          <li key={inner}>
            <Words text={item} />
          </li>
        ))}
      </List>
    );
  });
}

async function streamAnswer(
  request: AskRequest,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<void> {
  const response = await fetch("/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok || !response.body) throw new Error(`ask failed: ${response.status}`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    onText(text);
  }
  text += decoder.decode();
  if (!text.trim()) throw new Error("ask returned no text");
  onText(text);
}

export function AskScreen() {
  const t = useTranslations("verify");
  const params = useSearchParams();
  const checkId = params.get("check");
  const stored = useStoredResult(checkId);

  if (stored.status === "loading") {
    return (
      <Screen active="ask" title={t("titles.ask")} mainClassName="v-ask" busy>
        {null}
      </Screen>
    );
  }
  return <AskChat key={checkId ?? "open"} result={stored.status === "found" ? stored.value : null} />;
}

function AskChat({ result }: { result: CheckResult | null }) {
  const t = useTranslations("verify");
  const locale = useLocale();
  const router = useRouter();
  const noteId = useId();
  const inputId = useId();
  const nextId = useRef(2);
  const endRef = useRef<HTMLDivElement | null>(null);
  const live = useRef<{ controller: AbortController | null; pendingAbort: number | null; started: boolean }>({
    controller: null,
    pendingAbort: null,
    started: false,
  });
  const [draft, setDraft] = useState("");
  // Opened from a result: the checked message is the first question, and the answer can refer to the result.
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    result
      ? [
          { id: 0, role: "user", content: result.text, state: "done" },
          { id: 1, role: "assistant", content: "", state: "streaming" },
        ]
      : [],
  );
  const busy = messages.some((message) => message.state === "streaming");
  const last = messages[messages.length - 1];

  function request(history: ChatMessage[], answerId: number) {
    const state = live.current;
    state.controller?.abort();
    const controller = new AbortController();
    state.controller = controller;
    const body: AskRequest = {
      messages: history
        .filter((message) => message.content.trim())
        .slice(-HISTORY_LIMIT)
        .map(({ role, content }) => ({ role, content })),
      language: locale === "ar" ? "ar" : "en",
    };
    if (result) body.check_result = result;
    const update = (patch: Partial<ChatMessage>) =>
      setMessages((current) => current.map((message) => (message.id === answerId ? { ...message, ...patch } : message)));
    streamAnswer(body, controller.signal, (text) => update({ content: text }))
      .then(() => update({ state: "done" }))
      .catch(() => {
        if (!controller.signal.aborted) update({ state: "failed" });
      });
  }

  // Starts the first answer once, and stops a running answer when the screen is really left.
  useEffect(() => {
    const state = live.current;
    if (state.pendingAbort !== null) {
      window.clearTimeout(state.pendingAbort);
      state.pendingAbort = null;
    }
    if (result && !state.started) {
      state.started = true;
      request([{ id: 0, role: "user", content: result.text, state: "done" }], 1);
    }
    return () => {
      state.pendingAbort = window.setTimeout(() => state.controller?.abort(), 0);
    };
    // Runs once for the result this conversation was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const userId = nextId.current;
    const answerId = nextId.current + 1;
    nextId.current += 2;
    const history: ChatMessage[] = [
      ...messages.filter((message) => message.state === "done"),
      { id: userId, role: "user", content, state: "done" },
    ];
    setMessages([...history, { id: answerId, role: "assistant", content: "", state: "streaming" }]);
    setDraft("");
    request(history, answerId);
  }

  function retry() {
    if (!last || last.state !== "failed") return;
    const history = messages.filter((message) => message.state === "done");
    setMessages([...history, { ...last, content: "", state: "streaming" }]);
    request(history, last.id);
  }

  function report() {
    if (result) {
      router.push(`/verify/report?check=${encodeURIComponent(result.check_id)}`);
      return;
    }
    const pasted = [...messages].reverse().find((message) => message.role === "user");
    if (pasted) writeStored(storageKeys.reportDraft, { text: pasted.content } satisfies ReportDraft);
    router.push("/verify/report");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(draft);
    }
  }

  return (
    <Screen active="ask" title={t("titles.ask")} mainClassName="v-ask">
      <div className="v-col v-single v-ask__body">
        <h1 className="b-h1 v-desk-heading">{t("titles.ask")}</h1>

        <div className="b-chat" role="log" aria-label={t("ask.logLabel")} aria-busy={busy}>
          {messages.length === 0 ? (
            <div className="b-bubble b-tile--lavender v-bubble">
              <p className="b-row-gap">
                <BurhanLogo />
                <span className="b-row__title">{t("ask.welcomeTitle")}</span>
              </p>
              <p>{t("ask.welcomeBody")}</p>
            </div>
          ) : null}

          {messages.map((message, index) =>
            message.role === "user" ? (
              <div key={message.id} className="b-bubble b-bubble--user v-bubble">
                <p className="v-proof-text" dir="auto">
                  <EvText text={message.content} />
                </p>
              </div>
            ) : message.state === "failed" ? (
              <ErrorBanner key={message.id} title={t("ask.errorTitle")} body={t("ask.errorBody")} onRetry={retry} />
            ) : (
              <div key={message.id} className="b-bubble v-bubble">
                {message.content ? (
                  <Answer text={message.content} />
                ) : (
                  <p className="b-muted" role="status">
                    {t("ask.thinking")}
                  </p>
                )}
                {message.state === "done" && index === messages.length - 1 ? (
                  <div className="b-row-gap">
                    <button className="b-btn b-btn--sm v-tap" type="button" onClick={report}>
                      {t("ask.report")}
                    </button>
                    {result ? (
                      <Link className="b-btn b-btn--sm v-tap" href={`/verify/result/${encodeURIComponent(result.check_id)}`}>
                        {t("ask.fullResult")}
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ),
          )}
          <div ref={endRef} />
        </div>

        <div className="v-ask__foot">
          <div className="b-chips v-ask__chips" role="group" aria-label={t("ask.promptsLabel")}>
            {PROMPTS.map((prompt) => (
              <button
                key={prompt}
                className="b-chip"
                type="button"
                disabled={busy}
                onClick={() => send(t(`ask.prompts.${prompt}`))}
              >
                {t(`ask.prompts.${prompt}`)}
              </button>
            ))}
          </div>
          <p className="b-small" id={noteId}>
            {t("ask.neverShare")}
          </p>
          <form
            className="b-composer"
            onSubmit={(event) => {
              event.preventDefault();
              send(draft);
            }}
          >
            <textarea
              className="b-textarea"
              id={inputId}
              rows={1}
              maxLength={MAX_TEXT_LENGTH}
              placeholder={t("ask.placeholder")}
              aria-label={t("ask.inputLabel")}
              aria-describedby={noteId}
              value={draft}
              dir="auto"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
            />
            <button
              className="b-btn b-btn--primary v-send"
              type="submit"
              aria-label={t("ask.send")}
              disabled={busy || !draft.trim()}
            >
              <Send className="b-icon b-icon--dir" aria-hidden />
            </button>
          </form>
        </div>
      </div>
    </Screen>
  );
}
