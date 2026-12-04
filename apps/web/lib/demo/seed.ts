// Builds the whole demo state from typed fixtures. Pure: the same "now" always gives the
// same data. Every time is relative to "now", so the exposure timer of the hero case is live.
// Everything is simulated demo data.
import { domainToUnicode } from "node:url";
import type { Language } from "@/lib/contracts";
import { sealMessageHash, sha256Hex } from "@/lib/seal/canonical";
import { normalizeSealCode, SEAL_ALPHABET } from "@/lib/seal/code";
import { formatUaePhone } from "./analyzer";
import { similarity, splitDomain } from "./domains";
import { HISTORICAL_CASES } from "./fixtures/history";
import {
  LOOKALIKE_ENTITY_SLUG,
  LOOKALIKE_FIXTURES,
  LOOKALIKE_OFFICIAL_DOMAIN,
  SIMULATED_REGISTRAR,
  type LookalikeFixture,
} from "./fixtures/lookalikes";
import {
  DATA_SOURCE_FIXTURES,
  FEE_REFUND_WARNING,
  KPI_BASELINE_FIXTURES,
  PARKING_FINE_WARNING,
} from "./fixtures/misc";
import {
  ANALYST_NAME,
  PARTNER_FIXTURES,
  PARTNER_IDS,
  PERSONA_FIXTURES,
} from "./fixtures/people";
import { CHANNEL_FIXTURES, ENTITY_FIXTURES } from "./fixtures/registry";
import {
  EXPIRED_SEAL_CODE,
  EXPIRED_SEALED_TEXT,
  GENUINE_SEAL_CODE,
  GENUINE_SEALED_SMS,
  GENUINE_SEALED_TEXT,
  HERO_CASE_ID,
  HERO_CASE_REF,
  HERO_DOMAIN,
  HERO_PHONES,
  HERO_REPORT_TEXTS_AR,
  HERO_REPORT_TEXTS_EN,
  HERO_SENDER_ID,
  HERO_TIMELINE_MINUTES_AGO,
  LEGAL_BASIS_LINE,
  OFFICIAL_SENDER_ID,
  SISTER_DOMAINS,
  UNKNOWN_SEAL_CODE,
} from "./fixtures/scenario";
import type {
  CaseEventRow,
  CaseIndicatorRow,
  CaseRow,
  CaseStatus,
  ChannelRow,
  DemoData,
  EntityRow,
  IndicatorRow,
  IndicatorStatus,
  LookalikeRisk,
  LookalikeRow,
  SignalRow,
  TakedownEventRow,
  TakedownRow,
} from "./types";
import type { IndicatorType } from "@/lib/contracts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const REQUESTING_ENTITY = "Government of Fujairah Finance Department";
export const DEMO_CONTACT =
  "Burhan case desk, Fujairah Finance Department (simulated contact)";

export function indicatorId(type: IndicatorType, value: string): string {
  return `${type}:${value}`;
}

export function caseIdForNumber(number: number): string {
  return `case-${String(number).padStart(4, "0")}`;
}

export function caseRefForNumber(number: number, year = 2026): string {
  return `BRH-${year}-${String(number).padStart(4, "0")}`;
}

// A short code a reporter can quote later. Deterministic for seeded reports.
export function trackingCodeFromNumber(seedNumber: number): string {
  let value = (Math.imul(seedNumber + 1, 2654435761) >>> 0) % 32 ** 6;
  let code = "";
  for (let i = 0; i < 6; i++) {
    code = SEAL_ALPHABET[value % 32] + code;
    value = Math.floor(value / 32);
  }
  return `RPT-${code}`;
}

// How close a look-alike name is to the official name, from 0 to 1.
export function lookalikeSimilarity(
  candidate: string,
  official: string,
): number {
  const brand = splitDomain(official)?.label ?? official;
  const parts = splitDomain(candidate);
  if (!parts) return 0;
  const labels = [parts.label, ...parts.subdomain].map((label) => {
    if (!label.startsWith("xn--")) return label;
    return domainToUnicode(`${label}.com`).replace(/\.com$/, "") || label;
  });
  return Math.max(...labels.map((label) => similarity(label, brand)));
}

export function buildLookalikeRow(
  fixture: LookalikeFixture,
  entityId: string,
  now: Date,
  listedHoursAgo?: number,
): LookalikeRow {
  const iso = (hoursAgo: number) =>
    new Date(now.getTime() - hoursAgo * HOUR).toISOString();
  const registered = fixture.registered_hours_ago !== undefined;
  const firstListed = listedHoursAgo ?? fixture.registered_hours_ago ?? 30 * 24;
  const changes = fixture.changes ?? [];
  // With recorded changes the candidate started as a plain registration ("watch").
  const initial: LookalikeRisk = changes.length > 0 ? "watch" : fixture.risk;
  const history: LookalikeRow["status_history"] = [
    { at: iso(firstListed), from: null, to: initial },
  ];
  let previous = initial;
  for (const [hoursAgo, risk] of changes) {
    history.push({ at: iso(hoursAgo), from: previous, to: risk });
    previous = risk;
  }
  return {
    id: `la-${fixture.candidate}`,
    entity_id: entityId,
    official_domain: LOOKALIKE_OFFICIAL_DOMAIN,
    candidate: fixture.candidate,
    fuzzer: fixture.fuzzer,
    similarity: lookalikeSimilarity(
      fixture.candidate,
      LOOKALIKE_OFFICIAL_DOMAIN,
    ),
    registered,
    registered_at: registered
      ? iso(fixture.registered_hours_ago as number)
      : null,
    registrar: registered ? SIMULATED_REGISTRAR : null,
    has_dns: fixture.has_dns ?? false,
    has_mx: fixture.has_mx ?? false,
    has_website: fixture.has_website ?? false,
    has_cert: fixture.cert_hours_ago !== undefined,
    cert_first_seen_at:
      fixture.cert_hours_ago !== undefined ? iso(fixture.cert_hours_ago) : null,
    page_title: fixture.page_title ?? null,
    risk: fixture.risk,
    defensive_flag: fixture.defensive ?? false,
    status_history: history,
    first_detected_at: iso(firstListed),
    last_checked_at: iso(35 / 60),
    is_demo: true,
  };
}

export function seed(now: Date): DemoData {
  const t = now.getTime();
  const iso = (msAgo: number) => new Date(t - msAgo).toISOString();
  const seededAt = now.toISOString();

  // Registry

  const entities: EntityRow[] = ENTITY_FIXTURES.map((fixture) => ({
    ...fixture,
    id: `ent-${fixture.slug}`,
    is_demo: true,
  }));
  const entityId = (slug: string) => `ent-${slug}`;

  const channels: ChannelRow[] = CHANNEL_FIXTURES.map((fixture, index) => ({
    id: `ch-${String(index + 1).padStart(4, "0")}`,
    entity_id: entityId(fixture.entity_slug),
    channel_type: fixture.channel_type,
    value: fixture.value,
    display_value: fixture.display_value,
    label_en: fixture.label_en ?? null,
    label_ar: fixture.label_ar ?? null,
    platform: fixture.platform ?? null,
    status: "active",
    owner_name: fixture.owner_name ?? null,
    owner_role: fixture.owner_role ?? null,
    source_url: fixture.source_url,
    verified_at: fixture.verified_at,
    is_placeholder: fixture.is_placeholder,
    renewal_due_at:
      fixture.renewal_in_days !== undefined
        ? new Date(t + fixture.renewal_in_days * DAY).toISOString()
        : null,
    is_demo: true,
    created_at: iso(60 * DAY),
    updated_at: iso(DAY),
  }));

  // Indicators

  const indicators: IndicatorRow[] = [];
  const addIndicator = (
    type: IndicatorType,
    value: string,
    display: string,
    status: IndicatorStatus,
    firstSeenMsAgo: number,
    extra: Partial<IndicatorRow> = {},
  ): string => {
    const id = indicatorId(type, value);
    indicators.push({
      id,
      type,
      value,
      display_value: display,
      status,
      risk_score: null,
      first_seen_at: iso(firstSeenMsAgo),
      first_live_at: null,
      last_seen_at: iso(firstSeenMsAgo),
      confirmed_at: null,
      confirmed_by: null,
      neutralized_at: null,
      is_demo: true,
      created_at: iso(firstSeenMsAgo),
      updated_at: iso(firstSeenMsAgo),
      ...extra,
    });
    return id;
  };

  const cases: CaseRow[] = [];
  const caseIndicators: CaseIndicatorRow[] = [];
  const caseEvents: CaseEventRow[] = [];
  const signals: SignalRow[] = [];
  const takedowns: TakedownRow[] = [];
  const takedownEvents: TakedownEventRow[] = [];
  let eventSeq = 0;
  const addEvent = (
    caseId: string,
    msAgo: number,
    actor: { role: string; name: string },
    type: CaseEventRow["event_type"],
    note: string,
    from: CaseStatus | null = null,
    to: CaseStatus | null = null,
  ) => {
    eventSeq += 1;
    caseEvents.push({
      id: `evt-${String(eventSeq).padStart(4, "0")}`,
      case_id: caseId,
      actor_role: actor.role,
      actor_name: actor.name,
      event_type: type,
      from_status: from,
      to_status: to,
      note,
      created_at: iso(msAgo),
    });
  };
  const system = { role: "system", name: "Burhan" };
  const watch = { role: "system", name: "Look-alike Watch" };
  const analyst = { role: "analyst", name: ANALYST_NAME };

  // Hero case: BRH-2026-0107 "Fee refund SMS campaign"

  const line = HERO_TIMELINE_MINUTES_AGO;
  const heroDomainId = addIndicator(
    "domain",
    HERO_DOMAIN,
    HERO_DOMAIN,
    "confirmed_fake",
    line.domain_registered * MINUTE,
    {
      risk_score: 0.99,
      first_live_at: iso(line.first_live * MINUTE),
      last_seen_at: iso(5 * MINUTE),
      confirmed_at: iso(line.verified * MINUTE),
      confirmed_by: ANALYST_NAME,
      updated_at: iso(line.verified * MINUTE),
    },
  );
  const heroSenderId = addIndicator(
    "sms_sender",
    HERO_SENDER_ID,
    HERO_SENDER_ID,
    "suspicious",
    line.first_report * MINUTE,
    { last_seen_at: iso(5 * MINUTE) },
  );
  const heroPhoneIds = HERO_PHONES.map((phone, index) =>
    addIndicator(
      "phone",
      phone,
      formatUaePhone(phone),
      "suspicious",
      (line.first_report - 6 * (index + 1)) * MINUTE,
      { last_seen_at: iso((14 + index * 9) * MINUTE) },
    ),
  );

  cases.push({
    id: HERO_CASE_ID,
    ref: HERO_CASE_REF,
    title: "Fee refund SMS campaign",
    summary:
      "Citizens report SMS messages that promise a fee refund of AED 350 from the Fujairah Finance Department. The link leads to fujairah-refund.com, a look-alike of the official fujairah.ae.",
    status: "verified",
    severity: "critical",
    risk_score: 0.99,
    impersonated_entity_id: entityId("fujairah-finance"),
    owner_name: ANALYST_NAME,
    // Section 15.6: first seen is the earliest evidence, here the domain registration.
    first_seen_at: iso(line.domain_registered * MINUTE),
    first_live_at: iso(line.first_live * MINUTE),
    identified_at: iso(line.verified * MINUTE),
    action_started_at: null,
    neutralized_at: null,
    closed_at: null,
    sla_due_at: new Date(t - line.verified * MINUTE + 4 * HOUR).toISOString(),
    seed_report_count: 0,
    is_demo: true,
    created_at: iso(line.case_opened * MINUTE),
    updated_at: iso(line.verified * MINUTE),
  });
  caseIndicators.push(
    { case_id: HERO_CASE_ID, indicator_id: heroDomainId, role: "primary" },
    { case_id: HERO_CASE_ID, indicator_id: heroSenderId, role: "related" },
    ...heroPhoneIds.map((id): CaseIndicatorRow => ({
      case_id: HERO_CASE_ID,
      indicator_id: id,
      role: "related",
    })),
  );
  addEvent(
    HERO_CASE_ID,
    line.domain_registered * MINUTE,
    watch,
    "evidence",
    `Domain ${HERO_DOMAIN} registered with ${SIMULATED_REGISTRAR}.`,
  );
  addEvent(
    HERO_CASE_ID,
    line.certificate_first_seen * MINUTE,
    watch,
    "evidence",
    `Security certificate first seen for ${HERO_DOMAIN}.`,
  );
  addEvent(
    HERO_CASE_ID,
    line.first_live * MINUTE,
    watch,
    "evidence",
    `Website at ${HERO_DOMAIN} first seen live.`,
  );
  addEvent(
    HERO_CASE_ID,
    line.first_report * MINUTE,
    system,
    "evidence",
    "First citizen report received in Burhan Verify.",
  );
  addEvent(
    HERO_CASE_ID,
    line.case_opened * MINUTE,
    system,
    "status_change",
    `Case opened by clustering: 2 citizen reports share ${HERO_DOMAIN}.`,
    null,
    "new",
  );
  addEvent(
    HERO_CASE_ID,
    line.triage_started * MINUTE,
    analyst,
    "status_change",
    "Reports are rising quickly. Reviewing the link and the sender.",
    "new",
    "triage",
  );
  addEvent(
    HERO_CASE_ID,
    line.verified * MINUTE,
    analyst,
    "status_change",
    `Verified as impersonation of the Fujairah Finance Department. ${HERO_DOMAIN} marked as confirmed fake.`,
    "triage",
    "verified",
  );

  // 40 citizen reports over the last 6 hours, English and Arabic, with small variations.
  const heroSenders = [
    HERO_SENDER_ID,
    HERO_PHONES[0],
    HERO_SENDER_ID,
    HERO_PHONES[1],
  ];
  let english = 0;
  for (let i = 0; i < 40; i++) {
    const minutesAgo =
      i === 0
        ? line.first_report
        : line.first_report - Math.round(i * 9.1) + ((i * 7) % 4);
    const language: Language = i % 3 === 2 ? "ar" : "en";
    const text =
      language === "ar"
        ? HERO_REPORT_TEXTS_AR[((i - 2) / 3) % HERO_REPORT_TEXTS_AR.length]
        : HERO_REPORT_TEXTS_EN[english++ % HERO_REPORT_TEXTS_EN.length];
    const sender = heroSenders[i % heroSenders.length];
    const fromNumber = sender.startsWith("+");
    signals.push({
      id: `sig-0107-${String(i + 1).padStart(2, "0")}`,
      source: "citizen_report",
      channel_type: fromNumber ? "phone_number" : "sms_sender_id",
      content_hash: sealMessageHash(text),
      content_redacted: text,
      language,
      sender_input: fromNumber ? formatUaePhone(sender) : sender,
      verdict_at_submit:
        minutesAgo > line.verified ? "suspicious" : "confirmed_fake",
      risk_score: 0.99,
      anonymous: true,
      consent: true,
      contact_provided: false,
      tracking_code: trackingCodeFromNumber(i),
      case_id: HERO_CASE_ID,
      indicator_ids: [
        heroDomainId,
        fromNumber ? indicatorId("phone", sender) : heroSenderId,
      ],
      is_demo: true,
      created_at: iso(minutesAgo * MINUTE),
    });
  }

  // The sister sites are known to Look-alike Watch, but no analyst has linked them yet.
  SISTER_DOMAINS.forEach((domain, index) => {
    const hoursAgo = index === 0 ? 30 : 20;
    const id = addIndicator(
      "domain",
      domain,
      domain,
      "suspicious",
      hoursAgo * HOUR,
    );
    signals.push({
      id: `sig-watch-${index + 1}`,
      source: "lookalike_watch",
      channel_type: "domain",
      content_hash: null,
      content_redacted:
        index === 0
          ? `Look-alike Watch: ${domain} now has mail servers set up. Risk changed to warning.`
          : `Look-alike Watch: ${domain} now shows a website. Risk changed to warning.`,
      language: "en",
      sender_input: null,
      verdict_at_submit: null,
      risk_score: 0.6,
      anonymous: true,
      consent: true,
      contact_provided: false,
      tracking_code: null,
      case_id: null,
      indicator_ids: [id],
      is_demo: true,
      created_at: iso(hoursAgo * HOUR),
    });
  });

  // Open case BRH-2026-0105 "Fake fines payment page"

  const finesDomain = "fujairah-fines-pay.example";
  const finesId = addIndicator(
    "domain",
    finesDomain,
    finesDomain,
    "suspicious",
    46 * HOUR,
    {
      first_live_at: iso(44 * HOUR),
      last_seen_at: iso(9 * HOUR),
      risk_score: 0.93,
    },
  );
  const finesCaseId = caseIdForNumber(105);
  cases.push({
    id: finesCaseId,
    ref: caseRefForNumber(105),
    title: "Fake fines payment page",
    summary:
      "Reports of messages that ask people to pay a government fine by card on a page that is not official. Under review by the analyst.",
    status: "triage",
    severity: "high",
    risk_score: 0.93,
    impersonated_entity_id: entityId("fujairah-government"),
    owner_name: ANALYST_NAME,
    first_seen_at: iso(46 * HOUR),
    first_live_at: iso(44 * HOUR),
    identified_at: null,
    action_started_at: null,
    neutralized_at: null,
    closed_at: null,
    sla_due_at: null,
    seed_report_count: 0,
    is_demo: true,
    created_at: iso(45.5 * HOUR),
    updated_at: iso(9 * HOUR),
  });
  caseIndicators.push({
    case_id: finesCaseId,
    indicator_id: finesId,
    role: "primary",
  });
  addEvent(
    finesCaseId,
    45.5 * HOUR,
    system,
    "status_change",
    `Case opened by clustering: 2 citizen reports share ${finesDomain}.`,
    null,
    "new",
  );
  addEvent(
    finesCaseId,
    40 * HOUR,
    analyst,
    "status_change",
    "Checking whether the page is live and what it asks for.",
    "new",
    "triage",
  );
  const finesTexts: Array<[Language, string]> = [
    [
      "en",
      `Fujairah Government: you have an unpaid fine of AED 200. Pay now to avoid extra fees: https://${finesDomain}/pay`,
    ],
    [
      "ar",
      `حكومة الفجيرة: لديك مخالفة غير مدفوعة بقيمة 200 درهم. ادفع الآن لتجنب رسوم إضافية: https://${finesDomain}/pay`,
    ],
  ];
  [45.6, 45.5, 37, 28, 16, 9].forEach((hoursAgo, index) => {
    const [language, text] = finesTexts[index % 2];
    signals.push({
      id: `sig-0105-${String(index + 1).padStart(2, "0")}`,
      source: "citizen_report",
      channel_type: "phone_number",
      content_hash: sealMessageHash(text),
      content_redacted: text,
      language,
      sender_input: null,
      verdict_at_submit: "suspicious",
      risk_score: 0.93,
      anonymous: true,
      consent: true,
      contact_provided: false,
      tracking_code: trackingCodeFromNumber(200 + index),
      case_id: finesCaseId,
      indicator_ids: [finesId],
      is_demo: true,
      created_at: iso(hoursAgo * HOUR),
    });
  });

  // Open case BRH-2026-0106 "Sender ID spoofing test"

  const spoofSender = "FUJFIN-INFO";
  const spoofId = addIndicator(
    "sms_sender",
    spoofSender,
    spoofSender,
    "suspicious",
    20 * HOUR,
    {
      last_seen_at: iso(3 * HOUR),
    },
  );
  const spoofCaseId = caseIdForNumber(106);
  cases.push({
    id: spoofCaseId,
    ref: caseRefForNumber(106),
    title: "Sender ID spoofing test",
    summary:
      "A few reports of messages from a sender name that looks like the department. No link so far. Waiting for triage.",
    status: "new",
    severity: "medium",
    risk_score: 0.55,
    impersonated_entity_id: entityId("fujairah-finance"),
    owner_name: null,
    first_seen_at: iso(20 * HOUR),
    first_live_at: null,
    identified_at: null,
    action_started_at: null,
    neutralized_at: null,
    closed_at: null,
    sla_due_at: null,
    seed_report_count: 0,
    is_demo: true,
    created_at: iso(19.8 * HOUR),
    updated_at: iso(3 * HOUR),
  });
  caseIndicators.push({
    case_id: spoofCaseId,
    indicator_id: spoofId,
    role: "primary",
  });
  addEvent(
    spoofCaseId,
    19.8 * HOUR,
    system,
    "status_change",
    `Case opened from a citizen report about the sender name ${spoofSender}.`,
    null,
    "new",
  );
  const spoofTexts: Array<[Language, string]> = [
    [
      "en",
      "Fujairah Finance service notice. Reply YES to confirm your account.",
    ],
    ["ar", "إشعار خدمة من مالية الفجيرة. أرسل نعم لتأكيد حسابك."],
  ];
  [20, 11, 3].forEach((hoursAgo, index) => {
    const [language, text] = spoofTexts[index % 2];
    signals.push({
      id: `sig-0106-${String(index + 1).padStart(2, "0")}`,
      source: "citizen_report",
      channel_type: "sms_sender_id",
      content_hash: sealMessageHash(text),
      content_redacted: text,
      language,
      sender_input: spoofSender,
      verdict_at_submit: "suspicious",
      risk_score: 0.55,
      anonymous: true,
      consent: true,
      contact_provided: false,
      tracking_code: trackingCodeFromNumber(300 + index),
      case_id: spoofCaseId,
      indicator_ids: [spoofId],
      is_demo: true,
      created_at: iso(hoursAgo * HOUR),
    });
  });

  // 15 closed historical cases, each with one resolved takedown request.

  for (const item of HISTORICAL_CASES) {
    const id = caseIdForNumber(item.number);
    const identifiedAgo = item.identified_days_ago * DAY;
    const firstSeenAgo = identifiedAgo + item.tti_hours * HOUR;
    const firstLiveAgo = firstSeenAgo - item.live_offset_hours * HOUR;
    const neutralizedAgo = firstLiveAgo - item.exposure_hours * HOUR;
    const sentAgo = identifiedAgo - 0.5 * HOUR;
    const acknowledgedAgo = sentAgo - item.ack_minutes * MINUTE;
    const closedAgo = neutralizedAgo - 36 * HOUR;
    const partnerId = PARTNER_IDS[item.partner];
    const partner = PARTNER_FIXTURES.find((row) => row.id === partnerId);
    const partnerActor = { role: "partner", name: partner?.name ?? "Partner" };

    const indId = addIndicator(
      item.indicator.type,
      item.indicator.value,
      item.indicator.value,
      "neutralized",
      firstSeenAgo,
      {
        first_live_at: iso(firstLiveAgo),
        last_seen_at: iso(neutralizedAgo),
        confirmed_at: iso(identifiedAgo),
        confirmed_by: ANALYST_NAME,
        neutralized_at: iso(neutralizedAgo),
        updated_at: iso(neutralizedAgo),
      },
    );
    cases.push({
      id,
      ref: caseRefForNumber(item.number),
      title: item.title,
      summary: "Closed historical case (illustrative demo data).",
      status: "closed",
      severity: item.severity,
      risk_score: 0.9,
      impersonated_entity_id: entityId(item.entity_slug),
      owner_name: ANALYST_NAME,
      first_seen_at: iso(firstSeenAgo),
      first_live_at: iso(firstLiveAgo),
      identified_at: iso(identifiedAgo),
      action_started_at: iso(sentAgo),
      neutralized_at: iso(neutralizedAgo),
      closed_at: iso(closedAgo),
      sla_due_at: null,
      seed_report_count: item.reports,
      is_demo: true,
      created_at: iso(firstSeenAgo - 20 * MINUTE),
      updated_at: iso(closedAgo),
    });
    caseIndicators.push({ case_id: id, indicator_id: indId, role: "primary" });
    addEvent(
      id,
      firstSeenAgo - 20 * MINUTE,
      system,
      "status_change",
      "Case opened by clustering citizen reports.",
      null,
      "new",
    );
    addEvent(
      id,
      identifiedAgo,
      analyst,
      "status_change",
      "Verified as impersonation.",
      "new",
      "verified",
    );
    addEvent(
      id,
      sentAgo,
      analyst,
      "status_change",
      `Takedown request sent to ${partner?.name}.`,
      "verified",
      "action",
    );
    addEvent(
      id,
      neutralizedAgo,
      partnerActor,
      "status_change",
      "Action taken. Burhan confirmed the channel is offline.",
      "action",
      "monitoring",
    );
    addEvent(
      id,
      closedAgo,
      analyst,
      "status_change",
      "No recurrence during monitoring. Closed.",
      "monitoring",
      "closed",
    );

    const takedownId = `td-${String(item.number).padStart(4, "0")}-${item.partner}`;
    takedowns.push({
      id: takedownId,
      case_id: id,
      partner_id: partnerId,
      indicator_id: indId,
      target_ids: [indId],
      request_type:
        item.partner === "hosting"
          ? "remove_site"
          : item.partner === "registrar"
            ? "suspend_domain"
            : "block_sender",
      status: "resolved",
      summary:
        item.partner === "hosting"
          ? `Remove site ${item.indicator.value}`
          : item.partner === "registrar"
            ? `Suspend domain ${item.indicator.value}`
            : `Block sender ${item.indicator.value}`,
      payload: {
        requesting_entity: REQUESTING_ENTITY,
        why_fake: [
          "Confirmed by the analyst after citizen reports.",
          "Imitates an official channel of the department.",
        ],
        evidence_pack_sha256: null,
        urgency: item.severity,
        response_deadline: new Date(
          t - sentAgo + (partner?.sla_hours ?? 24) * HOUR,
        ).toISOString(),
        contact: DEMO_CONTACT,
        legal_basis: LEGAL_BASIS_LINE,
      },
      evidence_pack_id: null,
      approved_by: ANALYST_NAME,
      sent_at: iso(sentAgo),
      acknowledged_at: iso(acknowledgedAgo),
      actioned_at: iso(neutralizedAgo),
      verified_offline_at: iso(neutralizedAgo),
      reason: null,
      is_demo: true,
      created_at: iso(identifiedAgo - 10 * MINUTE),
      updated_at: iso(neutralizedAgo),
    });
    takedownEvents.push(
      {
        id: `tde-${item.number}-1`,
        request_id: takedownId,
        actor_role: "analyst",
        actor_name: ANALYST_NAME,
        event: "sent",
        note: null,
        created_at: iso(sentAgo),
      },
      {
        id: `tde-${item.number}-2`,
        request_id: takedownId,
        actor_role: "partner",
        actor_name: partnerActor.name,
        event: "received",
        note: null,
        created_at: iso(acknowledgedAgo),
      },
      {
        id: `tde-${item.number}-3`,
        request_id: takedownId,
        actor_role: "partner",
        actor_name: partnerActor.name,
        event: "action_taken",
        note: null,
        created_at: iso(neutralizedAgo),
      },
    );
  }

  // Look-alike Watch

  const lookalikes = LOOKALIKE_FIXTURES.map((fixture) =>
    buildLookalikeRow(fixture, entityId(LOOKALIKE_ENTITY_SLUG), now),
  );

  // Seals

  const sealEntity = entityId("fujairah-finance");
  const genuineCode = normalizeSealCode(GENUINE_SEAL_CODE) as string;
  const expiredCode = normalizeSealCode(EXPIRED_SEAL_CODE) as string;
  const unknownCode = normalizeSealCode(UNKNOWN_SEAL_CODE) as string;

  return {
    seeded_at: seededAt,
    entities,
    channels,
    partners: PARTNER_FIXTURES.map((row) => ({ ...row })),
    demoUsers: PERSONA_FIXTURES.map((row) => ({ ...row })),
    indicators,
    indicatorLinks: [],
    signals,
    cases,
    caseIndicators,
    caseEvents,
    investigations: [],
    evidencePacks: [],
    custodyEvents: [],
    takedowns,
    takedownEvents,
    lookalikes,
    alerts: [
      {
        id: "alert-parking-fines",
        case_id: caseIdForNumber(97),
        ...PARKING_FINE_WARNING,
        status: "published",
        ai_generated: false,
        approved_by: "Comms officer",
        published_at: iso(30 * DAY),
        is_demo: true,
        created_at: iso(30 * DAY + 2 * HOUR),
      },
      {
        id: "alert-fee-refund",
        case_id: HERO_CASE_ID,
        ...FEE_REFUND_WARNING,
        status: "draft",
        ai_generated: false,
        approved_by: null,
        published_at: null,
        is_demo: true,
        created_at: iso(20 * MINUTE),
      },
    ],
    seals: [
      {
        id: `seal-${genuineCode}`,
        code: genuineCode,
        entity_id: sealEntity,
        channel: "sms",
        sender_id: OFFICIAL_SENDER_ID,
        display_text: GENUINE_SEALED_TEXT,
        sealed_text: GENUINE_SEALED_SMS,
        message_hash: sealMessageHash(GENUINE_SEALED_SMS),
        recipient_hash: null,
        issued_by: ANALYST_NAME,
        issued_at: iso(3 * HOUR),
        expires_at: new Date(t - 3 * HOUR + 30 * DAY).toISOString(),
        status: "active",
        verify_count: 0,
        last_verified_at: null,
        is_demo: true,
      },
      {
        // Expired on 2 Nov 2026 in the demo story: 8 days before "now".
        id: `seal-${expiredCode}`,
        code: expiredCode,
        entity_id: sealEntity,
        channel: "sms",
        sender_id: OFFICIAL_SENDER_ID,
        display_text: EXPIRED_SEALED_TEXT,
        sealed_text: `${EXPIRED_SEALED_TEXT} Burhan code: ${EXPIRED_SEAL_CODE}`,
        message_hash: sealMessageHash(EXPIRED_SEALED_TEXT),
        recipient_hash: null,
        issued_by: ANALYST_NAME,
        issued_at: iso(38 * DAY),
        expires_at: iso(8 * DAY),
        status: "active",
        verify_count: 2,
        last_verified_at: iso(12 * DAY),
        is_demo: true,
      },
    ],
    sealVerifications: [
      {
        id: "sv-0001",
        seal_id: null,
        code_input: unknownCode,
        result: "unknown",
        text_hash: sha256Hex("seeded demo attempt"),
        sender_input: null,
        created_at: iso(26 * HOUR),
      },
    ],
    checks: [],
    feedback: [],
    dataSources: DATA_SOURCE_FIXTURES.map((row) => ({ ...row })),
    kpiBaselines: KPI_BASELINE_FIXTURES.map((row) => ({ ...row })),
    auditLog: [],
  };
}
