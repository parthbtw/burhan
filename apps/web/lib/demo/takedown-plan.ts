import "server-only";
// Works out which takedown requests a case needs, from the indicators it holds right now.
// One request per partner, in that partner's terms (DEMO_FACTS.md, takedown requests).
import { PARTNER_FIXTURES } from "./fixtures/people";
import { getStore } from "./store";
import type {
  CaseRow,
  IndicatorRow,
  PartnerRow,
  PartnerType,
  TakedownRequestType,
} from "./types";
import { caseIndicatorRows } from "./views";

export interface PlannedRequest {
  partner: PartnerRow;
  request_type: TakedownRequestType;
  indicator: IndicatorRow;
  targets: IndicatorRow[];
  summary: string;
}

function partnerOfType(type: PartnerType): PartnerRow | undefined {
  const partners = getStore().partners;
  return (
    partners.find((row) => row.partner_type === type && row.on_burhan) ??
    PARTNER_FIXTURES.find((row) => row.partner_type === type && row.on_burhan)
  );
}

const plural = (count: number, one: string, many: string) =>
  count === 1 ? one : `${count} ${many}`;

export function planTakedowns(caseRow: CaseRow): PlannedRequest[] {
  const members = caseIndicatorRows(caseRow.id);
  const live = (row: IndicatorRow) => row.status !== "neutralized";
  const ofType = (...types: IndicatorRow["type"][]) =>
    members
      .filter(
        ({ indicator }) => types.includes(indicator.type) && live(indicator),
      )
      .map(({ indicator }) => indicator);
  const has = (type: IndicatorRow["type"]) =>
    members.some(({ indicator }) => indicator.type === type);
  const primaryDomains = members
    .filter(
      ({ indicator, role }) =>
        role === "primary" && indicator.type === "domain" && live(indicator),
    )
    .map(({ indicator }) => indicator);
  const domains = ofType("domain").sort(
    (a, b) =>
      Number(primaryDomains.includes(b)) - Number(primaryDomains.includes(a)) ||
      a.value.localeCompare(b.value),
  );
  const planned: PlannedRequest[] = [];

  // Hosting: take the live site down. Needs to know who hosts it.
  const hosting = partnerOfType("hosting");
  if (hosting && has("hosting_provider") && primaryDomains.length > 0) {
    planned.push({
      partner: hosting,
      request_type: "remove_site",
      indicator: primaryDomains[0],
      targets: primaryDomains,
      summary:
        primaryDomains.length === 1
          ? `Remove site ${primaryDomains[0].display_value}`
          : `Remove ${primaryDomains.length} sites`,
    });
  }

  // Registrar: suspend every domain of the campaign. Needs to know the registrar.
  const registrar = partnerOfType("registrar");
  if (registrar && has("registrar") && domains.length > 0) {
    planned.push({
      partner: registrar,
      request_type: "suspend_domain",
      indicator: domains[0],
      targets: domains,
      summary:
        domains.length === 1
          ? `Suspend domain ${domains[0].display_value}`
          : `Suspend ${domains.length} domains`,
    });
  }

  // Telecom: block the spoofed sender name and the numbers the messages came from.
  const telecom = partnerOfType("telecom");
  const senders = ofType("sms_sender");
  const phones = ofType("phone");
  if (telecom && senders.length + phones.length > 0) {
    const parts: string[] = [];
    if (senders.length > 0) {
      parts.push(
        senders.length === 1
          ? `sender ${senders[0].display_value}`
          : `${senders.length} senders`,
      );
    }
    if (phones.length > 0)
      parts.push(plural(phones.length, "1 number", "numbers"));
    planned.push({
      partner: telecom,
      request_type: senders.length > 0 ? "block_sender" : "block_number",
      indicator: senders[0] ?? phones[0],
      targets: [...senders, ...phones],
      summary: `Block ${parts.join(" and ")}`,
    });
  }

  // Bank: freeze the account the payment page sends money to.
  const bank = partnerOfType("bank");
  const ibans = ofType("iban");
  if (bank && ibans.length > 0) {
    planned.push({
      partner: bank,
      request_type: "freeze_account",
      indicator: ibans[0],
      targets: ibans,
      summary:
        ibans.length === 1
          ? `Freeze account for the IBAN ${ibans[0].display_value}`
          : `Freeze ${ibans.length} accounts`,
    });
  }
  return planned;
}
