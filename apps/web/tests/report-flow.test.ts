import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { GET as casesRoute } from "@/app/api/command/cases/[id]/route";
import { GET as signalsRoute } from "@/app/api/command/signals/route";
import { POST as feedbackRoute } from "@/app/api/verify/feedback/route";
import { POST as reportRoute } from "@/app/api/verify/report/route";
import type { CaseDetail, ReportResponse } from "@/lib/contracts";
import {
  GENUINE_SEALED_SMS,
  HERO_CASE_ID,
  HERO_SMS_AR,
  HERO_SMS_EN,
} from "@/lib/demo/fixtures/scenario";
import { redactReportText } from "@/lib/demo/reports";
import { getStore, resetDemo } from "@/lib/demo/store";
import { apiRequest, params, readEnvelope } from "./helpers";

const report = async (body: Record<string, unknown>) =>
  readEnvelope<ReportResponse>(
    await reportRoute(apiRequest("/api/verify/report", { body }), {}),
  );

// The routes stamp new rows with the real clock, so this file seeds from the real clock too.
beforeEach(() => {
  resetDemo(new Date());
});

const NEW_CASE_REF = `BRH-${new Date().getUTCFullYear()}-0108`;

describe("report flow", () => {
  it("the first report of the hero SMS raises case BRH-2026-0107 to 41", async () => {
    const versionBefore = getStore().version;
    const first = await report({ text: HERO_SMS_EN, consent: true });
    expect(first.status).toBe(200);
    expect(first.data).toMatchObject({
      case_ref: "BRH-2026-0107",
      report_count: 41,
    });
    expect(first.data?.tracking_code).toMatch(/^RPT-[0-9A-Z]{6}$/);
    expect(getStore().version).toBeGreaterThan(versionBefore);

    const detail = await readEnvelope<CaseDetail>(
      await casesRoute(
        apiRequest("/api/command/cases/BRH-2026-0107"),
        params({ id: "BRH-2026-0107" }),
      ),
    );
    expect(detail.data?.report_count).toBe(41);

    const second = await report({
      text: HERO_SMS_AR,
      consent: true,
      language: "ar",
    });
    expect(second.data).toMatchObject({
      case_ref: "BRH-2026-0107",
      report_count: 42,
    });
  });

  it("stores a redacted, anonymous signal linked to the case, newest in the inbox", async () => {
    await report({
      text: `${HERO_SMS_EN} Reply to me at someone@example.com`,
      consent: true,
      claimed_sender: "+971 50 555 0101",
      anonymous: false,
      contact: "someone@example.com",
    });
    const signals = getStore().signals;
    const signal = signals[signals.length - 1];
    expect(signal).toMatchObject({
      source: "citizen_report",
      case_id: HERO_CASE_ID,
      verdict_at_submit: "confirmed_fake",
      anonymous: false,
      contact_provided: true,
      channel_type: "phone_number",
    });
    expect(signal.content_redacted).toContain("fujairah-refund.com");
    expect(signal.content_redacted).toContain("[email removed]");
    // The demo store never keeps contact details.
    expect(JSON.stringify(signals)).not.toContain("someone@example.com");
    expect(signal.indicator_ids).toEqual([
      "domain:fujairah-refund.com",
      "phone:+971505550101",
    ]);

    const inbox = await readEnvelope<{
      signals: Array<{ id: string; case_ref: string }>;
      total: number;
    }>(await signalsRoute(apiRequest("/api/command/signals?limit=1"), {}));
    expect(inbox.data?.total).toBe(52);
    expect(inbox.data?.signals[0]).toMatchObject({
      id: signal.id,
      case_ref: "BRH-2026-0107",
    });
  });

  it("opens a new case when no open case shares an indicator", async () => {
    const result = await report({
      text: "Fujairah Finance: your account is blocked. Verify your identity at https://fujairah-verify.com/id",
      consent: true,
    });
    expect(result.data).toMatchObject({
      case_ref: NEW_CASE_REF,
      report_count: 1,
    });
    const created = getStore().cases.find((row) => row.ref === NEW_CASE_REF);
    expect(created).toMatchObject({
      status: "new",
      severity: "high",
      identified_at: null,
    });
    // A second report of the same address joins that case.
    const again = await report({
      text: "pay here fujairah-verify.com",
      consent: true,
    });
    expect(again.data).toMatchObject({
      case_ref: NEW_CASE_REF,
      report_count: 2,
    });
  });

  it("does not open a case against an official channel or for a text with no indicator", async () => {
    const cases = getStore().cases.length;
    const genuine = await report({ text: GENUINE_SEALED_SMS, consent: true });
    expect(genuine.data).toMatchObject({ case_ref: null, report_count: null });
    const plain = await report({
      text: "Someone called me and was rude",
      consent: true,
    });
    expect(plain.data?.case_ref).toBeNull();
    expect(getStore().cases).toHaveLength(cases);
  });

  it("requires consent", async () => {
    const refused = await report({ text: HERO_SMS_EN, consent: false });
    expect(refused.status).toBe(400);
    expect(refused.error?.code).toBe("VALIDATION_ERROR");
    expect((await report({ text: HERO_SMS_EN })).status).toBe(400);
  });

  it("redacts emails, ID numbers, and card numbers but keeps the scam evidence", () => {
    const text =
      "Scam from +971 50 555 0101 to me (784-1990-1234567-1, card 4111 1111 1111 1111, me@example.com): https://fujairah-refund.com/claim";
    const redacted = redactReportText(text, ["+971505550101"]);
    expect(redacted).toContain("+971 50 555 0101");
    expect(redacted).toContain("https://fujairah-refund.com/claim");
    expect(redacted).not.toContain("4111");
    expect(redacted).not.toContain("784-1990");
    expect(redacted).not.toContain("me@example.com");
  });
});

describe("feedback", () => {
  it("stores only the allowed fields, and the text only when supplied", async () => {
    const send = async (body: Record<string, unknown>) =>
      readEnvelope<{ feedback_id: string }>(
        await feedbackRoute(apiRequest("/api/verify/feedback", { body }), {}),
      );
    const one = await send({
      check_id: "chk-1001",
      verdict: "suspicious",
      choice: "genuine",
      note: "This is my real bank",
      contact: "me@example.com",
    });
    expect(one.status).toBe(200);
    const two = await send({
      check_id: "chk-1002",
      verdict: "not_verified",
      choice: "scam",
      text: HERO_SMS_EN,
    });
    expect(two.status).toBe(200);
    expect(getStore().feedback).toEqual([
      {
        id: one.data?.feedback_id,
        check_id: "chk-1001",
        verdict: "suspicious",
        choice: "genuine",
        note: "This is my real bank",
        text: null,
        created_at: expect.any(String),
      },
      {
        id: two.data?.feedback_id,
        check_id: "chk-1002",
        verdict: "not_verified",
        choice: "scam",
        note: null,
        text: HERO_SMS_EN,
        created_at: expect.any(String),
      },
    ]);
    expect(
      (
        await send({
          check_id: "chk-1",
          verdict: "suspicious",
          choice: "maybe",
        })
      ).status,
    ).toBe(400);
  });
});
