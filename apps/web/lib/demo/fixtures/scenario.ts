// Canonical demo texts and values from docs/design/DEMO_FACTS.md.
// Everything here is simulated demo data.

export const HERO_CASE_REF = "BRH-2026-0107";
export const HERO_CASE_ID = "case-0107";
export const HERO_DOMAIN = "fujairah-refund.com";
export const SISTER_DOMAINS = ["fujairah-fees.net", "fujairahpay.com"] as const;
export const HERO_SENDER_ID = "FUJ-FINANCE";
export const HERO_PHONES = ["+971505550101", "+971505550102"] as const;
// Fails the IBAN check digits on purpose, so it can never match a real account.
export const HERO_IBAN = "AE000000000000000000001";
// From the documentation range 203.0.113.0/24.
export const HERO_SERVER_IP = "203.0.113.24";

export const HERO_SMS_EN =
  "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours or it will be cancelled: https://fujairah-refund.com/claim";

export const HERO_SMS_AR =
  "دائرة المالية بالفجيرة: لديك استرداد رسوم معلق بقيمة 350 درهماً. طالب به خلال 24 ساعة وإلا سيتم إلغاؤه: https://fujairah-refund.com/claim";

export const GENUINE_SEAL_CODE = "7K4Q-2M9X";
export const EXPIRED_SEAL_CODE = "3H8D-5T2W";
export const UNKNOWN_SEAL_CODE = "9ZZZ-0000";
export const OFFICIAL_SENDER_ID = "FujFinance";

export const GENUINE_SEALED_TEXT =
  "Fujairah Finance Department: Your trade licence fee of AED 1,200 is due on 30 Nov 2026. Pay only through fujairah.ae.";
export const GENUINE_SEALED_SMS = `${GENUINE_SEALED_TEXT} Burhan code: ${GENUINE_SEAL_CODE}`;

export const EXPIRED_SEALED_TEXT =
  "Fujairah Finance Department: Your fee statement for October 2026 is ready. View it only through fujairah.ae.";

// The copy attack: the scam text with a real code pasted on the end.
export const COPY_ATTACK_SMS = `${HERO_SMS_EN} Burhan code: ${GENUINE_SEAL_CODE}`;

// A sister-site scam. Suspicious until an analyst adds the sister domains to the case.
export const SISTER_SCAM_SMS =
  "Fujairah Finance: update your payment details to receive your refund: https://fujairahpay.com/update";

export const LEGAL_BASIS_LINE =
  "Legal basis: to be confirmed by the Fujairah Finance Department legal team";

export const BASELINE_NOTE =
  "Assumed baseline for the demo. To be validated in the pilot.";

// Citizen report wording, with small variations. The first of each language is the hero text.
export const HERO_REPORT_TEXTS_EN = [
  HERO_SMS_EN,
  "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours or it will be cancelled: fujairah-refund.com/claim",
  "FUJAIRAH FINANCE: Your fee refund of AED 350 is waiting. Claim within 24 hours or it will be cancelled https://fujairah-refund.com/claim",
  "Fujairah Finance Department: your fee refund of AED 350 is ready. Confirm your card details within 24 hours: https://fujairah-refund.com/claim",
  "Dear customer, Fujairah Finance Dept owes you a fee refund of AED 350. Claim today or it will be cancelled: https://fujairah-refund.com/claim",
] as const;

export const HERO_REPORT_TEXTS_AR = [
  HERO_SMS_AR,
  "دائرة المالية بالفجيرة: لديك استرداد رسوم بقيمة 350 درهماً. طالب به خلال 24 ساعة: https://fujairah-refund.com/claim",
  "عزيزي العميل، لديك استرداد رسوم معلق من دائرة المالية بالفجيرة. أكد بيانات بطاقتك خلال 24 ساعة وإلا سيتم إلغاؤه: fujairah-refund.com/claim",
] as const;

// Minutes before "now" for the hero timeline (DEMO_FACTS: demo now is 14:30).
export const HERO_TIMELINE_MINUTES_AGO = {
  domain_registered: 59 * 60 + 18, // 8 Nov 03:12
  certificate_first_seen: 58 * 60 + 28, // 8 Nov 04:02
  first_live: 6 * 60 + 16, // 08:14
  first_report: 5 * 60 + 59, // 08:31
  case_opened: 5 * 60 + 57, // 08:33
  triage_started: 3 * 60 + 10,
  verified: 25, // 14:05
} as const;
