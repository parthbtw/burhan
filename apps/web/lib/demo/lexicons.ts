// English and Arabic red-flag phrases for the demo analyzer.
// Stand-in for the engine's YAML lexicons (Phase 2). Patterns run on the normalized text:
// lower case, unified alef forms, no Arabic marks, ASCII digits.
import type { RedFlagCategory, Severity } from "@/lib/contracts";
import { foldForMatching } from "./text-normalize";

export interface LexiconRule {
  category: RedFlagCategory;
  severity: Severity;
  reason_code: string;
  pattern: RegExp;
}

// \b does not work for Arabic letters, so word edges are written with Unicode classes.
const EDGE_BEFORE = "(?<![\\p{L}\\p{N}])";
const EDGE_AFTER = "(?![\\p{L}\\p{N}])";
const AMOUNT = "\\d[\\d,]*(?:\\.\\d+)?";

function rule(
  category: RedFlagCategory,
  severity: Severity,
  reason_code: string,
  source: string,
): LexiconRule {
  return {
    category,
    severity,
    reason_code,
    pattern: new RegExp(`${EDGE_BEFORE}(?:${source})${EDGE_AFTER}`, "gu"),
  };
}

// Arabic sources are written naturally and folded the same way as the message text.
function arabic(
  category: RedFlagCategory,
  severity: Severity,
  reason_code: string,
  source: string,
): LexiconRule {
  return rule(category, severity, reason_code, foldForMatching(source));
}

const ARABIC_WORD = "[\\u0621-\\u064a]*";

export const LEXICON_RULES: LexiconRule[] = [
  // Urgency: pressure to act fast.
  rule(
    "urgency",
    "medium",
    "urgency_deadline",
    "within\\s+\\d+\\s+(?:hours?|hrs?|minutes?|mins?|days?)",
  ),
  rule(
    "urgency",
    "medium",
    "urgency_now",
    "immediately|urgent(?:ly)?|right\\s+now|as\\s+soon\\s+as\\s+possible|last\\s+chance|final\\s+(?:notice|reminder|warning)|today\\s+only|before\\s+midnight|expires?\\s+(?:today|soon|tonight)",
  ),
  arabic(
    "urgency",
    "medium",
    "urgency_deadline",
    "خلال\\s+\\d+\\s+(?:ساعة|ساعات|دقيقة|دقائق|يوم|أيام)",
  ),
  arabic(
    "urgency",
    "medium",
    "urgency_now",
    "فورا|عاجل|حالا|آخر\\s+فرصة|في\\s+أسرع\\s+وقت|إشعار\\s+أخير|اليوم\\s+فقط",
  ),

  // Threat or penalty.
  rule(
    "threat_penalty",
    "medium",
    "threat_cancellation",
    "(?:it|(?:your|the)\\s+\\w+(?:\\s+\\w+)?)\\s+will\\s+be\\s+(?:cancell?ed|suspended|blocked|closed|deactivated|terminated|frozen|disconnected)",
  ),
  rule(
    "threat_penalty",
    "medium",
    "threat_legal",
    "legal\\s+action|court\\s+(?:case|order)|travel\\s+ban|blacklist(?:ed)?|arrest\\s+warrant|penalt(?:y|ies)\\s+will\\s+apply|additional\\s+fines?",
  ),
  arabic(
    "threat_penalty",
    "medium",
    "threat_cancellation",
    `سيتم\\s+(?:إلغا|إيقاف|تعليق|حظر|إغلاق|تجميد)${ARABIC_WORD}`,
  ),
  arabic(
    "threat_penalty",
    "medium",
    "threat_legal",
    "إجراء\\s+قانوني|إجراءات\\s+قانونية|منع\\s+السفر|غرامة\\s+إضافية|غرامات\\s+إضافية",
  ),

  // Reward lure: refund, prize, unexpected money.
  rule(
    "reward_lure",
    "medium",
    "reward_refund",
    `(?:fee\\s+|tax\\s+)?refund(?:\\s+of\\s+(?:aed|dhs?|dirhams?)\\s*${AMOUNT})?`,
  ),
  rule(
    "reward_lure",
    "medium",
    "reward_prize",
    "you\\s+(?:have\\s+)?won|cash\\s+prize|prize\\s+of|lucky\\s+winner|cashback|unclaimed\\s+(?:funds?|money|amount)|compensation\\s+of",
  ),
  arabic(
    "reward_lure",
    "medium",
    "reward_refund",
    `استرداد(?:\\s+رسوم)?(?:\\s+معلق)?(?:\\s+بقيمة\\s+${AMOUNT}\\s*(?:درهما|درهم))?`,
  ),
  arabic(
    "reward_lure",
    "medium",
    "reward_prize",
    "ربحت|جائزة\\s+نقدية|مبروك\\s+لقد|تعويض\\s+مالي|مبلغ\\s+غير\\s+مستلم",
  ),

  // Payment request.
  rule(
    "payment_request",
    "high",
    "payment_now",
    "pay\\s+(?:now|immediately|here|today)|make\\s+(?:a\\s+|the\\s+)?payment\\s+(?:now|here|today)|settle\\s+(?:the|your)\\s+(?:fee|fees|fine|fines|amount)\\s+(?:now|here|today)",
  ),
  rule(
    "payment_request",
    "high",
    "payment_card",
    "card\\s+(?:number|details)|cvv|bank\\s+details|payment\\s+details|enter\\s+your\\s+card|confirm\\s+your\\s+card",
  ),
  arabic(
    "payment_request",
    "high",
    "payment_now",
    "ادفع\\s+الآن|سدد\\s+الآن|ادفع\\s+فورا",
  ),
  arabic(
    "payment_request",
    "high",
    "payment_card",
    "رقم\\s+البطاقة|بيانات\\s+البطاقة|بيانات\\s+بطاقتك|بيانات\\s+الدفع|تفاصيل\\s+الدفع",
  ),

  // Credential request.
  rule(
    "credential_request",
    "high",
    "credential_code",
    "otp|one[\\s-]time\\s+(?:code|password|passcode|pin)|verification\\s+code|security\\s+code",
  ),
  rule(
    "credential_request",
    "high",
    "credential_login",
    "password|uae\\s+pass\\s+(?:login|details|password|account)|emirates\\s+id\\s+number|(?:confirm|verify)\\s+your\\s+(?:identity|account|login)",
  ),
  arabic(
    "credential_request",
    "high",
    "credential_code",
    "رمز\\s+التحقق|الرمز\\s+السري|الرقم\\s+السري|رمز\\s+الأمان",
  ),
  arabic(
    "credential_request",
    "high",
    "credential_login",
    "كلمة\\s+المرور|رقم\\s+الهوية|تأكيد\\s+هويتك|تأكيد\\s+حسابك",
  ),
];
