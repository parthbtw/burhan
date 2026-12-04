import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as scenario from "@/lib/demo/fixtures/scenario";
import { RECOVERY_HOTLINES } from "@/lib/demo/fixtures/hotlines";
import { CHANNEL_FIXTURES } from "@/lib/demo/fixtures/registry";
import {
  demoSafetyInventory,
  findHosts,
  ibanChecksumPasses,
  isDocumentationIp,
  registrableDomain,
} from "@/lib/demo/safety";
import { seed } from "@/lib/demo/seed";

describe("demo safety helpers", () => {
  it("accepts a valid IBAN checksum and rejects the demo one", () => {
    // The standard example IBAN from ISO 13616 documentation (GB), which has valid check digits.
    expect(ibanChecksumPasses("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(ibanChecksumPasses("AE000000000000000000001")).toBe(false);
    expect(ibanChecksumPasses("not an iban")).toBe(false);
  });

  it("only accepts documentation IP ranges", () => {
    expect(isDocumentationIp("203.0.113.24")).toBe(true);
    expect(isDocumentationIp("198.51.100.7")).toBe(true);
    expect(isDocumentationIp("192.0.2.1")).toBe(true);
    expect(isDocumentationIp("8.8.8.8")).toBe(false);
    expect(isDocumentationIp("203.0.113.300")).toBe(false);
    expect(isDocumentationIp("192.0.20.1")).toBe(false);
  });

  it("finds hosts and their registrable names", () => {
    expect(
      findHosts("Claim it: https://Fujairah-Refund.com/claim now"),
    ).toEqual(["fujairah-refund.com"]);
    expect(registrableDomain("fujairah.com-portal.net")).toBe("com-portal.net");
    expect(registrableDomain("www.tax.gov.ae")).toBe("tax.gov.ae");
    expect(registrableDomain("fujirah.ae")).toBe("fujirah.ae");
  });
});

describe("seeded demo data and the replay fixture (rule 3.5.4)", () => {
  // The investigation replay and the scenario constants hold the hero IBAN and server IP.
  const replay: unknown = JSON.parse(
    readFileSync(
      new URL(
        "../../../data/demo/replays/fee-refund-investigation.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const inventory = demoSafetyInventory(
    seed(new Date("2026-11-10T10:30:00Z")),
    [replay, { ...scenario }],
  );

  it("has IBANs that all fail the checksum", () => {
    expect(inventory.ibans.length).toBeGreaterThan(0);
    for (const iban of inventory.ibans)
      expect(ibanChecksumPasses(iban)).toBe(false);
  });

  it("has IPs that all come from documentation ranges", () => {
    expect(inventory.ips).toContain("203.0.113.24");
    for (const ip of inventory.ips) expect(isDocumentationIp(ip)).toBe(true);
  });

  it("lists the scam domains for the live check and never an official one", () => {
    expect(inventory.scamDomains).toContain("fujairah-refund.com");
    expect(inventory.scamDomains).toContain("com-portal.net");
    for (const official of [
      "fujairah.ae",
      "mof.gov.ae",
      "tax.gov.ae",
      "tdra.gov.ae",
      "uaepass.ae",
    ]) {
      expect(inventory.scamDomains).not.toContain(official);
    }
  });
});

describe("verified contacts (rule 3.5.7)", () => {
  it("gives every verified hotline and channel a source URL and a date", () => {
    for (const row of RECOVERY_HOTLINES) {
      expect(Boolean(row.source_url)).toBe(Boolean(row.verified_at));
      if (row.source_url) expect(row.source_url).toMatch(/^https:\/\//);
    }
    for (const row of CHANNEL_FIXTURES) {
      if (!row.is_placeholder) {
        expect(row.source_url).toMatch(/^https:\/\//);
        expect(row.verified_at).toBeTruthy();
      }
    }
  });

  it("keeps Al Ameen as a placeholder until its number is confirmed", () => {
    const alAmeen = RECOVERY_HOTLINES.find((row) => row.key === "alAmeen");
    expect(alAmeen?.source_url).toBeNull();
    expect(
      RECOVERY_HOTLINES.filter((row) => row.verified_at).map(
        (row) => row.number,
      ),
    ).toEqual(["999", "901", "8002626"]);
  });
});
