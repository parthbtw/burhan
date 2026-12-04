// What Verify shows for each Burhan Seal result.
// Arabic copy is a draft until a native speaker reviews it.
import type { Bilingual, SealResult } from "@/lib/contracts";

export const SEAL_MISMATCH_MESSAGE: Bilingual = {
  en: "Seal does not match. This is likely a scam.",
  ar: "الختم لا يطابق هذه الرسالة. يُرجّح أنها احتيال.",
};

export const NO_SEAL_MESSAGE: Bilingual = {
  en: "Government messages carry a Burhan Seal. This one does not.",
  ar: "الرسائل الحكومية تحمل ختم برهان. هذه الرسالة لا تحمله.",
};

const SUSPICIOUS_TITLE: Bilingual = { en: "Suspicious", ar: "مشبوه" };

export function sealCopy(
  result: SealResult,
  entity: Bilingual | null,
): { title: Bilingual; message: Bilingual } {
  const name = entity ?? { en: "the issuer", ar: "الجهة المصدرة" };
  switch (result) {
    case "valid_match":
      return {
        title: { en: "Verified official", ar: "رسمي وموثّق" },
        message: {
          en: `Verified by ${name.en}`,
          ar: `موثّق من ${name.ar}`,
        },
      };
    case "valid_code_only":
      return {
        title: {
          en: "Code found. Compare the message",
          ar: "الرمز صحيح. قارن الرسالة",
        },
        message: {
          en: `This code was issued by ${name.en}. Compare your message with the original below. If they differ, it is a scam.`,
          ar: `هذا الرمز صادر عن ${name.ar}. قارن رسالتك بالرسالة الأصلية أدناه. إذا اختلفتا فهي احتيال.`,
        },
      };
    case "text_mismatch":
      return { title: SUSPICIOUS_TITLE, message: SEAL_MISMATCH_MESSAGE };
    case "sender_mismatch":
      return {
        title: SUSPICIOUS_TITLE,
        message: {
          en: "Seal does not match the sender. This is likely a scam.",
          ar: "الختم لا يطابق المرسل. يُرجّح أنها احتيال.",
        },
      };
    case "expired":
      return {
        title: SUSPICIOUS_TITLE,
        message: {
          en: "This code has expired.",
          ar: "انتهت صلاحية هذا الرمز.",
        },
      };
    case "revoked":
      return {
        title: SUSPICIOUS_TITLE,
        message: {
          en: "This code was withdrawn by the issuer.",
          ar: "سحبت الجهة المصدرة هذا الرمز.",
        },
      };
    case "unknown":
      return {
        title: SUSPICIOUS_TITLE,
        message: {
          en: "Burhan does not know this code. This is likely a scam.",
          ar: "برهان لا يعرف هذا الرمز. يُرجّح أنها احتيال.",
        },
      };
    case "no_seal_gov_claim":
      return { title: SUSPICIOUS_TITLE, message: NO_SEAL_MESSAGE };
  }
}
