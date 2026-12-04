import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  COPY_ATTACK_SMS,
  HERO_REF,
  HERO_SMS,
  SEALED_SMS,
  apiData,
  desktopContext,
  fastReplay,
  phoneContext,
  resetDemo,
  viewAs,
} from "./helpers";

// The 3-minute demo path, driven through the real screens.
// Verify steps run at iPhone 13 size, Command steps at 1440x900. The steps share one demo
// store, so they run in order and a failure stops the rest.
test.describe.configure({ mode: "serial" });

let phone: BrowserContext;
let laptop: BrowserContext;
let verify: Page;
let command: Page;

interface CaseDetail {
  status: string;
  report_count?: number;
  neutralized_at: string | null;
}

test.beforeAll(async ({ browser, request }) => {
  await resetDemo(request);
  phone = await phoneContext(browser);
  laptop = await desktopContext(browser);
  verify = await phone.newPage();
  command = await laptop.newPage();
  await fastReplay(command);
});

test.afterAll(async () => {
  await phone?.close();
  await laptop?.close();
});

test("1. the hero fake SMS is Confirmed fake with its warning signs and the real channel", async () => {
  await verify.goto("/verify");
  await verify.getByRole("textbox", { name: "Check a message or link" }).fill(HERO_SMS);
  await verify.getByRole("button", { name: "Check", exact: true }).click();

  await expect(verify).toHaveURL(/\/verify\/result\//, { timeout: 20_000 });
  await expect(verify.getByRole("heading", { name: /confirmed fake/i }).first()).toBeVisible();
  await expect(verify.getByText(/5 warning signs found/i)).toBeVisible();
  // The five highlights of DEMO_FACTS, in order, each a tappable span in the message.
  const marked = verify.getByRole("region", { name: /with the warning signs marked/i }).getByRole("button");
  await expect(marked).toHaveText([
    "Fujairah Finance Dept",
    "fee refund of AED 350",
    "within 24 hours",
    "it will be cancelled",
    "fujairah-refund.com",
  ]);
  await expect(verify.getByText(`Case ${HERO_REF}.`)).toBeVisible();
  const real = verify.getByRole("region", { name: "Go to the real one" });
  await expect(real).toBeVisible();
  await expect(real.getByRole("link", { name: "Open fujairah.ae" })).toHaveAttribute("href", "https://fujairah.ae");
});

test("2. reporting it makes report 41 on the case in Command", async () => {
  await verify.getByRole("link", { name: /report this message/i }).first().click();
  await expect(verify).toHaveURL(/\/verify\/report/);
  await verify.getByRole("checkbox", { name: /i agree to share this message/i }).check();
  await verify.getByRole("button", { name: /send report/i }).click();
  await expect(verify.getByText(/report sent\. thank you/i)).toBeVisible();
  await expect(verify.getByText(/you are report 41 in this campaign/i)).toBeVisible();

  await command.goto(`/command/cases/${HERO_REF}`);
  await expect(command.getByText(HERO_REF).first()).toBeVisible();
  await expect(command.getByText(/\b41\b/).first()).toBeVisible();
  const detail = await apiData<CaseDetail>(command.request, `/api/command/cases/${HERO_REF}`);
  expect(JSON.stringify(detail)).toContain('"report_count":41');
});

test("3. the investigation replay runs and accepted findings add the sibling domains to the graph", async () => {
  const before = await apiData<{ nodes: Array<{ id: string }> }>(command.request, `/api/command/cases/${HERO_REF}/graph`);
  expect(before.nodes.map((node) => node.id)).not.toContain("domain:fujairah-fees.net");

  await command.goto(`/command/cases/${HERO_REF}/investigation`);
  await command.getByRole("button", { name: /^run investigation$/i }).first().click();
  await expect(command.getByText(/likely impersonation/i).first()).toBeVisible({ timeout: 30_000 });
  await expect(command.getByText(/replayed/i).first()).toBeVisible();
  await command.getByRole("button", { name: /add findings to the case/i }).click();
  await expect(command.getByText(/indicators? added to the case/i).first()).toBeVisible();

  const after = await apiData<{ nodes: Array<{ id: string }> }>(command.request, `/api/command/cases/${HERO_REF}/graph`);
  const ids = after.nodes.map((node) => node.id);
  expect(ids).toContain("domain:fujairah-fees.net");
  expect(ids).toContain("domain:fujairahpay.com");
  expect(after.nodes.length).toBeGreaterThan(before.nodes.length);

  await command.goto(`/command/cases/${HERO_REF}/map`);
  // The map's node picker lists every node the graph now has.
  await expect(command.getByRole("option", { name: "fujairah-fees.net" }).first()).toBeAttached();
  await expect(command.getByRole("option", { name: "fujairahpay.com" }).first()).toBeAttached();
});

test("4. the Evidence Pack is generated with a SHA-256 hash and a custody event", async () => {
  await command.goto(`/command/cases/${HERO_REF}/evidence`);
  await command.getByRole("button", { name: /generate evidence pack/i }).click();
  await expect(command.getByText(/EP-0107-v1/).first()).toBeVisible();
  await expect(command.getByText(/SHA-256/).first()).toBeVisible();
  await expect(command.getByText(/\b[0-9a-f]{64}\b/).first()).toBeVisible();
  await expect(command.getByRole("cell", { name: /^created$/i }).first()).toBeVisible();
});

test("5. takedowns go out, the hosting provider acts, and the exposure clock stops", async () => {
  await command.goto(`/command/cases/${HERO_REF}/takedowns`);
  const prepare = command.getByRole("button", { name: /prepare takedowns/i }).first();
  const sendAll = command.getByRole("button", { name: /approve and send all/i });
  // The Evidence Pack step may already have drafted the requests; otherwise draft them here.
  await expect(prepare.or(sendAll).first()).toBeVisible();
  if (await prepare.isVisible()) await prepare.click();
  await expect(command.getByText(/4 requests are drafted/i).first()).toBeVisible();
  await sendAll.click();
  await command.getByRole("dialog").getByRole("button", { name: /^approve and send$/i }).click();
  await expect(command.getByText(/takedowns sent to 4 partners/i).first()).toBeVisible();

  await viewAs(command, /hosting provider/i);
  await command.goto("/command/partner");
  await command.getByRole("link", { name: /fujairah-refund\.com|open/i }).first().click();
  await expect(command).toHaveURL(/\/command\/partner\/requests\//);
  await command.getByRole("button", { name: /^received$/i }).click();
  await expect(command.getByText(/marked as received/i).first()).toBeVisible();
  await command.getByRole("button", { name: /^action taken$/i }).click();
  await expect(command.getByText(/action recorded/i).first()).toBeVisible();

  await viewAs(command, /aisha/i);
  await command.goto(`/command/cases/${HERO_REF}`);
  await expect(command.getByText(/exposed for, now stopped/i).first()).toBeVisible();
  const detail = await apiData<CaseDetail>(command.request, `/api/command/cases/${HERO_REF}`);
  expect(["monitoring", "closed"]).toContain(detail.status);
  expect(detail.neutralized_at).not.toBeNull();
});

test("6. the published warning appears as a banner on the Verify home screen", async () => {
  await command.goto("/command/alerts");
  await command.getByRole("button", { name: /approve and publish/i }).first().click();
  const confirm = command.getByRole("dialog");
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.getByRole("button", { name: /^publish$/i }).click();
  }
  await expect(command.getByText(/warning published to burhan verify/i).first()).toBeVisible();

  await verify.goto("/verify");
  const banner = verify.getByRole("complementary", { name: /public warning/i });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/fake fee refund messages/i);
});

test("7. the genuine sealed SMS is Verified official and the copy attack does not match", async () => {
  await verify.goto("/verify/seal");
  await verify.getByRole("textbox", { name: /burhan code/i }).fill("7K4Q-2M9X");
  await verify.getByRole("textbox", { name: /paste the full message/i }).fill(SEALED_SMS);
  await verify.getByRole("button", { name: /^verify$/i }).click();
  await expect(verify.getByText(/verified official/i).first()).toBeVisible();
  await expect(verify.getByText(/verified by fujairah finance department/i).first()).toBeVisible();

  await verify.goto("/verify/seal");
  await verify.getByRole("textbox", { name: /burhan code/i }).fill("7K4Q-2M9X");
  await verify.getByRole("textbox", { name: /paste the full message/i }).fill(COPY_ATTACK_SMS);
  await verify.getByRole("button", { name: /^verify$/i }).click();
  await expect(verify.getByText(/seal does not match\. this is likely a scam\./i).first()).toBeVisible();
  await expect(verify.getByText(/suspicious/i).first()).toBeVisible();
});
