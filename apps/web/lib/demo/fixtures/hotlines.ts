// Police numbers and reporting links for the recovery checklist (task T1.02, rule 3.5.7).
// A number is verified only when an official page shows it; only verified numbers can be tapped to call.
// Checked on 10 Nov 2026 against the live official pages named in source_url.

export interface HotlineFixture {
  key: "emergency" | "dubai" | "abuDhabi" | "alAmeen";
  number: string;
  source_url: string | null;
  verified_at: string | null;
  // Why the number is still a placeholder, for the team (not shown to citizens).
  note?: string;
}

export const HOTLINES_VERIFIED_AT = "2026-11-10";

export const RECOVERY_HOTLINES: HotlineFixture[] = [
  {
    key: "emergency",
    number: "999",
    // u.ae: "Call 999 to report crimes and emergencies while anywhere in the UAE".
    source_url:
      "https://u.ae/en/information-and-services/justice-safety-and-the-law/Safety/maintaining-safety-and-security",
    verified_at: HOTLINES_VERIFIED_AT,
  },
  {
    key: "dubai",
    number: "901",
    // Dubai Police contact page: "Call Center 901 For other inquiries".
    source_url: "https://www.dubaipolice.gov.ae/app/home/contactus",
    verified_at: HOTLINES_VERIFIED_AT,
  },
  {
    key: "abuDhabi",
    number: "8002626",
    // Abu Dhabi Police home page: Aman Service 8002626.
    source_url: "https://www.adpolice.gov.ae/en",
    verified_at: HOTLINES_VERIFIED_AT,
  },
  {
    key: "alAmeen",
    number: "8004888",
    source_url: null,
    verified_at: null,
    note: "Not verified: alameen.gov.ae did not load (HTTP 522) on 10 Nov 2026, and the Dubai Police Smart Police Station contact page lists Al Ameen as 8004444. Keep as a placeholder until the number is confirmed.",
  },
];

// The Dubai Police eCrime reporting service (online fraud and cybercrime complaints, Dubai only).
export const ECRIME_SERVICE = {
  url: "https://www.dubaipolice.gov.ae/app/services/ecrime",
  source_url: "https://www.dubaipolice.gov.ae/app/services/ecrime",
  verified_at: HOTLINES_VERIFIED_AT,
} as const;
