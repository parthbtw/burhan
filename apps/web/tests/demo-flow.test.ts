import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { GET as publicAlertsRoute } from "@/app/api/alerts/route";
import { POST as askRoute } from "@/app/api/ask/route";
import { GET as changesRoute } from "@/app/api/changes/route";
import { POST as approveRoute } from "@/app/api/command/alerts/[id]/approve/route";
import { POST as publishRoute } from "@/app/api/command/alerts/[id]/publish/route";
import { GET as caseRoute } from "@/app/api/command/cases/[id]/route";
import {
  GET as packGetRoute,
  POST as packPostRoute,
} from "@/app/api/command/cases/[id]/evidence-pack/route";
import { POST as findingsRoute } from "@/app/api/command/cases/[id]/findings/route";
import { GET as graphRoute } from "@/app/api/command/cases/[id]/graph/route";
import { POST as statusRoute } from "@/app/api/command/cases/[id]/status/route";
import { POST as takedownsRoute } from "@/app/api/command/cases/[id]/takedowns/route";
import { POST as sendAllRoute } from "@/app/api/command/cases/[id]/takedowns/send-all/route";
import { POST as investigationRoute } from "@/app/api/command/investigations/route";
import { GET as investigationGetRoute } from "@/app/api/command/investigations/[id]/route";
import { GET as kpisRoute } from "@/app/api/command/kpis/route";
import { POST as resetRoute } from "@/app/api/demo/reset/route";
import { POST as triggerRoute } from "@/app/api/demo/trigger/route";
import { GET as healthRoute } from "@/app/api/health/route";
import { POST as respondRoute } from "@/app/api/partner/requests/[id]/respond/route";
import { GET as jwksRoute } from "@/app/api/seal/jwks/route";
import {
  caseDetailSchema,
  evidencePackSchema,
  graphResponseSchema,
  investigationDetailSchema,
  investigationEventSchema,
  kpisResponseSchema,
  type CaseDetail,
  type EvidencePack,
  type GraphResponse,
  type InvestigationEvent,
  type KpisResponse,
  type PartnerRequestDetail,
  type TakedownRequest,
} from "@/lib/contracts";
import { canonicalJson, hashEvidence } from "@/lib/demo/evidence";
import {
  HERO_CASE_ID,
  HERO_SMS_EN,
  LEGAL_BASIS_LINE,
} from "@/lib/demo/fixtures/scenario";
import { getStore, resetDemo } from "@/lib/demo/store";
import { apiRequest, params, readEnvelope } from "./helpers";

const hero = params({ id: HERO_CASE_ID });
const call = async <T>(response: Response | Promise<Response>) =>
  readEnvelope<T>(await response);

async function runInvestigation(body: Record<string, unknown>) {
  const response = await investigationRoute(
    apiRequest("/api/command/investigations", {
      body: { replay_speed: 0, ...body },
    }),
    {},
  );
  const text = await response.text();
  const events: InvestigationEvent[] = text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => investigationEventSchema.parse(JSON.parse(line.slice(6))));
  return { response, text, events };
}

beforeEach(() => {
  resetDemo(new Date());
  vi.unstubAllEnvs();
});

describe("the demo path through the API", () => {
  it("investigation, findings, evidence, takedowns, partner action, KPIs, warning", async () => {
    // Step 3: the investigation streams as Server-Sent Events and only suggests.
    const before = await call<GraphResponse>(
      graphRoute(apiRequest("/g"), hero),
    );
    expect(graphResponseSchema.safeParse(before.data).success).toBe(true);
    expect(before.data?.nodes.map((node) => node.id).sort()).toEqual([
      "domain:fujairah-refund.com",
      "phone:+971505550101",
      "phone:+971505550102",
      "report_group:BRH-2026-0107",
      "sms_sender:FUJ-FINANCE",
    ]);
    expect(
      before.data?.nodes.find((node) => node.type === "report_group"),
    ).toMatchObject({
      label: "40 citizen reports",
      report_count: 40,
    });

    const run = await runInvestigation({
      target: "https://fujairah-refund.com/claim",
      case_id: HERO_CASE_ID,
    });
    expect(run.response.headers.get("content-type")).toContain(
      "text/event-stream",
    );
    expect(run.text).toContain("event: step_started\ndata: ");
    const investigationId = run.response.headers.get(
      "x-investigation-id",
    ) as string;
    expect(
      run.events.filter((event) => event.event === "step_completed"),
    ).toHaveLength(10);
    expect(run.events[run.events.length - 1]).toEqual({
      event: "done",
      investigation_id: investigationId,
      mode: "replay",
    });
    const stored = await call(
      investigationGetRoute(apiRequest("/i"), params({ id: investigationId })),
    );
    const detail = investigationDetailSchema.parse(stored.data);
    expect(detail).toMatchObject({
      status: "completed",
      mode: "replay",
      findings_applied_at: null,
    });
    expect(detail.report?.confidence).toBe(0.92);
    expect(detail.events).toHaveLength(run.events.length);
    // Nothing changed in the case yet.
    expect(
      (await call<GraphResponse>(graphRoute(apiRequest("/g"), hero))).data
        ?.nodes,
    ).toHaveLength(5);

    // The analyst accepts the findings: sister domains join the case as confirmed fakes.
    const findings = await call<{
      case: CaseDetail;
      added: Array<{ id: string }>;
    }>(findingsRoute(apiRequest("/f", { method: "POST" }), hero));
    expect(findings.data?.added.map((item) => item.id).sort()).toEqual([
      "domain:fujairah-fees.net",
      "domain:fujairahpay.com",
      "hosting_provider:hosting-provider-simulated",
      "iban:AE000000000000000000001",
      "ip:203.0.113.24",
      "registrar:domain-registrar-simulated",
    ]);
    const statuses = Object.fromEntries(
      (findings.data?.case.indicators ?? []).map((item) => [
        item.id,
        item.status,
      ]),
    );
    expect(statuses["domain:fujairah-fees.net"]).toBe("confirmed_fake");
    expect(statuses["domain:fujairahpay.com"]).toBe("confirmed_fake");
    expect(statuses["registrar:domain-registrar-simulated"]).toBe("unknown");
    const again = await call<{ added: unknown[] }>(
      findingsRoute(apiRequest("/f", { method: "POST" }), hero),
    );
    expect(again.data?.added).toEqual([]);

    const after = await call<GraphResponse>(graphRoute(apiRequest("/g"), hero));
    expect(after.data?.nodes).toHaveLength(11);
    const edges = (after.data?.edges ?? []).map((edge) => edge.id);
    for (const id of [
      "domain:fujairah-refund.com|hosted_on|ip:203.0.113.24",
      "domain:fujairah-fees.net|hosted_on|ip:203.0.113.24",
      "domain:fujairahpay.com|hosted_on|ip:203.0.113.24",
      "ip:203.0.113.24|hosted_on|hosting_provider:hosting-provider-simulated",
      "domain:fujairahpay.com|registered_with|registrar:domain-registrar-simulated",
      "domain:fujairah-refund.com|payment_goes_to|iban:AE000000000000000000001",
      "report_group:BRH-2026-0107|links_to|domain:fujairah-refund.com",
      "report_group:BRH-2026-0107|sent_from|sms_sender:FUJ-FINANCE",
    ]) {
      expect(edges).toContain(id);
    }

    // Step 4: Evidence Pack with a hash and a custody trail.
    const created = await call<EvidencePack>(
      packPostRoute(apiRequest("/e", { method: "POST" }), hero),
    );
    expect(created.status).toBe(201);
    const pack = evidencePackSchema.parse(created.data);
    expect(pack.id).toBe("EP-0107-v1");
    expect(pack.sha256).toBe(hashEvidence(pack.content));
    expect(pack.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(pack.content).toMatchObject({
      legal_basis: LEGAL_BASIS_LINE,
      simulated_demo_data: true,
    });
    await call(packGetRoute(apiRequest("/e"), hero));
    await call(packGetRoute(apiRequest("/e"), hero));
    const exported = await packGetRoute(apiRequest("/e?export=json"), hero);
    expect(exported.headers.get("content-disposition")).toContain(
      "EP-0107-v1.json",
    );

    // Takedown drafts: the 4 requests of DEMO_FACTS, with the section 15.5 payload.
    const drafts = await call<{ requests: TakedownRequest[] }>(
      takedownsRoute(apiRequest("/t", { method: "POST" }), hero),
    );
    expect(
      drafts.data?.requests.map((request) => [
        request.partner.name,
        request.request_type,
        request.summary,
        request.partner.sla_hours,
        request.targets.length,
        request.status,
      ]),
    ).toEqual([
      [
        "Hosting Provider (simulated)",
        "remove_site",
        "Remove site fujairah-refund.com",
        4,
        1,
        "draft",
      ],
      [
        "Domain Registrar (simulated)",
        "suspend_domain",
        "Suspend 3 domains",
        24,
        3,
        "draft",
      ],
      [
        "Telecom Operator (simulated)",
        "block_sender",
        "Block sender FUJ-FINANCE and 2 numbers",
        4,
        3,
        "draft",
      ],
      [
        "Bank (simulated)",
        "freeze_account",
        "Freeze account for the IBAN AE00 0000 0000 0000 0000 001",
        24,
        1,
        "draft",
      ],
    ]);
    for (const request of drafts.data?.requests ?? []) {
      expect(request.payload).toMatchObject({
        requesting_entity: "Government of Fujairah Finance Department",
        evidence_pack_sha256: pack.sha256,
        urgency: "critical",
        legal_basis: LEGAL_BASIS_LINE,
      });
      expect(request.payload.why_fake.length).toBeGreaterThanOrEqual(2);
      expect(request.evidence_pack_id).toBe("EP-0107-v1");
    }
    // Drafting again does not duplicate.
    const redraft = await call<{ requests: TakedownRequest[] }>(
      takedownsRoute(apiRequest("/t", { method: "POST" }), hero),
    );
    expect(redraft.data?.requests).toHaveLength(4);
    expect(
      (await call<KpisResponse>(kpisRoute(apiRequest("/k"), {}))).data
        ?.pending_takedowns,
    ).toBe(0);

    const sent = await call<{
      requests: TakedownRequest[];
      case: { status: string };
    }>(sendAllRoute(apiRequest("/s", { method: "POST" }), hero));
    expect(sent.data?.case.status).toBe("action");
    expect(
      sent.data?.requests.every(
        (request) =>
          request.status === "sent" && request.approved_by === "Aisha",
      ),
    ).toBe(true);
    expect(
      (await call<KpisResponse>(kpisRoute(apiRequest("/k"), {}))).data
        ?.pending_takedowns,
    ).toBe(4);

    // Step 5: the hosting provider answers.
    const respond = (action: string, note?: string) =>
      call<PartnerRequestDetail>(
        respondRoute(
          apiRequest("/r", {
            persona: "partner-hosting",
            body: { action, note },
          }),
          params({ id: "td-0107-hosting" }),
        ),
      );
    expect((await respond("cant_act")).status).toBe(400);
    const received = await respond("received");
    expect(received.data?.request).toMatchObject({ status: "received" });
    expect(received.data?.request.acknowledged_at).toBeTruthy();
    expect((await respond("received")).status).toBe(400);
    const actioned = await respond("action_taken", "Site removed.");
    expect(actioned.data?.request).toMatchObject({
      status: "resolved",
      indicator: { id: "domain:fujairah-refund.com", status: "neutralized" },
    });
    expect(actioned.data?.request.actioned_at).toBeTruthy();
    expect(actioned.data?.request.verified_offline_at).toBeTruthy();
    expect(actioned.data?.events.map((event) => event.event)).toEqual([
      "drafted",
      "sent",
      "received",
      "action_taken",
      "recheck",
    ]);
    expect((await respond("action_taken")).status).toBe(400);

    // Back as the analyst: exposure stopped, case in monitoring, KPIs updated.
    const closed = await call<CaseDetail>(caseRoute(apiRequest("/c"), hero));
    const caseDetail = caseDetailSchema.parse(closed.data);
    expect(caseDetail.status).toBe("monitoring");
    expect(caseDetail.neutralized_at).toBe(actioned.data?.request.actioned_at);
    expect(caseDetail.events[caseDetail.events.length - 1]).toMatchObject({
      event_type: "status_change",
      from_status: "action",
      to_status: "monitoring",
    });
    expect(caseDetail.latest_evidence_pack_id).toBe("EP-0107-v1");
    expect(caseDetail.latest_investigation_id).toBe(investigationId);
    const kpis = kpisResponseSchema.parse(
      (await call(kpisRoute(apiRequest("/k"), {}))).data,
    );
    expect(kpis).toMatchObject({ pending_takedowns: 3, open_cases: 3 });
    expect(kpis.time_to_identify.current_median_hours).toBe(5.6);
    expect(kpis.exposure_period.current_median_hours).toBe(11.4);
    expect((kpis.partner_ack_median_hours ?? 0) * 60).toBeCloseTo(22, 0);

    const custody =
      (await call<EvidencePack>(packGetRoute(apiRequest("/e"), hero))).data
        ?.custody ?? [];
    expect(custody.map((event) => event.action)).toEqual([
      "created",
      "viewed",
      "exported",
      "sent",
    ]);
    expect(custody.every((event) => event.sha256 === pack.sha256)).toBe(true);

    // Step 6: approve, then publish, then the public list has it.
    const publicTitles = async () =>
      (
        await call<{ alerts: Array<{ title: { en: string; ar: string } }> }>(
          publicAlertsRoute(apiRequest("/api/alerts"), {}),
        )
      ).data?.alerts.map((alert) => alert.title.en);
    expect(await publicTitles()).toEqual(["Fake parking fine messages"]);
    const alert = params({ id: "alert-fee-refund" });
    expect(
      (await publishRoute(apiRequest("/p", { method: "POST" }), alert)).status,
    ).toBe(400);
    expect(
      (
        await approveRoute(
          apiRequest("/a", { method: "POST", persona: "comms-officer" }),
          alert,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await publishRoute(
          apiRequest("/p", { method: "POST", persona: "legal-reviewer" }),
          alert,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await publishRoute(
          apiRequest("/p", { method: "POST", persona: "comms-officer" }),
          alert,
        )
      ).status,
    ).toBe(200);
    expect(await publicTitles()).toEqual([
      "Fake fee refund messages",
      "Fake parking fine messages",
    ]);
  });

  it("drafts only what the case knows, and needs a verified case to send", async () => {
    const drafts = await call<{ requests: TakedownRequest[] }>(
      takedownsRoute(apiRequest("/t", { method: "POST" }), hero),
    );
    // Before the findings are accepted, only the sender and numbers from the reports are known.
    expect(drafts.data?.requests.map((request) => request.summary)).toEqual([
      "Block sender FUJ-FINANCE and 2 numbers",
    ]);
    const fines = params({ id: "BRH-2026-0105" });
    const none = await call(
      takedownsRoute(apiRequest("/t", { method: "POST" }), fines),
    );
    expect(none.status).toBe(400);
    expect(
      (await call(sendAllRoute(apiRequest("/s", { method: "POST" }), fines)))
        .status,
    ).toBe(400);
  });

  it("answers an unknown investigation target with an error event, not a made-up result", async () => {
    const run = await runInvestigation({ target: "https://example.com/page" });
    expect(run.events.map((event) => event.event)).toEqual(["error", "done"]);
    const id = run.response.headers.get("x-investigation-id");
    expect(getStore().investigations.find((row) => row.id === id)?.status).toBe(
      "failed",
    );
  });

  it("lets legal and comms read cases but not change them", async () => {
    for (const persona of ["legal-reviewer", "comms-officer"]) {
      expect(
        (await caseRoute(apiRequest("/c", { persona }), hero)).status,
      ).toBe(200);
      const change = await statusRoute(
        apiRequest("/s", { persona, body: { to_status: "closed" } }),
        hero,
      );
      expect(change.status).toBe(403);
      expect((await kpisRoute(apiRequest("/k", { persona }), {})).status).toBe(
        403,
      );
    }
  });

  it("verifying a case is the human confirmation of its primary indicators", async () => {
    const fines = params({ id: "case-0105" });
    const invalid = await statusRoute(
      apiRequest("/s", { body: { to_status: "monitoring" } }),
      fines,
    );
    expect(invalid.status).toBe(400);
    const verified = await call<CaseDetail>(
      statusRoute(
        apiRequest("/s", {
          body: { to_status: "verified", note: "Page asks for card details." },
        }),
        fines,
      ),
    );
    expect(verified.data?.status).toBe("verified");
    expect(verified.data?.identified_at).toBeTruthy();
    expect(verified.data?.indicators[0]).toMatchObject({
      role: "primary",
      status: "confirmed_fake",
    });
  });
});

describe("demo controls and health", () => {
  it("resets only with the right token, and the version keeps counting up", async () => {
    vi.stubEnv("DEMO_RESET_TOKEN", "test-reset-token");
    const reset = (token: string) =>
      resetRoute(apiRequest("/api/demo/reset", { body: { token } }), {});
    expect((await reset("wrong")).status).toBe(403);
    getStore().cases.length = 0;
    const versionBefore = getStore().version;
    const ok = await call<{ reset: boolean; version: number }>(
      reset("test-reset-token"),
    );
    expect(ok.data?.reset).toBe(true);
    expect(ok.data?.version).toBeGreaterThan(versionBefore);
    expect(getStore().cases).toHaveLength(18);
    const changes = await call<{ version: number }>(changesRoute());
    expect(changes.data?.version).toBe(ok.data?.version);
  });

  it("refuses to reset when no token is configured", async () => {
    vi.stubEnv("DEMO_RESET_TOKEN", "");
    const response = await resetRoute(
      apiRequest("/api/demo/reset", { body: { token: "anything" } }),
      {},
    );
    expect(response.status).toBe(403);
  });

  it("runs the three triggers", async () => {
    const trigger = (type: string, persona?: string) =>
      call<{ message: string; version: number }>(
        triggerRoute(
          apiRequest("/api/demo/trigger", { body: { type }, persona }),
          {},
        ),
      );
    expect((await trigger("partner_response")).status).toBe(400);

    const lookalike = await trigger("new_lookalike");
    expect(lookalike.data?.message).toContain("fujairah-gov-pay.com");
    expect(
      getStore().lookalikes.find(
        (row) => row.candidate === "fujairah-gov-pay.com",
      ),
    ).toMatchObject({
      risk: "critical",
    });
    expect(getStore().lookalikes).toHaveLength(31);
    await trigger("new_lookalike");
    expect(getStore().lookalikes).toHaveLength(31);

    const burst = await trigger("report_burst");
    expect(burst.data?.message).toContain("45 reports");

    expect((await trigger("report_burst", "partner-bank")).status).toBe(403);
  });

  it("the partner_response trigger acknowledges and acts for the hosting provider", async () => {
    await runInvestigation({
      target: "fujairah-refund.com",
      case_id: HERO_CASE_ID,
    });
    await findingsRoute(apiRequest("/f", { method: "POST" }), hero);
    await takedownsRoute(apiRequest("/t", { method: "POST" }), hero);
    await sendAllRoute(apiRequest("/s", { method: "POST" }), hero);
    const response = await triggerRoute(
      apiRequest("/api/demo/trigger", { body: { type: "partner_response" } }),
      {},
    );
    expect(response.status).toBe(200);
    const heroCase = getStore().cases.find((row) => row.id === HERO_CASE_ID);
    expect(heroCase).toMatchObject({ status: "monitoring" });
    expect(heroCase?.neutralized_at).toBeTruthy();
    expect(
      getStore().takedowns.find((row) => row.id === "td-0107-hosting")?.status,
    ).toBe("resolved");
  });

  it("reports the store in the health check and serves the public seal key", async () => {
    const health = await call<{
      web: string;
      engine: string;
      store: Record<string, unknown>;
    }>(healthRoute());
    expect(health.data).toMatchObject({
      web: "ok",
      engine: "mock",
      store: {
        status: "ok",
        kind: "in_memory_demo",
        cases: 18,
        signals: 51,
        hero_case_reports: 40,
      },
    });
    const jwks = await call<{ keys: Array<Record<string, unknown>> }>(
      jwksRoute(),
    );
    expect(jwks.data?.keys[0]).toMatchObject({
      kty: "OKP",
      crv: "Ed25519",
      kid: "fujairah-finance-2026-11",
    });
    expect(jwks.data?.keys[0]).not.toHaveProperty("d");
  });
});

describe("Ask Burhan without an LLM", () => {
  const ask = async (content: string, extra: Record<string, unknown> = {}) => {
    const response = await askRoute(
      apiRequest("/api/ask", {
        body: { messages: [{ role: "user", content }], ...extra },
      }),
      {},
    );
    return { response, text: await response.text() };
  };

  it("streams plain text built on a check of the pasted message", async () => {
    const { response, text } = await ask(`Is this real? ${HERO_SMS_EN}`);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(response.headers.get("x-burhan-answer-source")).toBe("template");
    expect(text).toContain("Confirmed fake");
    expect(text).toContain("BRH-2026-0107");
    expect(text).toContain("https://fujairah.ae");
    // Asking is not checking: no check record and no stored conversation.
    expect(getStore().checks).toHaveLength(0);
  });

  it.each([
    "my card number is 4111 1111 1111 1111",
    "the OTP they sent me is 482913",
    "my password is Sunshine2026",
    "رمز التحقق 482913",
  ])("refuses and warns when the user shares a secret: %s", async (content) => {
    const { response, text } = await ask(content);
    expect(response.headers.get("x-burhan-answer-refused")).toBe("true");
    expect(text).toMatch(/Never share|لا تشارك/);
    expect(text).not.toContain("4111");
    expect(text).not.toContain("482913");
  });

  it("answers in the user's language from the Directory and the recovery steps", async () => {
    const arabic = await ask("ما هو الموقع الرسمي لدائرة المالية بالفجيرة؟");
    expect(arabic.response.headers.get("x-burhan-answer-language")).toBe("ar");
    expect(arabic.text).toContain("fujairah.ae");
    const paid = await ask("I paid them, what now?");
    expect(paid.text).toContain(
      "Call your bank now using the number on the back of your card",
    );
    const clicked = await ask("ضغطت على الرابط");
    expect(clicked.text).toContain("أغلق الصفحة");
    // The Ministry of Finance website is verified with a source since task T1.02.
    const mof = await ask(
      "What is the official website of the Ministry of Finance?",
    );
    expect(mof.text).toContain("mof.gov.ae");
    expect(mof.text).not.toContain("not verified");
  });

  it("canonical JSON is stable whatever the key order", () => {
    expect(canonicalJson({ b: 1, a: [{ d: null, c: "x" }] })).toBe(
      '{"a":[{"c":"x","d":null}],"b":1}',
    );
    expect(hashEvidence({ b: 1, a: 2 })).toBe(hashEvidence({ a: 2, b: 1 }));
  });
});
