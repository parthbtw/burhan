// Public warnings, open data sources, and KPI baselines for the demo (DEMO_FACTS.md).
import type { DataSourceRow, KpiBaselineRow } from "../types";
import { BASELINE_NOTE } from "./scenario";

export const FEE_REFUND_WARNING = {
  title_en: "Fake fee refund messages",
  title_ar: "رسائل استرداد رسوم مزيفة",
  body_en:
    "Messages offering a fee refund from the Fujairah Finance Department are fake. Do not open the link or enter card details. The department never asks for payment by SMS link. Check any message in Burhan.",
  // Arabic copy is a draft until a native speaker reviews it.
  body_ar:
    "الرسائل التي تعرض استرداد رسوم من دائرة المالية بحكومة الفجيرة مزيفة. لا تفتح الرابط ولا تدخل بيانات البطاقة. الدائرة لا تطلب الدفع عبر رابط في رسالة نصية أبداً. تحقق من أي رسالة في برهان.",
  emirate: "Fujairah",
  service: "Fees and refunds",
} as const;

export const PARKING_FINE_WARNING = {
  title_en: "Fake parking fine messages",
  title_ar: "رسائل مخالفات مواقف مزيفة",
  body_en:
    "Messages asking you to pay a parking fine through a link are fake. Do not open the link. Pay fines only through official channels. Check any message in Burhan.",
  body_ar:
    "الرسائل التي تطلب منك دفع مخالفة مواقف عبر رابط مزيفة. لا تفتح الرابط. ادفع المخالفات عبر القنوات الرسمية فقط. تحقق من أي رسالة في برهان.",
  emirate: "Fujairah",
  service: "Fines",
} as const;

// Open government data retrieved on 10 Nov 2026 (task T1.10). Cards with the raw files:
// data/open-data/<slug>/README.md and data/cards/open-data.md.
export const FUJAIRAH_POPULATION_2024 = 314_829;
export const UAE_MOBILE_SUBSCRIPTIONS_PER_100_DEC_2025 = 255.6;
// Assumes the national subscription rate applies to Fujairah (the TDRA data has no emirate split).
export const FUJAIRAH_MOBILE_SUBSCRIPTIONS_ESTIMATE = Math.round(
  (FUJAIRAH_POPULATION_2024 * UAE_MOBILE_SUBSCRIPTIONS_PER_100_DEC_2025) / 100,
);

export const DATA_SOURCE_FIXTURES: DataSourceRow[] = [
  {
    id: "ds-fujairah-statistics",
    name: "Population Statistics 2024: population by nationality and sex, and density by area",
    portal: "Fujairah Statistics Center",
    url: "https://www.fscfuj.gov.ae/population2024/",
    publisher: "Fujairah Statistics Center, Government of Fujairah",
    coverage: "Emirate of Fujairah, 2024 release",
    last_updated: "Not stated by the publisher",
    retrieved_at: "2026-11-10",
    used_for: `Impact estimate: ${FUJAIRAH_POPULATION_2024.toLocaleString("en-US")} Fujairah residents can receive a fake government SMS and check it in Burhan Verify`,
    license_note:
      "No licence stated on the page; published by a government statistics office. Cited, copy kept in data/open-data/fujairah-population-2024",
    status: "retrieved",
  },
  {
    id: "ds-bayanat",
    name: "Mobile Subscriptions per 100 inhabitants, monthly, 2011 to 2025",
    portal: "Bayanat",
    url: "https://bayanat.ae/en/Datasets/Dataset-info?id=fR0jjw_3Wxisxu3-p7MIE4ThvxrJIOG48qhHejdesIA",
    publisher:
      "Telecommunications and Digital Government Regulatory Authority (TDRA)",
    coverage: "United Arab Emirates, national, January 2011 to December 2025",
    last_updated: "2026-05-12",
    retrieved_at: "2026-11-10",
    used_for: `Reach of SMS scams: ${UAE_MOBILE_SUBSCRIPTIONS_PER_100_DEC_2025} subscriptions per 100 people (Dec 2025). Estimate, assuming the national rate: about ${FUJAIRAH_MOBILE_SUBSCRIPTIONS_ESTIMATE.toLocaleString("en-US")} mobile subscriptions in Fujairah`,
    license_note:
      "Creative Commons Attribution 4.0 (stated on the dataset page)",
    status: "retrieved",
  },
];

export const KPI_BASELINE_FIXTURES: KpiBaselineRow[] = [
  {
    metric: "time_to_identify",
    value_hours: 20.0,
    label: "Median time to identify",
    source_note: BASELINE_NOTE,
  },
  {
    metric: "exposure_period",
    value_hours: 24.8,
    label: "Median exposure period",
    source_note: BASELINE_NOTE,
  },
];
