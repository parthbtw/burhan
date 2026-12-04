import "server-only";
// Look-alike Watch against the demo store. The default scan is simulated: nothing is looked
// up on the internet. A live scan asks the engine for real DNS and RDAP checks of fresh
// candidates and keeps the seeded demo rows (and the "new today" trigger) untouched.
import type {
  LookalikeDomain,
  LookalikeScanResponse,
  LookalikesCheckResponse,
} from "@/lib/contracts";
import { engine, EngineUnavailableError } from "@/lib/engine";
import { logger } from "@/lib/logger";
import {
  LOOKALIKE_ENTITY_SLUG,
  LOOKALIKE_OFFICIAL_DOMAIN,
  NEW_TODAY_LOOKALIKE,
} from "./fixtures/lookalikes";
import { buildLookalikeRow, indicatorId } from "./seed";
import { getStore, mutate, nextId } from "./store";
import type { DemoStore } from "./store";
import type { LookalikeRow, LookalikeRisk } from "./types";
import {
  isLiveLookalike,
  LIVE_LOOKALIKE_ID_PREFIX,
  toLookalike,
} from "./views";

type LookalikeCheckResult = LookalikesCheckResponse["results"][number];

// How many fresh candidates one live scan checks, and how many go to the engine per call
// (the engine checks up to 20 at once, so each call stays well inside the client timeout).
export const LIVE_SCAN_LIMIT = 30;
const CHECK_BATCH = 20;
// Unregistered names this close to the official one go on the defensive list.
const DEFENSIVE_SIMILARITY = 0.9;

const RISK_ORDER: Record<LookalikeRisk, number> = {
  critical: 0,
  warning: 1,
  watch: 2,
  unregistered: 3,
};

export function listLookalikes(): LookalikeDomain[] {
  return [...getStore().lookalikes]
    .sort(
      (a, b) =>
        RISK_ORDER[a.risk] - RISK_ORDER[b.risk] ||
        b.first_detected_at.localeCompare(a.first_detected_at) ||
        a.candidate.localeCompare(b.candidate),
    )
    .map(toLookalike);
}

// Simulated scan: every candidate is marked as checked now. New finds come from the demo trigger.
export function scanLookalikes(now: Date = new Date()): LookalikeScanResponse {
  const scanned = mutate((store) => {
    for (const row of store.lookalikes) row.last_checked_at = now.toISOString();
    return store.lookalikes.length;
  });
  return {
    lookalikes: listLookalikes(),
    scanned,
    changed: 0,
    simulated: true,
    fallback: null,
  };
}

function liveId(candidate: string): string {
  return `${LIVE_LOOKALIKE_ID_PREFIX}${candidate}`;
}

// Live scan: the engine generates candidates for the official domain and checks them with
// DNS and RDAP. Seeded demo rows keep their simulated data. Falls back to the simulated scan
// when the engine is mocked, unreachable, or answers with simulated results (LIVE_LOOKUPS off).
export async function scanLookalikesLive(
  now: Date = new Date(),
): Promise<LookalikeScanResponse> {
  const fallback = (
    reason: NonNullable<LookalikeScanResponse["fallback"]>,
  ): LookalikeScanResponse => ({ ...scanLookalikes(now), fallback: reason });
  if (engine.isMock()) return fallback("engine_unavailable");

  let generated;
  const results: LookalikeCheckResult[] = [];
  try {
    generated = await engine.lookalikesGenerate({
      domain: LOOKALIKE_OFFICIAL_DOMAIN,
      limit: LIVE_SCAN_LIMIT + 10,
    });
    const seeded = new Set(
      getStore()
        .lookalikes.filter((row) => !isLiveLookalike(row))
        .map((row) => row.candidate),
    );
    seeded.add(NEW_TODAY_LOOKALIKE.candidate);
    const fresh = generated.candidates
      .filter((item) => !seeded.has(item.candidate))
      .slice(0, LIVE_SCAN_LIMIT);
    for (let index = 0; index < fresh.length; index += CHECK_BATCH) {
      const batch = fresh.slice(index, index + CHECK_BATCH);
      const checked = await engine.lookalikesCheck({
        candidates: batch.map((item) => item.candidate),
      });
      results.push(...checked.results);
    }
  } catch (error) {
    if (error instanceof EngineUnavailableError) {
      logger.warn("live look-alike scan fell back to simulated", {
        error: error.message,
      });
      return fallback("engine_unavailable");
    }
    throw error;
  }
  if (results.length === 0 || results.some((item) => item.simulated)) {
    return fallback("live_lookups_off");
  }

  const meta = new Map(
    generated.candidates.map((item) => [item.candidate, item]),
  );
  const changed = mutate((store) =>
    applyLiveResults(store, generated.official_domain, results, meta, now),
  );
  // Seeded rows are part of every scan too: mark them checked like the simulated scan does.
  const seededCount = mutate((store) => {
    let count = 0;
    for (const row of store.lookalikes) {
      if (isLiveLookalike(row)) continue;
      row.last_checked_at = now.toISOString();
      count += 1;
    }
    return count;
  });
  return {
    lookalikes: listLookalikes(),
    scanned: results.length + seededCount,
    changed,
    simulated: false,
    fallback: null,
  };
}

// Writes live check results into the store and returns how many rows are new or changed risk.
// A candidate that becomes "warning" raises a lookalike_watch signal for an analyst to review.
// Rule 3.5.3: a registered look-alike is only "needs review", never called fake.
export function applyLiveResults(
  store: DemoStore,
  officialDomain: string,
  results: LookalikeCheckResult[],
  meta: Map<string, { fuzzer: string; similarity: number }>,
  now: Date,
): number {
  const iso = now.toISOString();
  const entityId =
    store.entities.find((row) => row.slug === LOOKALIKE_ENTITY_SLUG)?.id ?? "";
  let changed = 0;
  for (const result of results) {
    const info = meta.get(result.candidate);
    const id = liveId(result.candidate);
    let row = store.lookalikes.find((item) => item.id === id);
    const previous: LookalikeRisk | null = row ? row.risk : null;
    if (!row) {
      row = {
        id,
        entity_id: entityId,
        official_domain: officialDomain,
        candidate: result.candidate,
        fuzzer: info?.fuzzer ?? "other",
        similarity: info?.similarity ?? 0,
        registered: false,
        registered_at: null,
        registrar: null,
        has_dns: false,
        has_mx: false,
        has_website: false,
        has_cert: false,
        cert_first_seen_at: null,
        page_title: null,
        risk: result.risk,
        defensive_flag: false,
        status_history: [],
        first_detected_at: iso,
        last_checked_at: iso,
        // Cleared by the demo reset like every other row in the store.
        is_demo: true,
      } satisfies LookalikeRow;
      store.lookalikes.push(row);
    }
    row.registered = result.registered;
    row.registered_at = result.registered_at;
    row.registrar = result.registrar;
    row.has_dns = result.has_dns;
    row.has_mx = result.has_mx;
    row.has_website = result.has_website;
    row.has_cert = result.has_cert;
    row.cert_first_seen_at = result.cert_first_seen_at;
    row.page_title = result.page_title;
    row.risk = result.risk;
    row.defensive_flag =
      !result.registered && row.similarity >= DEFENSIVE_SIMILARITY;
    row.last_checked_at = iso;
    if (previous !== result.risk) {
      row.status_history.push({ at: iso, from: previous, to: result.risk });
      changed += 1;
      if (result.risk === "warning") raiseReviewSignal(store, row, iso);
    }
  }
  return changed;
}

function raiseReviewSignal(store: DemoStore, row: LookalikeRow, iso: string) {
  const id = indicatorId("domain", row.candidate);
  if (!store.indicators.some((item) => item.id === id)) {
    store.indicators.push({
      id,
      type: "domain",
      value: row.candidate,
      display_value: row.candidate,
      // Registered and similar is not proof of impersonation: a person reviews it first.
      status: "unknown",
      // Name similarity is not risk, so a live look-alike gets no risk score until a person reviews it.
      risk_score: null,
      first_seen_at: iso,
      first_live_at: null,
      last_seen_at: iso,
      confirmed_at: null,
      confirmed_by: null,
      neutralized_at: null,
      is_demo: true,
      created_at: iso,
      updated_at: iso,
    });
  }
  const setup = [row.has_dns ? "DNS" : null, row.has_mx ? "mail (MX)" : null]
    .filter(Boolean)
    .join(" and ");
  store.signals.push({
    id: nextId("sig"),
    source: "lookalike_watch",
    channel_type: "domain",
    content_hash: null,
    content_redacted: `Look-alike Watch (live check): ${row.candidate} is a registered look-alike of ${row.official_domain} with ${setup || "DNS"} set up. Registered look-alike, needs review.`,
    language: "en",
    sender_input: null,
    verdict_at_submit: null,
    risk_score: null,
    anonymous: true,
    consent: true,
    contact_provided: false,
    tracking_code: null,
    case_id: null,
    indicator_ids: [id],
    is_demo: true,
    created_at: iso,
  });
}

// Demo trigger: a critical look-alike is "detected today". It also raises a signal.
export function addNewTodayLookalike(now: Date = new Date()): {
  lookalike: LookalikeDomain;
  created: boolean;
} {
  const store = getStore();
  const existing = store.lookalikes.find(
    (row) => row.candidate === NEW_TODAY_LOOKALIKE.candidate,
  );
  if (existing) return { lookalike: toLookalike(existing), created: false };

  const entity = store.entities.find(
    (row) => row.slug === LOOKALIKE_ENTITY_SLUG,
  );
  const row = buildLookalikeRow(NEW_TODAY_LOOKALIKE, entity?.id ?? "", now, 0);
  row.last_checked_at = now.toISOString();
  mutate((draft) => {
    draft.lookalikes.push(row);
    const iso = now.toISOString();
    const id = indicatorId("domain", row.candidate);
    if (!draft.indicators.some((item) => item.id === id)) {
      draft.indicators.push({
        id,
        type: "domain",
        value: row.candidate,
        display_value: row.candidate,
        status: "suspicious",
        risk_score: 0.9,
        first_seen_at: iso,
        first_live_at: iso,
        last_seen_at: iso,
        confirmed_at: null,
        confirmed_by: null,
        neutralized_at: null,
        is_demo: true,
        created_at: iso,
        updated_at: iso,
      });
    }
    draft.signals.push({
      id: nextId("sig"),
      source: "lookalike_watch",
      channel_type: "domain",
      content_hash: null,
      content_redacted: `Look-alike Watch: ${row.candidate} is new today and already shows a live website. Risk: critical.`,
      language: "en",
      sender_input: null,
      verdict_at_submit: null,
      risk_score: 0.9,
      anonymous: true,
      consent: true,
      contact_provided: false,
      tracking_code: null,
      case_id: null,
      indicator_ids: [id],
      is_demo: true,
      created_at: iso,
    });
  });
  return { lookalike: toLookalike(row), created: true };
}
