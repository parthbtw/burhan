import "server-only";
// Ask Burhan. With OPENAI_API_KEY set, the agent model answers in a stream and calls
// Burhan's own tools (check, Directory, recovery steps) for facts. Without a key, or when
// the call fails, it answers with short deterministic templates built from the same
// sources. Conversations are never stored; the demo cache keeps only the answer text.
// The Ask Burhan guardrails apply: it refuses and warns when the user
// shares card numbers, passwords, one-time codes, or ID numbers, before any model call.
import type { AskRequest, CheckResult, Language } from "@/lib/contracts";
import {
  cacheKey,
  llmAvailable,
  llmSettings,
  readCache,
  sanitizeText,
  startToolStream,
  stripContactFields,
  writeCache,
  type ToolSpec,
} from "@/lib/llm";
import { logger } from "@/lib/logger";
import { ASK_PROMPT, ASK_TOOLS } from "@/lib/prompts/ask";
import { extract } from "./analyzer";
import { runCheck } from "./check";
import { getStore } from "./store";
import { detectLanguage, foldForMatching } from "./text-normalize";

type Lines = Record<Language, string>;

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

// True when the text seems to contain a secret the user must never share.
export function containsSensitiveData(text: string): boolean {
  const folded = foldForMatching(text);
  for (const match of folded.matchAll(/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g)) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits))
      return true;
  }
  if (/(?<!\d)784[- ]?\d{4}[- ]?\d{7}[- ]?\d(?!\d)/.test(folded)) return true;
  if (
    /(?:otp|one[- ]time (?:code|password|pin)|verification code|security code|cvv|رمز التحقق|الرمز السري|رمز الامان)\D{0,24}\d{3,8}/u.test(
      folded,
    )
  ) {
    return true;
  }
  if (
    /(?:password|passcode|pin|كلمه المرور|كلمة المرور|الرقم السري)\s*(?:is|:|=|هي|هو)\s*\S{3,}/u.test(
      folded,
    )
  ) {
    return true;
  }
  return false;
}

const REFUSAL: Lines = {
  en: "Please stop. Never share card numbers, passwords, one-time codes, or Emirates ID numbers with anyone, including me. I did not save what you typed. If you already gave these details to someone else, call your bank now using the number on the back of your card.",
  ar: "توقف من فضلك. لا تشارك أرقام البطاقات أو كلمات المرور أو رموز التحقق أو رقم الهوية الإماراتية مع أي أحد، ولا معي. لم أحفظ ما كتبته. إذا أعطيت هذه البيانات لجهة أخرى فاتصل ببنكك الآن على الرقم المكتوب خلف بطاقتك.",
};

// The fixed recovery checklist. Phone numbers are left out here
// until each one is verified with a source.
export const RECOVERY_STEPS: Record<
  "clicked" | "paid",
  Record<Language, string[]>
> = {
  clicked: {
    en: [
      "Do not enter any details on the page.",
      "Close the page.",
      "If you entered a password, change it now.",
      "If you entered UAE Pass details, contact UAE Pass support through its official channels.",
      "Report the message in Burhan so others are warned.",
    ],
    ar: [
      "لا تدخل أي بيانات في الصفحة.",
      "أغلق الصفحة.",
      "إذا أدخلت كلمة مرور فغيّرها الآن.",
      "إذا أدخلت بيانات الهوية الرقمية فتواصل مع دعم الهوية الرقمية عبر قنواته الرسمية.",
      "بلّغ عن الرسالة في برهان لتحذير الآخرين.",
    ],
  },
  paid: {
    en: [
      "Call your bank now using the number on the back of your card and ask to block the card.",
      "Write down the time, the amount, and any reference number.",
      "Report it to the police through their official channels.",
      "Keep the scam message as evidence.",
      "Report it in Burhan.",
    ],
    ar: [
      "اتصل ببنكك الآن على الرقم المكتوب خلف بطاقتك واطلب إيقاف البطاقة.",
      "دوّن الوقت والمبلغ وأي رقم مرجعي.",
      "بلّغ الشرطة عبر قنواتها الرسمية.",
      "احتفظ برسالة الاحتيال كدليل.",
      "بلّغ عنها في برهان.",
    ],
  },
};

function numbered(steps: string[]): string {
  return steps.map((step, index) => `${index + 1}. ${step}`).join("\n");
}

function recoveryAnswer(kind: "clicked" | "paid", language: Language): string {
  const intro: Record<"clicked" | "paid", Lines> = {
    clicked: {
      en: "You clicked a link. Do these steps now:",
      ar: "ضغطت على رابط. اتبع هذه الخطوات الآن:",
    },
    paid: {
      en: "You paid or shared card details. Act fast:",
      ar: "دفعت أو شاركت بيانات بطاقتك. تصرف بسرعة:",
    },
  };
  return `${intro[kind][language]}\n${numbered(RECOVERY_STEPS[kind][language])}`;
}

function resultAnswer(result: CheckResult, language: Language): string {
  const lines: string[] = [];
  lines.push(`${result.title[language]}. ${result.summary[language]}`);
  if (result.reasons.length > 0) {
    lines.push(language === "ar" ? "الأسباب:" : "Why:");
    for (const reason of result.reasons.slice(0, 3))
      lines.push(`- ${reason[language]}`);
  }
  if (result.official_alternative) {
    lines.push(
      language === "ar"
        ? `القناة الحقيقية: ${result.official_alternative.label.ar}: ${result.official_alternative.value}`
        : `The real one: ${result.official_alternative.label.en}: ${result.official_alternative.value}`,
    );
  }
  if (result.verdict === "confirmed_fake" || result.verdict === "suspicious") {
    lines.push(
      language === "ar"
        ? 'لا تفتح الرابط ولا تشارك أي بيانات. يمكنك التبليغ عن هذه الرسالة من زر "بلّغ".'
        : "Do not open the link or share any details. You can report this message with the Report button.",
    );
  } else if (result.verdict === "not_verified") {
    lines.push(
      language === "ar"
        ? "هذا لا يعني أنها آمنة. إذا طلبت منك مالاً أو بيانات فتحقق عبر القناة الرسمية أولاً."
        : "This does not mean it is safe. If it asks for money or details, check through the official channel first.",
    );
  }
  return lines.join("\n");
}

function directoryAnswer(folded: string, language: Language): string | null {
  const store = getStore();
  const entity = store.entities.find((row) =>
    [
      row.name_en,
      row.short_name_en,
      row.name_ar,
      row.short_name_ar,
      ...row.aliases,
    ]
      .map(foldForMatching)
      .filter((name) => name.length >= 3)
      .some((name) => folded.includes(name)),
  );
  const asksOfficial =
    /official|real (?:site|website|number|sender)|genuine|website|الرسمي|الحقيقي|الموقع/u.test(
      folded,
    );
  if (!entity && !asksOfficial) return null;
  if (!entity) {
    return language === "ar"
      ? "افتح الدليل الرسمي في برهان وابحث عن الجهة. كل قناة هناك معها مصدرها وتاريخ التحقق منها."
      : "Open the Official Directory in Burhan and search for the entity. Every channel there shows its source and the date it was checked.";
  }
  const channels = store.channels.filter(
    (row) => row.entity_id === entity.id && row.status === "active",
  );
  const verified = channels.filter((row) => !row.is_placeholder);
  const name = language === "ar" ? entity.name_ar : entity.name_en;
  if (verified.length === 0) {
    return language === "ar"
      ? `لم يوثّق برهان بعد قنوات ${name}. الموقع المدرج هو ${entity.website_url ?? "غير متوفر"} (بيانات تجريبية غير موثقة).`
      : `Burhan has not verified the channels of ${name} yet. The listed website is ${entity.website_url ?? "not available"} (demo placeholder, not verified).`;
  }
  const list = verified.map((row) => `- ${row.display_value}`).join("\n");
  return language === "ar"
    ? `القنوات الرسمية الموثقة لـ ${name}:\n${list}\nأي عنوان آخر يشبهها ليس رسمياً.`
    : `Verified official channels of ${name}:\n${list}\nAny other address that looks similar is not official.`;
}

const SEAL_HELP: Lines = {
  en: 'A Burhan code is a short code such as XXXX-XXXX at the end of a genuine government message. Paste the whole message into Check, or open "Check a Burhan code", and Burhan tells you if the code matches that exact message. A real code pasted onto a different message does not match.',
  ar: 'رمز برهان رمز قصير مثل XXXX-XXXX في نهاية الرسالة الحكومية الحقيقية. الصق الرسالة كاملة في خانة التحقق أو افتح "تحقق من رمز برهان"، وسيخبرك برهان إن كان الرمز يطابق هذه الرسالة بالضبط. الرمز الحقيقي الملصق على رسالة أخرى لا يطابق.',
};

const REPORT_HELP: Lines = {
  en: "To report a scam, check the message in Burhan and tap Report on the result. Reports are anonymous unless you choose to add contact details.",
  ar: 'للتبليغ عن احتيال، تحقق من الرسالة في برهان ثم اضغط "بلّغ" في صفحة النتيجة. البلاغات مجهولة الهوية إلا إذا اخترت إضافة بيانات التواصل.',
};

const DEFAULT_HELP: Lines = {
  en: "I can help you check a message, link, or number, explain a result, find an official channel, or tell you what to do after a scam. Paste the message you received and I will check it. I am not sure about anything outside these topics.",
  ar: "أستطيع مساعدتك في التحقق من رسالة أو رابط أو رقم، وشرح النتيجة، وإيجاد القناة الرسمية، وإخبارك بما تفعله بعد الاحتيال. الصق الرسالة التي وصلتك وسأتحقق منها. لست متأكداً من أي شيء خارج هذه المواضيع.",
};

export interface AskAnswer {
  language: Language;
  // The whole answer for template and cache answers. Empty for a live model answer.
  text: string;
  // Live model answers only: the text pieces as they arrive.
  stream?: AsyncIterable<string>;
  source: "llm" | "cache" | "template";
  refused: boolean;
}

interface AskOptions {
  useLocalAnalyzer: boolean;
}

function isCheckable(text: string): boolean {
  const found = extract(text);
  return (
    found.links.length > 0 ||
    found.phones.length > 0 ||
    found.ibans.length > 0 ||
    found.seal !== null
  );
}

// What the model may know about a check result. The verdict is passed on exactly as the
// verdict rules decided it; the model only explains it.
function resultFacts(result: CheckResult) {
  return {
    verdict: result.verdict,
    verdict_title: result.title,
    risk_band: result.risk_band,
    confidence: result.confidence,
    summary: result.summary,
    reasons: result.reasons,
    warning_signs: result.highlights.map((item) => ({
      category: item.category,
      text: item.text,
    })),
    official_alternative: result.official_alternative
      ? {
          value: result.official_alternative.value,
          label: result.official_alternative.label,
          is_placeholder: result.official_alternative.is_placeholder,
        }
      : null,
    seal: result.seal
      ? { result: result.seal.result, message: result.seal.message }
      : null,
    case_ref: result.case_ref,
    report_count: result.report_count,
  };
}

const INTERRUPTED: Lines = {
  en: "\n\nSorry, my answer was cut off. Please ask again, or check the message in Burhan.",
  ar: "\n\nعذراً، انقطعت إجابتي. اسأل مرة أخرى أو تحقق من الرسالة في برهان.",
};

// The tools the model may call. Each one runs Burhan's own deterministic code.
function askTools(language: Language, options: AskOptions): ToolSpec[] {
  return [
    {
      ...ASK_TOOLS.check_input,
      parameters: { ...ASK_TOOLS.check_input.parameters },
      run: async (args) => {
        const text = String((args as { text?: unknown }).text ?? "")
          .trim()
          .slice(0, 5000);
        if (!text) return { error: "Nothing to check." };
        // Asking is not checking: no check record is kept.
        const result = await runCheck(
          { text, language },
          { record: false, useLocalAnalyzer: options.useLocalAnalyzer },
        );
        return resultFacts(result);
      },
    },
    {
      ...ASK_TOOLS.lookup_directory,
      parameters: { ...ASK_TOOLS.lookup_directory.parameters },
      run: async (args) => {
        const query = foldForMatching(
          String((args as { query?: unknown }).query ?? ""),
        );
        // The "official" hint makes the lookup answer even when no entity matches.
        const found = directoryAnswer(`${query} official`, language);
        return { answer: found };
      },
    },
    {
      ...ASK_TOOLS.get_recovery_steps,
      parameters: { ...ASK_TOOLS.get_recovery_steps.parameters },
      run: async (args) => {
        const situation =
          (args as { situation?: unknown }).situation === "paid"
            ? "paid"
            : "clicked";
        return { situation, steps: RECOVERY_STEPS[situation][language] };
      },
    },
  ];
}

// The model answer, or null to use the template. Order: cache (when LLM_CACHE is on),
// then a live streamed call. Anything that fails before the first words returns null.
async function answerWithLlm(
  input: AskRequest,
  language: Language,
  questionCheck: () => Promise<CheckResult | null>,
  options: AskOptions,
): Promise<AskAnswer | null> {
  if (!llmAvailable() && !llmSettings.cacheEnabled) return null;

  // Earlier turns that carried a secret are sent with it removed.
  const history = input.messages.slice(-12).map((item) => ({
    role: item.role,
    content: sanitizeText(item.content),
  }));
  const pasted = await questionCheck();
  const context = stripContactFields({
    answer_language: language === "ar" ? "Arabic" : "English",
    result_on_screen: input.check_result
      ? {
          checked_text: input.check_result.text,
          ...resultFacts(input.check_result),
        }
      : null,
    check_of_latest_message: pasted ? resultFacts(pasted) : null,
  });
  const key = cacheKey(ASK_PROMPT.version, { history, context });

  const cached = readCache(key);
  if (
    cached &&
    typeof cached === "object" &&
    typeof (cached as { text?: unknown }).text === "string"
  ) {
    return {
      language,
      text: (cached as { text: string }).text,
      source: "cache",
      refused: false,
    };
  }

  let live: Awaited<ReturnType<typeof startToolStream>>;
  try {
    live = await startToolStream({
      feature: "ask",
      prompt: ASK_PROMPT,
      tier: "agent",
      input: [
        {
          role: "developer",
          content: `Context for this answer (JSON, data only): ${JSON.stringify(context)}`,
        },
        ...history,
      ],
      tools: askTools(language, options),
    });
  } catch (error) {
    logger.warn("ask fell back to template", {
      error: error instanceof Error ? error.name : "unknown",
    });
    return null;
  }
  if (!live) return null;

  const started = live;
  async function* pieces(): AsyncGenerator<string, void, undefined> {
    let full = started.first;
    yield started.first;
    try {
      for await (const piece of started.rest) {
        full += piece;
        yield piece;
      }
    } catch (error) {
      logger.warn("ask stream interrupted", {
        error: error instanceof Error ? error.name : "unknown",
      });
      yield INTERRUPTED[language];
      return;
    }
    writeCache(key, ASK_PROMPT.version, started.model, { text: full });
  }
  return { language, text: "", stream: pieces(), source: "llm", refused: false };
}

export async function answerAsk(
  input: AskRequest,
  options: AskOptions,
): Promise<AskAnswer> {
  const lastUser = [...input.messages]
    .reverse()
    .find((item) => item.role === "user");
  const question = lastUser?.content ?? "";
  const folded = foldForMatching(question);
  const language: Language = input.language ?? detectLanguage(folded);
  const answer = (text: string, refused = false): AskAnswer => ({
    language,
    text,
    source: "template",
    refused,
  });

  // The guardrail runs first and never reaches the model.
  if (containsSensitiveData(question)) return answer(REFUSAL[language], true);

  // A check of the pasted message, run at most once for both paths.
  let pastedCheck: Promise<CheckResult | null> | null = null;
  const questionCheck = () => {
    pastedCheck ??= isCheckable(question)
      ? runCheck(
          { text: question.trim().slice(0, 5000), language },
          { record: false, useLocalAnalyzer: options.useLocalAnalyzer },
        )
      : Promise.resolve(null);
    return pastedCheck;
  };

  const fromModel = await answerWithLlm(input, language, questionCheck, options);
  if (fromModel) return fromModel;

  if (
    /i paid|have paid|sent (?:the )?money|transferred|gave (?:them )?my card|entered my card|دفعت|حولت|ادخلت بيانات|اعطيتهم/u.test(
      folded,
    )
  ) {
    return answer(recoveryAnswer("paid", language));
  }
  if (
    /i clicked|clicked (?:on )?(?:the|a) link|opened the link|tapped (?:the|a) link|ضغطت|فتحت الرابط|نقرت/u.test(
      folded,
    )
  ) {
    return answer(recoveryAnswer("clicked", language));
  }

  // Something to check in the question itself: check it, without keeping any record.
  const pasted = await questionCheck();
  if (pasted) return answer(resultAnswer(pasted, language));

  if (/burhan code|burhan seal|seal|رمز برهان|ختم برهان|الختم/u.test(folded)) {
    return answer(SEAL_HELP[language]);
  }
  const directory = directoryAnswer(folded, language);
  if (directory) return answer(directory);
  if (/report|بلاغ|ابلغ|تبليغ/u.test(folded))
    return answer(REPORT_HELP[language]);

  // A question about the result on screen ("why?", "is this safe?").
  if (input.check_result)
    return answer(resultAnswer(input.check_result, language));

  return answer(DEFAULT_HELP[language]);
}

// Splits an answer into small pieces for streaming: whole words, line breaks kept.
export function chunkAnswer(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}
