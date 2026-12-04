import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  POST as viewAsRoute,
  GET as viewAsGet,
} from "@/app/api/demo/view-as/route";
import { GET as partnerDetailRoute } from "@/app/api/partner/requests/[id]/route";
import { POST as partnerRespondRoute } from "@/app/api/partner/requests/[id]/respond/route";
import { GET as partnerListRoute } from "@/app/api/partner/requests/route";
import type { TakedownRequest } from "@/lib/contracts";
import { acceptFindings } from "@/lib/demo/cases";
import { HERO_CASE_ID } from "@/lib/demo/fixtures/scenario";
import { startInvestigation } from "@/lib/demo/investigation";
import { getStore, resetDemo } from "@/lib/demo/store";
import { draftTakedowns, sendAllTakedowns } from "@/lib/demo/takedowns";
import { analyst, apiRequest, DEMO_NOW, params, readEnvelope } from "./helpers";

const PARTNER_PERSONAS = [
  "partner-hosting",
  "partner-registrar",
  "partner-telecom",
  "partner-bank",
];
const REQUEST_OF: Record<string, string> = {
  "partner-hosting": "td-0107-hosting",
  "partner-registrar": "td-0107-registrar",
  "partner-telecom": "td-0107-telecom",
  "partner-bank": "td-0107-bank",
};

type Handler = (
  request: Request,
  context: unknown,
) => Promise<Response> | Response;

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return name === "route.ts" ? [path] : [];
  });
}

// Fills dynamic segments so every route can be called.
function contextFor(file: string) {
  const names = [...file.matchAll(/\[(\w+)\]/g)].map((match) => match[1]);
  return params(Object.fromEntries(names.map((name) => [name, "case-0107"])));
}

async function sendHeroTakedowns() {
  const run = startInvestigation(
    { target: "fujairah-refund.com", case_id: HERO_CASE_ID, replay_speed: 0 },
    analyst,
    DEMO_NOW,
  );
  await run.finished;
  acceptFindings(HERO_CASE_ID, undefined, analyst, DEMO_NOW);
  draftTakedowns(HERO_CASE_ID, analyst, DEMO_NOW);
  sendAllTakedowns(HERO_CASE_ID, analyst, DEMO_NOW);
}

beforeEach(() => {
  resetDemo(DEMO_NOW);
});

describe("partners and /api/command", () => {
  const commandDir = join(__dirname, "..", "app", "api", "command");
  const files = routeFiles(commandDir);

  it("finds the Command routes", () => {
    expect(files.length).toBeGreaterThanOrEqual(20);
  });

  it.each(files.map((file) => [relative(commandDir, file), file]))(
    "%s answers every partner with FORBIDDEN_ROLE",
    async (_name, file) => {
      await sendHeroTakedowns();
      const before = JSON.stringify(getStore());
      const routeModule = (await import(/* @vite-ignore */ file)) as Record<
        string,
        Handler
      >;
      const methods = Object.keys(routeModule).filter((name) =>
        ["GET", "POST", "PATCH", "PUT", "DELETE"].includes(name),
      );
      expect(methods.length).toBeGreaterThan(0);
      for (const method of methods) {
        for (const persona of PARTNER_PERSONAS) {
          const response = await routeModule[method](
            apiRequest("/api/command/test", {
              method,
              persona,
              body:
                method === "GET"
                  ? undefined
                  : { target: "fujairah-refund.com" },
            }),
            contextFor(file),
          );
          const body = await readEnvelope(response);
          expect(body.status).toBe(403);
          expect(body.error?.code).toBe("FORBIDDEN_ROLE");
          expect(body.data).toBeUndefined();
        }
      }
      // A refused call changes nothing.
      expect(JSON.stringify(getStore())).toBe(before);
    },
  );
});

describe("partner view scoping", () => {
  it("shows each partner only its own requests", async () => {
    await sendHeroTakedowns();
    for (const persona of PARTNER_PERSONAS) {
      const list = await readEnvelope<{ requests: TakedownRequest[] }>(
        await partnerListRoute(
          apiRequest("/api/partner/requests", { persona }),
          {},
        ),
      );
      expect(list.status).toBe(200);
      const requests = list.data?.requests ?? [];
      const partnerId = persona.replace("partner-", "prt-");
      expect(requests.length).toBeGreaterThan(0);
      expect(
        requests.every((request) => request.partner.id === partnerId),
      ).toBe(true);
      expect(requests.map((request) => request.id)).toContain(
        REQUEST_OF[persona],
      );
    }
  });

  it("answers NOT_FOUND for another partner's request, on read and on respond", async () => {
    await sendHeroTakedowns();
    for (const persona of PARTNER_PERSONAS) {
      for (const [owner, id] of Object.entries(REQUEST_OF)) {
        const read = await readEnvelope<{ request: TakedownRequest }>(
          await partnerDetailRoute(
            apiRequest(`/api/partner/requests/${id}`, { persona }),
            params({ id }),
          ),
        );
        if (owner === persona) {
          expect(read.status).toBe(200);
          expect(read.data?.request.id).toBe(id);
          continue;
        }
        expect(read.status).toBe(404);
        expect(read.error?.code).toBe("NOT_FOUND");
        expect(read.data).toBeUndefined();
        const respond = await readEnvelope(
          await partnerRespondRoute(
            apiRequest(`/api/partner/requests/${id}/respond`, {
              persona,
              body: { action: "action_taken" },
            }),
            params({ id }),
          ),
        );
        expect(respond.status).toBe(404);
      }
    }
    // Nobody could act on someone else's request.
    const statuses = getStore()
      .takedowns.filter((row) => row.case_id === HERO_CASE_ID)
      .map((row) => row.status);
    expect(statuses).toEqual(["sent", "sent", "sent", "sent"]);
  });

  it("hides draft requests from the partner until they are sent", async () => {
    const run = startInvestigation(
      { target: "fujairah-refund.com", case_id: HERO_CASE_ID, replay_speed: 0 },
      analyst,
      DEMO_NOW,
    );
    await run.finished;
    acceptFindings(HERO_CASE_ID, undefined, analyst, DEMO_NOW);
    draftTakedowns(HERO_CASE_ID, analyst, DEMO_NOW);
    const read = await partnerDetailRoute(
      apiRequest("/api/partner/requests/td-0107-hosting", {
        persona: "partner-hosting",
      }),
      params({ id: "td-0107-hosting" }),
    );
    expect(read.status).toBe(404);
    const list = await readEnvelope<{ requests: TakedownRequest[] }>(
      await partnerListRoute(
        apiRequest("/api/partner/requests?status=open", {
          persona: "partner-hosting",
        }),
        {},
      ),
    );
    expect(list.data?.requests).toEqual([]);
  });

  it("keeps government personas out of the partner routes", async () => {
    for (const persona of [
      "analyst-aisha",
      "legal-reviewer",
      "comms-officer",
      undefined,
    ]) {
      const response = await partnerListRoute(
        apiRequest("/api/partner/requests", { persona }),
        {},
      );
      const body = await readEnvelope(response);
      expect(body.status).toBe(403);
      expect(body.error?.code).toBe("FORBIDDEN_ROLE");
    }
  });
});

describe("view-as", () => {
  it("defaults to the analyst and lists the seven personas", async () => {
    const body = await readEnvelope<{
      current: { id: string };
      personas: Array<{ id: string }>;
    }>(await viewAsGet(apiRequest("/api/demo/view-as"), {}));
    expect(body.data?.current.id).toBe("analyst-aisha");
    expect(body.data?.personas).toHaveLength(7);
    const unknown = await readEnvelope<{ current: { id: string } }>(
      await viewAsGet(
        apiRequest("/api/demo/view-as", { persona: "someone-else" }),
        {},
      ),
    );
    expect(unknown.data?.current.id).toBe("analyst-aisha");
  });

  it("sets the burhan_view_as cookie and rejects unknown personas", async () => {
    const response = await viewAsRoute(
      apiRequest("/api/demo/view-as", {
        body: { demo_user_id: "partner-hosting" },
      }),
      {},
    );
    expect(response.headers.get("set-cookie")).toContain(
      "burhan_view_as=partner-hosting",
    );
    const body = await readEnvelope<{ current: { partner_name: string } }>(
      response,
    );
    expect(body.data?.current.partner_name).toBe(
      "Hosting Provider (simulated)",
    );
    const bad = await viewAsRoute(
      apiRequest("/api/demo/view-as", { body: { demo_user_id: "root" } }),
      {},
    );
    expect(bad.status).toBe(400);
  });
});
