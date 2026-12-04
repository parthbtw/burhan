// Look-alike Watch candidates for fujairah.ae (DEMO_FACTS.md, Look-alike Watch).
// Rule 3.5.3: every name here had no DNS record (NXDOMAIN) when checked on 10 Nov 2026.
// Check again before the pitch. Registration, website, and certificate details are simulated.
import type { LookalikeRisk } from "../types";

export const LOOKALIKE_OFFICIAL_DOMAIN = "fujairah.ae";
export const LOOKALIKE_ENTITY_SLUG = "fujairah-finance";
export const LOOKALIKES_CHECKED_ON = "2026-11-10";
export const SIMULATED_REGISTRAR = "Domain Registrar (simulated)";

export interface LookalikeFixture {
  candidate: string;
  fuzzer: string;
  risk: LookalikeRisk;
  defensive?: boolean;
  // Hours before "now". Omitted means not registered.
  registered_hours_ago?: number;
  has_dns?: boolean;
  has_mx?: boolean;
  has_website?: boolean;
  cert_hours_ago?: number;
  page_title?: string;
  // Risk changes after the first listing: [hours ago, new risk].
  changes?: Array<[number, LookalikeRisk]>;
}

export const LOOKALIKE_FIXTURES: LookalikeFixture[] = [
  {
    candidate: "fujairah-refund.com",
    fuzzer: "combosquat",
    risk: "critical",
    registered_hours_ago: 59.3,
    has_dns: true,
    has_website: true,
    cert_hours_ago: 58.47,
    page_title: "Fee Refund Portal",
    changes: [
      [58.47, "warning"],
      [6.27, "critical"],
    ],
  },
  {
    candidate: "fujairah-fees.net",
    fuzzer: "combosquat",
    risk: "warning",
    registered_hours_ago: 52,
    has_dns: true,
    has_mx: true,
    changes: [[30, "warning"]],
  },
  {
    candidate: "fujairahpay.com",
    fuzzer: "combosquat",
    risk: "warning",
    registered_hours_ago: 44,
    has_dns: true,
    has_website: true,
    cert_hours_ago: 20,
    page_title: "Coming soon",
    changes: [[20, "warning"]],
  },
  {
    candidate: "fujairah.com-portal.net",
    fuzzer: "subdomain_abuse",
    risk: "watch",
    registered_hours_ago: 9 * 24,
  },
  {
    candidate: "fujairah-payment.com",
    fuzzer: "combosquat",
    risk: "watch",
    registered_hours_ago: 16 * 24,
  },
  {
    candidate: "fujairah-eservices.com",
    fuzzer: "combosquat",
    risk: "watch",
    registered_hours_ago: 23 * 24,
  },
  {
    candidate: "fujairah-uae-pay.com",
    fuzzer: "combosquat",
    risk: "watch",
    registered_hours_ago: 5 * 24,
  },
  {
    candidate: "fujirah.ae",
    fuzzer: "omission",
    risk: "unregistered",
    defensive: true,
  },
  {
    candidate: "fujairrah.ae",
    fuzzer: "repetition",
    risk: "unregistered",
    defensive: true,
  },
  {
    candidate: "gov-fujairah.com",
    fuzzer: "gov_affix",
    risk: "unregistered",
    defensive: true,
  },
  {
    candidate: "fujairah-finance.net",
    fuzzer: "combosquat",
    risk: "unregistered",
    defensive: true,
  },
  {
    candidate: "fujiarah.ae",
    fuzzer: "transposition",
    risk: "unregistered",
    defensive: true,
  },
  { candidate: "fujairsh.ae", fuzzer: "replacement", risk: "unregistered" },
  { candidate: "fujaiorah.ae", fuzzer: "insertion", risk: "unregistered" },
  {
    candidate: "fuj-airah.ae",
    fuzzer: "hyphenation",
    risk: "unregistered",
    defensive: true,
  },
  {
    candidate: "fujalrah.ae",
    fuzzer: "homoglyph",
    risk: "unregistered",
    defensive: true,
  },
  {
    candidate: "fuja1rah.ae",
    fuzzer: "homoglyph",
    risk: "unregistered",
    defensive: true,
  },
  // Cyrillic "a" in place of the Latin one, shown as punycode.
  {
    candidate: "xn--fujirah-4fg.ae",
    fuzzer: "homoglyph_idn",
    risk: "unregistered",
    defensive: true,
  },
  { candidate: "fujairah-ae.com", fuzzer: "tld_swap", risk: "unregistered" },
  { candidate: "fujairah-pay.net", fuzzer: "combosquat", risk: "unregistered" },
  {
    candidate: "fujairah-fines.com",
    fuzzer: "combosquat",
    risk: "unregistered",
  },
  {
    candidate: "fujairah-portal.net",
    fuzzer: "combosquat",
    risk: "unregistered",
  },
  {
    candidate: "fujairah-secure.net",
    fuzzer: "combosquat",
    risk: "unregistered",
  },
  {
    candidate: "fujairah-verify.com",
    fuzzer: "combosquat",
    risk: "unregistered",
  },
  { candidate: "fujairahgov.net", fuzzer: "gov_affix", risk: "unregistered" },
  {
    candidate: "fujeirah-finance.com",
    fuzzer: "transliteration",
    risk: "unregistered",
  },
  {
    candidate: "fujayrah-gov.com",
    fuzzer: "transliteration",
    risk: "unregistered",
  },
  {
    candidate: "fujaira-fees.com",
    fuzzer: "transliteration",
    risk: "unregistered",
  },
  {
    candidate: "fujairah-finance-gov.com",
    fuzzer: "combosquat",
    risk: "unregistered",
  },
  {
    candidate: "fujairahfinance-refund.com",
    fuzzer: "combosquat",
    risk: "unregistered",
  },
];

// Added by the demo trigger "New look-alike detected".
export const NEW_TODAY_LOOKALIKE: LookalikeFixture = {
  candidate: "fujairah-gov-pay.com",
  fuzzer: "combosquat",
  risk: "critical",
  registered_hours_ago: 3,
  has_dns: true,
  has_website: true,
  cert_hours_ago: 2,
  page_title: "Government Payment Portal",
};
