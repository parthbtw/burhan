"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ApiError } from "@/lib/client/api";
import {
  CHECK_STEP_IDS,
  checkResultSchema,
  checkStreamEventSchema,
  inputTypeSchema,
  MAX_TEXT_LENGTH,
  type CheckRequest,
  type CheckResult,
  type CheckStepId,
  type InputType,
} from "@/lib/contracts";
import { cx } from "./format";
import { SuccessCheck, SwapText } from "./motion";
import { PrivacyLine, Screen } from "./screen";
import { ErrorBanner } from "./states";
import { removeStored, saveResult, storageKeys, useStoredJson, writeStored, type CheckDraft } from "./storage";

export const INPUT_TYPES = inputTypeSchema.options;

type StepStatus = "pending" | "active" | "done";
type Steps = Record<CheckStepId, StepStatus>;
type ExampleId = "refund" | "sealed" | "parcel";
type Failure = "generic" | "rate" | "validation";

const EXAMPLES: Array<{ id: ExampleId; type: InputType; hasSender: boolean }> = [
  { id: "refund", type: "sms", hasSender: true },
  { id: "sealed", type: "sms", hasSender: true },
  { id: "parcel", type: "sms", hasSender: false },
];

function idleSteps(): Steps {
  return { read: "pending", registry: "pending", address: "pending", reports: "pending", reasons: "pending" };
}

function allDone(): Steps {
  return { read: "done", registry: "done", address: "done", reports: "done", reasons: "done" };
}

// Reads the newline-delimited JSON the check endpoint streams: one line per real step, then the result.
// A plain JSON envelope (no stream) is accepted too, so the screen works against either answer.
async function streamCheck(
  request: CheckRequest,
  signal: AbortSignal,
  onStep: (id: CheckStepId, status: "started" | "done") => void,
): Promise<CheckResult> {
  const response = await fetch("/api/verify/check?stream=1", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson, application/json" },
    body: JSON.stringify(request),
    signal,
  });

  const outcome: { result: CheckResult | null; failure: ApiError | null } = { result: null, failure: null };

  const handle = (payload: unknown): void => {
    const event = checkStreamEventSchema.safeParse(payload);
    if (event.success) {
      if (event.data.type === "step") onStep(event.data.id, event.data.status);
      else if (event.data.type === "result") outcome.result = event.data.data;
      else outcome.failure = new ApiError(event.data.error.code, event.data.error.message, response.status);
      return;
    }
    if (!payload || typeof payload !== "object") return;
    const envelope = payload as { data?: unknown; error?: { code?: string; message?: string } };
    if ("data" in envelope) {
      const parsed = checkResultSchema.safeParse(envelope.data);
      if (parsed.success) outcome.result = parsed.data;
    } else if (envelope.error) {
      outcome.failure = new ApiError(envelope.error.code ?? "INTERNAL", envelope.error.message ?? "", response.status);
    }
  };

  const handleLine = (line: string): void => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      handle(JSON.parse(trimmed));
    } catch {
      // Not a complete JSON line. The whole body is tried once the stream ends.
    }
  };

  let whole = "";
  if (response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      whole += chunk;
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        handleLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
    }
    const tail = decoder.decode();
    whole += tail;
    handleLine(buffer + tail);
  } else {
    whole = await response.text();
  }

  if (!outcome.result && !outcome.failure) {
    try {
      handle(JSON.parse(whole));
    } catch {
      // Falls through to the generic error below.
    }
  }
  if (outcome.failure) throw outcome.failure;
  if (!outcome.result) throw new ApiError("INTERNAL", "The check did not return a result.", response.status);
  return outcome.result;
}

export function CheckScreen() {
  const draft = useStoredJson<CheckDraft>(storageKeys.draft);
  const params = useSearchParams();
  const fresh = params.get("new") === "1";
  const parsedType = inputTypeSchema.safeParse(params.get("type") ?? undefined);
  const typeParam = parsedType.success ? parsedType.data : null;
  const router = useRouter();

  // "Check another message" opens this screen with new=1: the saved draft is dropped and the flag
  // leaves the address, so coming back later keeps whatever was typed after that.
  useEffect(() => {
    if (!fresh) return;
    removeStored(storageKeys.draft);
    router.replace(typeParam ? `/verify/check?type=${typeParam}` : "/verify/check");
  }, [fresh, typeParam, router]);

  // The form opens once the saved draft has been read, so a message typed earlier is still there.
  if (draft.status === "loading") {
    return <CheckFrame checking={false}>{null}</CheckFrame>;
  }
  const initial: CheckDraft = draft.status === "found" && !fresh ? draft.value : { text: "" };
  return <CheckFlow initial={initial} typeParam={typeParam} />;
}

function CheckFrame({
  checking,
  onCancel,
  children,
}: {
  checking: boolean;
  onCancel?: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("verify");
  if (checking) {
    return (
      <Screen
        active="check"
        title={t("titles.check")}
        back={{ onClick: onCancel, label: t("back.toCheck"), deskLabel: t("check.cancel") }}
        busy
      >
        {children}
      </Screen>
    );
  }
  return <Screen active="check">{children}</Screen>;
}

function CheckFlow({ initial, typeParam }: { initial: CheckDraft; typeParam: InputType | null }) {
  const t = useTranslations("verify");
  const locale = useLocale();
  const router = useRouter();
  const titleId = useId();
  const textId = useId();
  const senderId = useId();
  const examplesId = useId();
  const errorId = useId();
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const live = useRef<{ controller: AbortController | null; pendingAbort: number | null; started: boolean }>({
    controller: null,
    pendingAbort: null,
    started: false,
  });

  const [text, setText] = useState(initial.text);
  const [type, setType] = useState<InputType | null>(typeParam ?? initial.input_type ?? null);
  const [sender, setSender] = useState(initial.claimed_sender ?? "");
  const [autostart] = useState(() => Boolean(initial.autostart && initial.text.trim()));
  const [checking, setChecking] = useState(autostart);
  const [steps, setSteps] = useState<Steps>(idleSteps);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [emptyError, setEmptyError] = useState(false);

  const run = useCallback(
    (value: string, inputType: InputType | null, claimed: string) => {
      const request: CheckRequest = { text: value.trim(), language: locale === "ar" ? "ar" : "en" };
      if (inputType) request.input_type = inputType;
      if (claimed.trim()) request.claimed_sender = claimed.trim();

      live.current.controller?.abort();
      const abort = new AbortController();
      live.current.controller = abort;
      streamCheck(request, abort.signal, (id, status) =>
        setSteps((current) => ({ ...current, [id]: status === "done" ? "done" : "active" })),
      )
        .then((result) => {
          if (abort.signal.aborted) return;
          setSteps(allDone());
          saveResult(result);
          router.push(`/verify/result/${encodeURIComponent(result.check_id)}`);
        })
        .catch((caught: unknown) => {
          if (abort.signal.aborted) return;
          const code = caught instanceof ApiError ? caught.code : "INTERNAL";
          setFailure(code === "RATE_LIMITED" ? "rate" : code === "VALIDATION_ERROR" ? "validation" : "generic");
          setChecking(false);
        });
    },
    [locale, router],
  );

  // A check handed over from the home screen starts as soon as this screen opens, once.
  // Leaving the screen stops a check that is still running. The stop is deferred by one tick so the
  // development double-mount does not cancel the request it has just started.
  useEffect(() => {
    const state = live.current;
    if (state.pendingAbort !== null) {
      window.clearTimeout(state.pendingAbort);
      state.pendingAbort = null;
    }
    if (autostart && !state.started) {
      state.started = true;
      writeStored(storageKeys.draft, { ...initial, autostart: false } satisfies CheckDraft);
      run(initial.text, typeParam ?? initial.input_type ?? null, initial.claimed_sender ?? "");
    }
    return () => {
      state.pendingAbort = window.setTimeout(() => state.controller?.abort(), 0);
    };
    // Runs once, for the draft this screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function start() {
    if (!text.trim()) {
      setEmptyError(true);
      textRef.current?.focus();
      return;
    }
    setEmptyError(false);
    setFailure(null);
    setSteps(idleSteps());
    setChecking(true);
    writeStored(storageKeys.draft, {
      text,
      input_type: type ?? undefined,
      claimed_sender: sender.trim() || undefined,
      autostart: false,
    } satisfies CheckDraft);
    run(text, type, sender);
  }

  function cancel() {
    live.current.controller?.abort();
    setChecking(false);
    setSteps(idleSteps());
  }

  function fillExample(example: (typeof EXAMPLES)[number]) {
    setText(t(`check.examples.${example.id}.text`));
    setType(example.type);
    setSender(example.hasSender ? t(`check.examples.${example.id}.sender`) : "");
    setEmptyError(false);
    setFailure(null);
  }

  if (checking) {
    return (
      <CheckFrame checking onCancel={cancel}>
        <div className="v-col v-single">
          <div>
            <h1 className="b-h1">{t("check.checkingTitle")}</h1>
            <p className="b-lead">{t("check.checkingLead")}</p>
          </div>

          <div className="b-well">
            <p className="b-small">{t(`proofFrom.${type ?? "generic"}`)}</p>
            <p className="v-clamp-2" dir="auto">
              {text}
            </p>
          </div>

          <ol className="b-steps" aria-label={t("check.stepsLabel")} aria-live="polite">
            {CHECK_STEP_IDS.map((id) => {
              const status = steps[id];
              return (
                <li
                  key={id}
                  className={cx(
                    "b-step",
                    status === "done" && "is-done",
                    status === "active" && "is-active",
                    status === "pending" && "is-pending",
                  )}
                  aria-current={status === "active" ? "step" : undefined}
                >
                  <span className="b-step__dot">
                    {status === "done" ? (
                      <SuccessCheck>
                        <Check className="b-icon" aria-hidden />
                      </SuccessCheck>
                    ) : null}
                  </span>
                  <div className="b-step__body">
                    <p className="b-step__title">{t(`check.steps.${id}`)}</p>
                    <p className="b-step__meta">
                      <SwapText text={t(`check.stepStatus.${status}`)} />
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="v-stack-12">
            <p className="b-small">{t("check.noTimer")}</p>
            <button className="b-btn b-btn--ghost b-btn--lg b-btn--block" type="button" onClick={cancel}>
              {t("check.cancel")}
            </button>
          </div>
        </div>
      </CheckFrame>
    );
  }

  const fieldKey = type ?? "generic";
  const selectedExample = EXAMPLES.find((example) => t(`check.examples.${example.id}.text`) === text)?.id ?? null;

  return (
    <CheckFrame checking={false}>
      <form
        className="v-cols"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          start();
        }}
      >
        <section className="v-col" aria-labelledby={titleId}>
          <div className="v-stack-12">
            <h1 className="b-h1" id={titleId}>
              {t("check.title")}
            </h1>
            <div className="b-chips" role="group" aria-labelledby={titleId}>
              {INPUT_TYPES.map((value) => (
                <button
                  key={value}
                  className={cx("b-chip", type === value && "is-selected")}
                  type="button"
                  aria-pressed={type === value}
                  onClick={() => setType(type === value ? null : value)}
                >
                  {t(`types.${value}`)}
                </button>
              ))}
            </div>
          </div>

          {failure ? (
            <ErrorBanner
              title={t(`check.error.${failure}Title`)}
              body={t(`check.error.${failure}Body`)}
              onRetry={failure === "validation" ? undefined : start}
            />
          ) : null}

          <div className="b-field">
            <label htmlFor={textId}>{failure ? t("check.stillHere") : t(`check.field.${fieldKey}.label`)}</label>
            <textarea
              ref={textRef}
              className={cx("b-textarea", emptyError && "is-error")}
              id={textId}
              rows={5}
              maxLength={MAX_TEXT_LENGTH}
              placeholder={t(`check.field.${fieldKey}.placeholder`)}
              value={text}
              dir="auto"
              aria-invalid={emptyError || undefined}
              aria-describedby={emptyError ? errorId : undefined}
              onChange={(event) => {
                setText(event.target.value);
                if (emptyError) setEmptyError(false);
              }}
            />
            {emptyError ? (
              <p className="b-hint b-hint--error" id={errorId} role="alert">
                {t("check.emptyError")}
              </p>
            ) : null}
          </div>

          {type === "sender_id" ? null : (
            <div className="b-field">
              <label htmlFor={senderId}>{t("check.senderLabel")}</label>
              <input
                className="b-input"
                id={senderId}
                type="text"
                maxLength={100}
                autoComplete="off"
                value={sender}
                dir="auto"
                onChange={(event) => setSender(event.target.value)}
              />
            </div>
          )}

          <button className="b-btn b-btn--primary b-btn--lg b-btn--block" type="submit">
            {t("check.submit")}
          </button>
        </section>

        <section className="v-stack-8" aria-labelledby={examplesId}>
          <p className="b-label" id={examplesId}>
            {t("check.examplesLabel")}
          </p>
          <div className="b-chips" role="group" aria-labelledby={examplesId}>
            {EXAMPLES.map((example) => (
              <button
                key={example.id}
                className={cx("b-chip", selectedExample === example.id && "is-selected")}
                type="button"
                aria-pressed={selectedExample === example.id}
                onClick={() => fillExample(example)}
              >
                {t(`check.examples.${example.id}.label`)}
              </button>
            ))}
          </div>
          <p className="b-small">{t("check.examplesNote")}</p>
        </section>
      </form>
      <PrivacyLine className="v-push" />
    </CheckFrame>
  );
}
