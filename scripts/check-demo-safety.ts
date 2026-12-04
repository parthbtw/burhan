// Repeatable safety check on the demo data.
//
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./scripts/lib/web-hooks.mjs scripts/check-demo-safety.ts
//   (add --offline to skip the DNS and RDAP lookups)
//
// Checks, on the same seed(now) data both backends load plus the JSON fixtures in data/demo:
// 1. every demo look-alike or scam domain is unregistered: DNS gives NXDOMAIN and RDAP (rdap.org) says not found;
// 2. every IBAN fails the mod 97 checksum, so it can never match a real account;
// 3. every IP address comes from a documentation range (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24).
// Prints a table and exits with code 1 when any check fails.
import { promises as dns } from "node:dns";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import * as scenario from "../apps/web/lib/demo/fixtures/scenario.ts";
import { seed } from "../apps/web/lib/demo/seed.ts";
import {
  demoSafetyInventory,
  ibanChecksumPasses,
  isDocumentationIp,
} from "../apps/web/lib/demo/safety.ts";
import { ROOT } from "./lib/env-file.ts";

const offline = process.argv.includes("--offline");
type Result = "PASS" | "FAIL" | "WARN";
interface Row {
  kind: string;
  value: string;
  result: Result;
  detail: string;
}

function jsonFiles(dir: string): unknown[] {
  if (!existsSync(dir)) return [];
  const out: unknown[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...jsonFiles(path));
    else if (name.endsWith(".json")) {
      try {
        out.push(JSON.parse(readFileSync(path, "utf8")));
      } catch {
        out.push(readFileSync(path, "utf8"));
      }
    }
  }
  return out;
}

async function dnsStatus(
  domain: string,
): Promise<"nxdomain" | "resolves" | "error"> {
  for (const type of ["A", "AAAA", "MX", "NS", "SOA"] as const) {
    try {
      const answer = await dns.resolve(domain, type);
      if (Array.isArray(answer) ? answer.length > 0 : Boolean(answer))
        return "resolves";
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "ENOTFOUND") return "nxdomain";
      if (code === "ENODATA") continue;
      return "error";
    }
  }
  // The name exists but has none of these records.
  return "resolves";
}

// rdap.org rate limits bursts, so a failed lookup is retried twice with a pause.
async function rdapStatus(
  domain: string,
): Promise<"not_found" | "registered" | "unavailable"> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt)
      await new Promise((resolve) => setTimeout(resolve, 3_000 * attempt));
    try {
      const response = await fetch(
        `https://rdap.org/domain/${encodeURIComponent(domain)}`,
        {
          headers: {
            accept: "application/rdap+json",
            "user-agent": "BurhanSafetyCheck/1.0",
          },
          redirect: "follow",
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (response.status === 404) return "not_found";
      if (response.ok) return "registered";
    } catch {
      // try again
    }
  }
  return "unavailable";
}

// Some TLDs, including .ae, are not in the IANA RDAP list, so rdap.org answers 404 even for
// registered names. Those are checked on the registry's own WHOIS server instead.
const WHOIS_ONLY_TLDS: Record<string, { server: string; notFound: RegExp }> = {
  ae: { server: "whois.aeda.ae", notFound: /no data found/i },
};

async function whoisStatus(
  domain: string,
  tld: string,
): Promise<"not_found" | "registered" | "unavailable"> {
  const target = WHOIS_ONLY_TLDS[tld];
  if (!target) return "unavailable";
  const { connect } = await import("node:net");
  return new Promise((resolve) => {
    let text = "";
    const socket = connect({ host: target.server, port: 43 });
    socket.setTimeout(10_000, () => {
      socket.destroy();
      resolve("unavailable");
    });
    socket.on("connect", () => socket.write(`${domain}\r\n`));
    socket.on("data", (chunk) => {
      text += chunk.toString("utf8");
    });
    socket.on("error", () => resolve("unavailable"));
    socket.on("close", () => {
      if (!text.trim()) return resolve("unavailable");
      resolve(target.notFound.test(text) ? "not_found" : "registered");
    });
  });
}

// RFC 2606 and RFC 6761 reserve these TLDs, so names under them can never be registered.
const RESERVED_TLDS = ["example", "test", "invalid", "localhost"];

async function checkDomain(domain: string): Promise<Row> {
  if (RESERVED_TLDS.includes(domain.split(".").at(-1) ?? ""))
    return {
      kind: "domain",
      value: domain,
      result: "PASS",
      detail: "reserved TLD, can never be registered",
    };
  const tld = domain.split(".").at(-1) ?? "";
  const viaWhois = tld in WHOIS_ONLY_TLDS;
  const [dnsResult, rdapResult] = await Promise.all([
    dnsStatus(domain),
    viaWhois ? whoisStatus(domain, tld) : rdapStatus(domain),
  ]);
  const detail = `dns ${dnsResult}, ${viaWhois ? "whois" : "rdap"} ${rdapResult}`;
  if (dnsResult === "resolves" || rdapResult === "registered")
    return {
      kind: "domain",
      value: domain,
      result: "FAIL",
      detail: `${detail}: registered, replace it`,
    };
  if (dnsResult === "nxdomain" && rdapResult === "not_found")
    return { kind: "domain", value: domain, result: "PASS", detail };
  // NXDOMAIN but no RDAP answer (for example a TLD without RDAP): flagged for a manual check.
  return {
    kind: "domain",
    value: domain,
    result: "WARN",
    detail: `${detail}: check by hand`,
  };
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await fn(items[index]);
      }
    }),
  );
  return results;
}

const data = seed(new Date());
const inventory = demoSafetyInventory(data, [
  ...jsonFiles(join(ROOT, "data", "demo")),
  { ...scenario },
]);
const rows: Row[] = [];

for (const iban of inventory.ibans) {
  const passes = ibanChecksumPasses(iban);
  rows.push({
    kind: "iban",
    value: iban,
    result: passes ? "FAIL" : "PASS",
    detail: passes
      ? "checksum is VALID: could match a real account"
      : "checksum fails (as required)",
  });
}
for (const ip of inventory.ips) {
  const ok = isDocumentationIp(ip);
  rows.push({
    kind: "ip",
    value: ip,
    result: ok ? "PASS" : "FAIL",
    detail: ok
      ? "documentation range"
      : "not in 192.0.2.0/24, 198.51.100.0/24, or 203.0.113.0/24",
  });
}
if (offline) {
  for (const domain of inventory.scamDomains)
    rows.push({
      kind: "domain",
      value: domain,
      result: "WARN",
      detail: "not checked (--offline)",
    });
} else {
  rows.push(...(await mapLimit(inventory.scamDomains, 2, checkDomain)));
}

const width = Math.max(...rows.map((row) => row.value.length), 5);
process.stdout.write(
  `${"KIND".padEnd(7)} ${"VALUE".padEnd(width)} RESULT DETAIL\n`,
);
for (const row of rows) {
  process.stdout.write(
    `${row.kind.padEnd(7)} ${row.value.padEnd(width)} ${row.result.padEnd(6)} ${row.detail}\n`,
  );
}
const failed = rows.filter((row) => row.result === "FAIL").length;
const warned = rows.filter((row) => row.result === "WARN").length;
process.stdout.write(
  `\n${rows.length} checks: ${rows.length - failed - warned} passed, ${warned} to check by hand, ${failed} failed.\n`,
);
process.exit(failed ? 1 : 0);
