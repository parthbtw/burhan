// Entities and official channels for the demo Registry and Directory (DEMO_FACTS.md).
// Rule 3.5.7: a channel counts as verified only with a source URL and a verification date.
// Everything else is a "Demo placeholder" and never proves that a message is official.
import type { ChannelType } from "../types";

export interface EntityFixture {
  slug: string;
  name_en: string;
  name_ar: string;
  short_name_en: string;
  short_name_ar: string;
  emirate: string | null;
  entity_type: string;
  website_url: string | null;
  seal_adopted: boolean;
  is_pilot: boolean;
  source_url: string | null;
  verified_at: string | null;
  aliases: string[];
}

export interface ChannelFixture {
  entity_slug: string;
  channel_type: ChannelType;
  value: string;
  display_value: string;
  label_en?: string;
  label_ar?: string;
  platform?: string;
  owner_name?: string;
  owner_role?: string;
  source_url: string | null;
  verified_at: string | null;
  is_placeholder: boolean;
  // Days from "now" until the renewal reminder, for the lifecycle view.
  renewal_in_days?: number;
}

const FUJAIRAH_SOURCE =
  "https://fujairah.ae/en/pages/FrequentlyAskedQuestions.aspx";
// Verified on 9 Nov 2026 (DEMO_FACTS.md).
const FUJAIRAH_VERIFIED_AT = "2026-11-09T00:00:00+04:00";
// Federal websites and hotlines checked on 10 Nov 2026 against the live official pages (task T1.02).
// A .gov.ae site counts as its own source because .gov.ae names are issued only to government entities;
// UAE Pass is confirmed through the federal portal u.ae, which links to uaepass.ae.
const FEDERAL_VERIFIED_AT = "2026-11-10T00:00:00+04:00";
const MOF_SOURCE = "https://mof.gov.ae/en/home/";
const FTA_SOURCE = "https://tax.gov.ae/en/default.aspx";
const TDRA_SOURCE = "https://tdra.gov.ae/en";
const UAE_PASS_SOURCE =
  "https://u.ae/en/about-the-uae/digital-uae/digital-transformation/platforms-and-apps/the-uae-pass-app";

export const ENTITY_FIXTURES: EntityFixture[] = [
  {
    slug: "fujairah-finance",
    name_en: "Government of Fujairah Finance Department",
    name_ar: "دائرة المالية بحكومة الفجيرة",
    short_name_en: "Fujairah Finance Department",
    short_name_ar: "دائرة المالية بحكومة الفجيرة",
    emirate: "Fujairah",
    entity_type: "local_government_department",
    website_url: "https://fujairah.ae",
    seal_adopted: true,
    is_pilot: true,
    source_url: FUJAIRAH_SOURCE,
    verified_at: FUJAIRAH_VERIFIED_AT,
    aliases: [
      "government of fujairah finance department",
      "fujairah finance department",
      "fujairah finance dept",
      "fujairah finance",
      "finance department of fujairah",
      "دائرة المالية بحكومة الفجيرة",
      "دائرة المالية بالفجيرة",
      "دائرة المالية في الفجيرة",
      "مالية الفجيرة",
    ],
  },
  {
    slug: "fujairah-government",
    name_en: "Fujairah Government Portal",
    name_ar: "بوابة حكومة الفجيرة",
    short_name_en: "Fujairah Government Portal",
    short_name_ar: "بوابة حكومة الفجيرة",
    emirate: "Fujairah",
    entity_type: "government_portal",
    website_url: "https://fujairah.ae",
    seal_adopted: false,
    is_pilot: false,
    source_url: FUJAIRAH_SOURCE,
    verified_at: FUJAIRAH_VERIFIED_AT,
    aliases: ["fujairah government", "حكومة الفجيرة"],
  },
  {
    slug: "ministry-of-finance",
    name_en: "Ministry of Finance",
    name_ar: "وزارة المالية",
    short_name_en: "Ministry of Finance",
    short_name_ar: "وزارة المالية",
    emirate: null,
    entity_type: "federal_ministry",
    website_url: "https://mof.gov.ae",
    seal_adopted: false,
    is_pilot: false,
    source_url: MOF_SOURCE,
    verified_at: FEDERAL_VERIFIED_AT,
    aliases: [],
  },
  {
    slug: "federal-tax-authority",
    name_en: "Federal Tax Authority",
    name_ar: "الهيئة الاتحادية للضرائب",
    short_name_en: "Federal Tax Authority",
    short_name_ar: "الهيئة الاتحادية للضرائب",
    emirate: null,
    entity_type: "federal_authority",
    website_url: "https://tax.gov.ae",
    seal_adopted: false,
    is_pilot: false,
    source_url: FTA_SOURCE,
    verified_at: FEDERAL_VERIFIED_AT,
    aliases: [],
  },
  {
    slug: "tdra",
    name_en:
      "Telecommunications and Digital Government Regulatory Authority (TDRA)",
    name_ar: "هيئة تنظيم الاتصالات والحكومة الرقمية",
    short_name_en: "TDRA",
    short_name_ar: "هيئة تنظيم الاتصالات والحكومة الرقمية",
    emirate: null,
    entity_type: "federal_authority",
    website_url: "https://tdra.gov.ae",
    seal_adopted: false,
    is_pilot: false,
    source_url: TDRA_SOURCE,
    verified_at: FEDERAL_VERIFIED_AT,
    aliases: [],
  },
  {
    slug: "uae-pass",
    name_en: "UAE Pass",
    name_ar: "الهوية الرقمية (UAE Pass)",
    short_name_en: "UAE Pass",
    short_name_ar: "الهوية الرقمية",
    emirate: null,
    entity_type: "digital_identity_service",
    website_url: "https://uaepass.ae",
    seal_adopted: false,
    is_pilot: false,
    source_url: UAE_PASS_SOURCE,
    verified_at: FEDERAL_VERIFIED_AT,
    aliases: [],
  },
];

export const CHANNEL_FIXTURES: ChannelFixture[] = [
  {
    entity_slug: "fujairah-finance",
    channel_type: "website_url",
    value: "https://fujairah.ae",
    display_value: "fujairah.ae",
    label_en: "Official Fujairah Government portal",
    label_ar: "البوابة الرسمية لحكومة الفجيرة",
    owner_name: "Digital services team (demo)",
    owner_role: "Channel owner",
    source_url: FUJAIRAH_SOURCE,
    verified_at: FUJAIRAH_VERIFIED_AT,
    is_placeholder: false,
  },
  {
    entity_slug: "fujairah-finance",
    channel_type: "sms_sender_id",
    value: "FUJFINANCE",
    display_value: "FujFinance",
    label_en: "SMS sender name",
    label_ar: "اسم مرسل الرسائل النصية",
    owner_name: "Customer communications team (demo)",
    owner_role: "Channel owner",
    source_url: null,
    verified_at: null,
    is_placeholder: true,
    renewal_in_days: 45,
  },
  {
    entity_slug: "fujairah-finance",
    channel_type: "phone_number",
    // No number is shown until a real hotline is verified with a source.
    value: "placeholder:fujairah-finance-hotline",
    display_value: "Demo placeholder",
    label_en: "Hotline",
    label_ar: "الخط الساخن",
    source_url: null,
    verified_at: null,
    is_placeholder: true,
  },
  {
    entity_slug: "fujairah-government",
    channel_type: "domain",
    value: "fujairah.ae",
    display_value: "fujairah.ae",
    label_en: "Fujairah Government Portal",
    label_ar: "بوابة حكومة الفجيرة",
    owner_name: "Portal team (demo)",
    owner_role: "Channel owner",
    source_url: FUJAIRAH_SOURCE,
    verified_at: FUJAIRAH_VERIFIED_AT,
    is_placeholder: false,
  },
  ...(
    [
      ["ministry-of-finance", "mof.gov.ae", MOF_SOURCE],
      ["federal-tax-authority", "tax.gov.ae", FTA_SOURCE],
      ["tdra", "tdra.gov.ae", TDRA_SOURCE],
      ["uae-pass", "uaepass.ae", UAE_PASS_SOURCE],
    ] as const
  ).map(([entity_slug, domain, source_url]): ChannelFixture => ({
    entity_slug,
    channel_type: "website_url",
    value: `https://${domain}`,
    display_value: domain,
    label_en: "Website",
    label_ar: "الموقع الإلكتروني",
    source_url,
    verified_at: FEDERAL_VERIFIED_AT,
    is_placeholder: false,
  })),
  // Toll-free numbers as printed on each entity's own site (checked 10 Nov 2026).
  ...(
    [
      [
        "fujairah-government",
        "800385",
        "800385",
        FUJAIRAH_SOURCE,
        "2026-11-10T00:00:00+04:00",
      ],
      [
        "ministry-of-finance",
        "800533336",
        "800533336",
        MOF_SOURCE,
        FEDERAL_VERIFIED_AT,
      ],
      [
        "federal-tax-authority",
        "80082923",
        "80082923",
        FTA_SOURCE,
        FEDERAL_VERIFIED_AT,
      ],
      ["tdra", "80012", "800 12", TDRA_SOURCE, FEDERAL_VERIFIED_AT],
    ] as const
  ).map(
    ([
      entity_slug,
      value,
      display_value,
      source_url,
      verified_at,
    ]): ChannelFixture => ({
      entity_slug,
      channel_type: "phone_number",
      value,
      display_value,
      label_en: "Toll-free number",
      label_ar: "الرقم المجاني",
      source_url,
      verified_at,
      is_placeholder: false,
    }),
  ),
];
