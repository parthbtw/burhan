// Offline safety checks on the demo data.
// Pure functions only: scripts/check-demo-safety.ts adds the DNS and RDAP lookups, and
// tests/demo-safety.test.ts runs the offline part on every test run.
import type { DemoData } from "./types";

// Documentation ranges (RFC 5737). Demo server IPs must come from one of these.
export const DOCUMENTATION_RANGES = [
  "192.0.2.",
  "198.51.100.",
  "203.0.113.",
] as const;

export function isDocumentationIp(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  if (!parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255))
    return false;
  return DOCUMENTATION_RANGES.some((prefix) => ip.startsWith(prefix));
}

// ISO 13616 mod 97: move the first four characters to the end, turn letters into numbers
// (A = 10 ... Z = 35), and the remainder must be 1. Demo IBANs must FAIL this check.
export function ibanChecksumPasses(iban: string): boolean {
  const compact = iban.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(compact)) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const digits = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of digits)
      remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

const IPV4 = /(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g;
const IBAN = /(?<![A-Z0-9])AE\d{2}(?:\s?\d){19}(?![A-Z0-9])/gi;
// Hostnames with a letter TLD; matched on lowercased text.
const HOST =
  /(?<![a-z0-9@-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?![a-z0-9-])/g;

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value))
    for (const item of value) collectStrings(item, out);
  else if (value && typeof value === "object")
    for (const item of Object.values(value)) collectStrings(item, out);
}

export function findIps(text: string): string[] {
  return [...text.matchAll(IPV4)].map((match) => match[1]);
}

export function findIbans(text: string): string[] {
  return [...text.matchAll(IBAN)].map((match) =>
    match[0].replace(/\s/g, "").toUpperCase(),
  );
}

export function findHosts(text: string): string[] {
  return [...text.toLowerCase().matchAll(HOST)].map((match) => match[1]);
}

// Registrable name for the TLDs the demo uses (".ae" names under gov.ae, co.ae, and so on keep three labels).
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, "").split(".");
  const secondLevelAe = [
    "gov",
    "co",
    "ac",
    "net",
    "org",
    "sch",
    "mil",
    "name",
    "pro",
  ];
  if (
    labels.length >= 3 &&
    labels.at(-1) === "ae" &&
    secondLevelAe.includes(labels.at(-2) ?? "")
  ) {
    return labels.slice(-3).join(".");
  }
  return labels.slice(-2).join(".");
}

export interface DemoSafetyInventory {
  // Look-alike or scam domains that must be unregistered.
  scamDomains: string[];
  ibans: string[];
  ips: string[];
}

// Official and cited hosts are real on purpose and are never treated as scam domains.
export function officialHosts(data: DemoData): Set<string> {
  const hosts = new Set<string>();
  const add = (value: string | null | undefined) => {
    if (!value) return;
    for (const host of findHosts(value)) hosts.add(registrableDomain(host));
  };
  for (const channel of data.channels) {
    add(channel.value);
    add(channel.source_url);
  }
  for (const entity of data.entities) {
    add(entity.website_url);
    add(entity.source_url);
  }
  for (const source of data.dataSources) add(source.url);
  return hosts;
}

// Everything the safety rules care about in the seeded demo data, plus any extra JSON
// (demo fixtures on disk such as investigation replays and the LLM cache).
export function demoSafetyInventory(
  data: DemoData,
  extra: unknown[] = [],
): DemoSafetyInventory {
  const official = officialHosts(data);
  const scam = new Set<string>();
  for (const row of data.lookalikes) scam.add(registrableDomain(row.candidate));
  for (const row of data.indicators) {
    if (["domain", "url", "payment_link", "email"].includes(row.type)) {
      for (const host of findHosts(row.value))
        scam.add(registrableDomain(host));
    }
  }
  const strings: string[] = [];
  collectStrings(data.signals, strings);
  collectStrings(data.alerts, strings);
  collectStrings(data.investigations, strings);
  collectStrings(data.takedowns, strings);
  for (const text of strings) {
    for (const host of findHosts(text)) {
      const name = registrableDomain(host);
      // Only names under the TLDs the demo scams use; skips words like "dept." or file names.
      if (/\.(com|net|org|xyz|info|online|site|top|ae)$/.test(name))
        scam.add(name);
    }
  }
  for (const name of official) scam.delete(name);

  const all: string[] = [];
  collectStrings(data, all);
  collectStrings(extra, all);
  const ibans = new Set<string>();
  const ips = new Set<string>();
  for (const text of all) {
    for (const iban of findIbans(text)) ibans.add(iban);
    for (const ip of findIps(text)) ips.add(ip);
  }
  return {
    scamDomains: [...scam].sort(),
    ibans: [...ibans].sort(),
    ips: [...ips].sort(),
  };
}
