// Bilingual wording for check results: titles, summaries, reasons, and highlight explanations.
// Plain language, no jargon. Arabic copy is a draft until a native
// speaker reviews it. No em or en dashes in either language.
import type {
  Bilingual,
  RedFlag,
  RedFlagCategory,
  Verdict,
} from "@/lib/contracts";
import { NO_SEAL_MESSAGE, SEAL_MISMATCH_MESSAGE } from "@/lib/seal/messages";

export const VERDICT_TITLES: Record<Verdict, Bilingual> = {
  verified_official: { en: "Verified official", ar: "رسمي وموثّق" },
  suspicious: { en: "Suspicious", ar: "مشبوه" },
  confirmed_fake: { en: "Confirmed fake", ar: "احتيال مؤكد" },
  not_verified: { en: "Not verified", ar: "غير موثّق" },
};

export interface FlagContext {
  // The official address a look-alike imitates, when known.
  official?: string | null;
  // Language of the checked message. Matched words are quoted only in their own language.
  language?: "en" | "ar";
}

const EXPLANATIONS: Record<RedFlagCategory, Bilingual> = {
  urgency: {
    en: "Scammers rush you so you do not stop to check.",
    ar: "يستعجلك المحتالون حتى لا تتوقف للتحقق.",
  },
  threat_penalty: {
    en: "Threats of losing something are a common pressure tactic.",
    ar: "التهديد بخسارة شيء ما أسلوب ضغط شائع.",
  },
  reward_lure: {
    en: "Scammers promise refunds or prizes you were not expecting.",
    ar: "يعد المحتالون باسترداد أموال أو جوائز لم تكن تتوقعها.",
  },
  payment_request: {
    en: "Government bodies do not ask for card details through a link in a message.",
    ar: "الجهات الحكومية لا تطلب بيانات البطاقة عبر رابط في رسالة.",
  },
  credential_request: {
    en: "Never share a password, a one-time code, or ID details through a message.",
    ar: "لا تشارك كلمة المرور أو رمز التحقق أو بيانات الهوية عبر رسالة أبداً.",
  },
  suspicious_link: {
    en: "This link is not on the official list. Check where it leads before you open it.",
    ar: "هذا الرابط ليس في القائمة الرسمية. تحقق من وجهته قبل فتحه.",
  },
  lookalike_domain: {
    en: "This address looks like an official one but is not.",
    ar: "هذا العنوان يشبه العنوان الرسمي لكنه ليس رسمياً.",
  },
  sender_mismatch: {
    en: "The sender is not one of the official sender names.",
    ar: "المرسل ليس من أسماء المرسلين الرسمية.",
  },
  unofficial_channel: {
    en: "Government bodies do not write from personal numbers or free email accounts.",
    ar: "الجهات الحكومية لا تراسل من أرقام شخصية أو حسابات بريد مجانية.",
  },
  shortened_link: {
    en: "A shortened link hides the real address.",
    ar: "الرابط المختصر يخفي العنوان الحقيقي.",
  },
  hidden_characters: {
    en: "Hidden characters can disguise what a message really says.",
    ar: "الأحرف المخفية قد تموّه ما تقوله الرسالة فعلاً.",
  },
  seal_missing: {
    en: "Messages from this department carry a Burhan code. This one does not.",
    ar: "رسائل هذه الدائرة تحمل رمز برهان. هذه الرسالة لا تحمله.",
  },
  seal_mismatch: SEAL_MISMATCH_MESSAGE,
};

const SEAL_FAILURE_TEXT: Record<string, Bilingual> = {
  seal_text_mismatch: SEAL_MISMATCH_MESSAGE,
  seal_sender_mismatch: {
    en: "Seal does not match the sender. This is likely a scam.",
    ar: "الختم لا يطابق المرسل. يُرجّح أنها احتيال.",
  },
  seal_expired: { en: "This code has expired.", ar: "انتهت صلاحية هذا الرمز." },
  seal_revoked: {
    en: "This code was withdrawn by the issuer.",
    ar: "سحبت الجهة المصدرة هذا الرمز.",
  },
  seal_unknown: {
    en: "Burhan does not know this code. This is likely a scam.",
    ar: "برهان لا يعرف هذا الرمز. يُرجّح أنها احتيال.",
  },
};

// One sentence shown when the user taps a highlight.
export function flagExplanation(
  flag: RedFlag,
  context: FlagContext = {},
): Bilingual {
  if (flag.category === "lookalike_domain" && context.official) {
    return {
      en: `This address looks like an official one but is not. The official address is ${context.official}.`,
      ar: `هذا العنوان يشبه العنوان الرسمي لكنه ليس رسمياً. العنوان الرسمي هو ${context.official}.`,
    };
  }
  if (flag.category === "seal_mismatch") {
    return SEAL_FAILURE_TEXT[flag.reason_code] ?? SEAL_MISMATCH_MESSAGE;
  }
  return EXPLANATIONS[flag.category];
}

// One short reason for the reasons list.
export function flagReason(
  flag: RedFlag,
  context: FlagContext = {},
): Bilingual {
  switch (flag.category) {
    case "lookalike_domain":
      return context.official
        ? {
            en: `The address imitates the official one, ${context.official}.`,
            ar: `العنوان يقلد العنوان الرسمي ${context.official}.`,
          }
        : {
            en: "The address imitates an official one.",
            ar: "العنوان يقلد عنواناً رسمياً.",
          };
    case "urgency": {
      const quoted = flag.reason_code === "urgency_deadline";
      return {
        en:
          quoted && context.language !== "ar"
            ? `It pushes you to act ${flag.matched_text.toLowerCase()}.`
            : "It pushes you to act fast.",
        ar:
          quoted && context.language === "ar"
            ? `تضغط عليك للتصرف ${flag.matched_text}.`
            : "تضغط عليك للتصرف بسرعة.",
      };
    }
    case "reward_lure":
      return flag.reason_code === "reward_refund"
        ? {
            en: "It promises an unexpected refund.",
            ar: "تعدك باسترداد مالي غير متوقع.",
          }
        : {
            en: "It promises a prize or money you were not expecting.",
            ar: "تعدك بجائزة أو مال لم تكن تتوقعه.",
          };
    case "threat_penalty":
      return {
        en: "It threatens a loss if you do not act.",
        ar: "تهددك بخسارة إن لم تتصرف.",
      };
    case "payment_request":
      return {
        en: "It asks you to pay or to enter card details.",
        ar: "تطلب منك الدفع أو إدخال بيانات البطاقة.",
      };
    case "credential_request":
      return {
        en: "It asks for a password, a one-time code, or ID details.",
        ar: "تطلب كلمة مرور أو رمز تحقق أو بيانات هوية.",
      };
    case "suspicious_link":
      return {
        en: `The link ${flag.matched_text} is not on the official list.`,
        ar: `الرابط ${flag.matched_text} ليس في القائمة الرسمية.`,
      };
    case "shortened_link":
      return {
        en: "A shortened link hides where it really goes.",
        ar: "رابط مختصر يخفي وجهته الحقيقية.",
      };
    case "seal_missing":
      return NO_SEAL_MESSAGE;
    case "seal_mismatch":
      return SEAL_FAILURE_TEXT[flag.reason_code] ?? SEAL_MISMATCH_MESSAGE;
    default:
      return EXPLANATIONS[flag.category];
  }
}

const INDICATOR_NOUN: Record<string, Bilingual> = {
  domain: { en: "link", ar: "الرابط" },
  url: { en: "link", ar: "الرابط" },
  phone: { en: "number", ar: "الرقم" },
  sms_sender: { en: "sender name", ar: "اسم المرسل" },
  iban: { en: "account", ar: "الحساب" },
  email: { en: "email address", ar: "عنوان البريد" },
};

export const REASONS = {
  confirmedIndicator(
    type: string,
    value: string,
    caseRef: string | null,
  ): Bilingual {
    const noun = INDICATOR_NOUN[type] ?? { en: "item", ar: "العنصر" };
    return caseRef
      ? {
          en: `The ${noun.en} ${value} was confirmed as fake by a government analyst (case ${caseRef}).`,
          ar: `أكد محلل حكومي أن ${noun.ar} ${value} مزيف (القضية ${caseRef}).`,
        }
      : {
          en: `The ${noun.en} ${value} was confirmed as fake by a government analyst.`,
          ar: `أكد محلل حكومي أن ${noun.ar} ${value} مزيف.`,
        };
  },
  officialMatch(value: string, entity: Bilingual): Bilingual {
    return {
      en: `${value} is an official channel of ${entity.en}.`,
      ar: `${value} قناة رسمية تابعة لـ ${entity.ar}.`,
    };
  },
  sealValid(entity: Bilingual): Bilingual {
    return {
      en: `The Burhan code matches the message issued by ${entity.en}.`,
      ar: `رمز برهان يطابق الرسالة الصادرة عن ${entity.ar}.`,
    };
  },
  listedUnverified(value: string): Bilingual {
    return {
      en: `${value} is listed in the Directory but is not verified yet (demo placeholder).`,
      ar: `${value} مدرج في الدليل لكنه غير موثّق بعد (بيانات تجريبية).`,
    };
  },
  notInRegistry: {
    en: "Nothing in this message matches an official channel in the Registry.",
    ar: "لا شيء في هذه الرسالة يطابق قناة رسمية في السجل.",
  } satisfies Bilingual,
};

export const SUMMARIES = {
  registryMatch(entity: Bilingual | null): Bilingual {
    return entity
      ? {
          en: `Everything in this message points to official channels of ${entity.en}.`,
          ar: `كل ما في هذه الرسالة يشير إلى قنوات رسمية تابعة لـ ${entity.ar}.`,
        }
      : {
          en: "Everything in this message points to official channels.",
          ar: "كل ما في هذه الرسالة يشير إلى قنوات رسمية.",
        };
  },
  confirmedFake(entity: Bilingual | null): Bilingual {
    return entity
      ? {
          en: `This message is part of a confirmed scam campaign pretending to be the ${entity.en}.`,
          ar: `هذه الرسالة جزء من حملة احتيال مؤكدة تنتحل صفة ${entity.ar}.`,
        }
      : {
          en: "This matches a scam that a government analyst has confirmed.",
          ar: "هذا يطابق احتيالاً أكده محلل حكومي.",
        };
  },
  suspiciousHigh: {
    en: "This has strong signs of a scam. Do not open the link or share any details.",
    ar: "في هذه الرسالة علامات قوية على الاحتيال. لا تفتح الرابط ولا تشارك أي بيانات.",
  } satisfies Bilingual,
  suspicious: {
    en: "This has warning signs of a scam. Check with the official channel before you act.",
    ar: "في هذه الرسالة علامات تحذير من الاحتيال. تحقق من القناة الرسمية قبل أن تتصرف.",
  } satisfies Bilingual,
  notVerified: {
    en: "Burhan found no strong warning signs, but this is not a verified official message.",
    ar: "لم يجد برهان علامات تحذير قوية، لكن هذه ليست رسالة رسمية موثقة.",
  } satisfies Bilingual,
};
