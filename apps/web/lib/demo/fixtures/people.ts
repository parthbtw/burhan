// Simulated partners and the seven "View as" personas. All fictional.
import type { DemoUserRow, PartnerRow } from "../types";

export const PARTNER_IDS = {
  hosting: "prt-hosting",
  registrar: "prt-registrar",
  telecom: "prt-telecom",
  bank: "prt-bank",
  overseasHosting: "prt-overseas-hosting",
} as const;

export const PARTNER_FIXTURES: PartnerRow[] = [
  {
    id: PARTNER_IDS.hosting,
    name: "Hosting Provider (simulated)",
    partner_type: "hosting",
    is_simulated: true,
    on_burhan: true,
    abuse_contact: "Abuse desk (simulated)",
    request_format: "portal",
    sla_hours: 4,
    is_demo: true,
  },
  {
    id: PARTNER_IDS.registrar,
    name: "Domain Registrar (simulated)",
    partner_type: "registrar",
    is_simulated: true,
    on_burhan: true,
    abuse_contact: "Registrar abuse desk (simulated)",
    request_format: "portal",
    sla_hours: 24,
    is_demo: true,
  },
  {
    id: PARTNER_IDS.telecom,
    name: "Telecom Operator (simulated)",
    partner_type: "telecom",
    is_simulated: true,
    on_burhan: true,
    abuse_contact: "Messaging fraud desk (simulated)",
    request_format: "portal",
    sla_hours: 4,
    is_demo: true,
  },
  {
    id: PARTNER_IDS.bank,
    name: "Bank (simulated)",
    partner_type: "bank",
    is_simulated: true,
    on_burhan: true,
    abuse_contact: "Fraud operations desk (simulated)",
    request_format: "portal",
    sla_hours: 24,
    is_demo: true,
  },
  {
    // Not on Burhan: used only for the P1 escalation example.
    id: PARTNER_IDS.overseasHosting,
    name: "Overseas Hosting Co. (simulated)",
    partner_type: "hosting",
    is_simulated: true,
    on_burhan: false,
    abuse_contact: "Abuse form (simulated)",
    request_format: "email",
    sla_hours: 72,
    is_demo: true,
  },
];

export const PERSONA_IDS = {
  analyst: "analyst-aisha",
  legal: "legal-reviewer",
  comms: "comms-officer",
  hosting: "partner-hosting",
  registrar: "partner-registrar",
  telecom: "partner-telecom",
  bank: "partner-bank",
} as const;

export const DEFAULT_PERSONA_ID = PERSONA_IDS.analyst;

export const ANALYST_NAME = "Aisha";

export const PERSONA_FIXTURES: DemoUserRow[] = [
  {
    id: PERSONA_IDS.analyst,
    display_name: ANALYST_NAME,
    title: "Analyst, Fujairah Finance Department",
    initials: "AH",
    role: "analyst",
    partner_id: null,
    entity_id: "ent-fujairah-finance",
  },
  {
    id: PERSONA_IDS.legal,
    display_name: "Legal reviewer",
    title: "Legal, Fujairah Finance Department",
    initials: "LR",
    role: "legal",
    partner_id: null,
    entity_id: "ent-fujairah-finance",
  },
  {
    id: PERSONA_IDS.comms,
    display_name: "Comms officer",
    title: "Communications, Fujairah Finance Department",
    initials: "CO",
    role: "comms",
    partner_id: null,
    entity_id: "ent-fujairah-finance",
  },
  {
    id: PERSONA_IDS.hosting,
    display_name: "Hosting Provider (simulated)",
    title: "Abuse analyst",
    initials: "HP",
    role: "partner",
    partner_id: PARTNER_IDS.hosting,
    entity_id: null,
  },
  {
    id: PERSONA_IDS.registrar,
    display_name: "Domain Registrar (simulated)",
    title: "Abuse analyst",
    initials: "DR",
    role: "partner",
    partner_id: PARTNER_IDS.registrar,
    entity_id: null,
  },
  {
    id: PERSONA_IDS.telecom,
    display_name: "Telecom Operator (simulated)",
    title: "Messaging fraud analyst",
    initials: "TO",
    role: "partner",
    partner_id: PARTNER_IDS.telecom,
    entity_id: null,
  },
  {
    id: PERSONA_IDS.bank,
    display_name: "Bank (simulated)",
    title: "Fraud operations analyst",
    initials: "BK",
    role: "partner",
    partner_id: PARTNER_IDS.bank,
    entity_id: null,
  },
];
