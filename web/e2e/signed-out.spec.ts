import { expect, test, type APIRequestContext, type Page, type Response } from "@playwright/test";
import type { CampaignSummary } from "@shared/api";
import { E2E_CLOSED_PORT_OFFSET, E2E_INVITES } from "../../scripts/e2e-invites";
import { campaignOf } from "./world";

// The e2e server's second listener serves the same campaigns the way an agency's sandbox is served: nobody reads them
// without that sandbox's session (scripts/e2e-server.ts). The session cookie is __Host- and Secure, which a browser keeps
// only on a secure origin; http://localhost is one, so these tests open localhost, mapped to the e2e server.
const port = Number(process.env.E2E_PORT ?? 4173);
const OPEN = `http://localhost:${port}`;
const CLOSED = `http://localhost:${port + E2E_CLOSED_PORT_OFFSET}`;
test.use({ launchOptions: { args: ["--host-resolver-rules=MAP localhost 127.0.0.1"] } });

/**
 * The filled run's names (its client, the caller, everyone called) and its outcome, read from the open listener: none
 * may reach a denied page, its title, or any answer the closed listener sends.
 */
async function runWords(request: APIRequestContext, id: string): Promise<RegExp> {
  const summary = (await (await request.get(`/api/campaigns/${id}`)).json()) as CampaignSummary;
  const { events } = (await (await request.get(`/api/campaigns/${id}/events`)).json()) as { events: { firstName?: unknown }[] };
  const names = new Set([summary.clientName, summary.calloutFirstName, ...events.map((e) => e.firstName)]
    .filter((n): n is string => typeof n === "string" && n.length > 0));
  expect(names.size).toBeGreaterThan(2);
  const escaped = [...names].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b(?:${escaped.join("|")})\\b|Booked|[Ss]aid [Yy]es`); // names stay case-sensitive: "May" or "Will" must not match plain words
}

/** Every API answer the closed listener gives this page; `read()` waits until each body seen so far has been read in full. */
function apiAnswers(page: Page): { read: () => Promise<string[]> } {
  const reads: Promise<string>[] = [];
  page.on("response", (r: Response) => {
    if (r.url().startsWith(`${CLOSED}/api/`)) reads.push(r.text().then((t) => `${r.status()} ${r.url()} ${t}`, () => `${r.status()} ${r.url()} (body not readable)`));
  });
  return { read: () => Promise.all(reads) };
}

for (const [what, path] of [["Board", (id: string) => `/board/${id}`], ["replay", (id: string) => `/campaigns/${id}/replay`]] as const) {
  test(`signed out, a closed ${what} asks for sign-in and shows nothing of the run`, async ({ page, request }) => {
    const id = await campaignOf(request, "filled");
    const words = await runWords(request, id);
    const answers = apiAnswers(page);
    await page.goto(`${CLOSED}${path(id)}`);
    await expect(page.getByRole("heading", { level: 1, name: `Sign in to see this ${what}` })).toBeVisible();
    const signIn = page.getByRole("main").getByRole("link", { name: "Sign in with your passkey" });
    await expect(signIn).toHaveAttribute("href", `/sign-in?next=${encodeURIComponent(path(id))}`);
    // Nothing about the run: not in the words, not in the title, not in what the server sent.
    expect(await page.locator("body").innerText()).not.toMatch(words);
    expect(await page.title()).not.toMatch(words);
    await expect(page.locator("[data-ghost]")).toHaveText("");
    await expect.poll(async () => (await answers.read()).some((a) => a.startsWith("401 "))).toBe(true);
    expect((await answers.read()).filter((a) => words.test(a))).toEqual([]);
  });
}

test.describe("signed in for another agency", () => {
  test("a closed Board and replay say plainly they are another agency's, with no sign-in prompt", async ({ page, request }) => {
    // A real session, made the real way: a passkey from an invite of another agency (WebAuthn needs localhost, ruling B12).
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await page.goto(`${OPEN}/invite/${E2E_INVITES.otherAgency}`);
    await page.getByRole("button", { name: "Create your passkey" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "You're signed in, Priya" })).toBeVisible();

    const id = await campaignOf(request, "filled");
    const words = await runWords(request, id);
    const answers = apiAnswers(page);
    for (const [what, path] of [["Board", `/board/${id}`], ["replay", `/campaigns/${id}/replay`]] as const) {
      await page.goto(`${CLOSED}${path}`);
      await expect(page.getByRole("heading", { level: 1, name: `This ${what} belongs to another agency` })).toBeVisible();
      const main = page.getByRole("main");
      await expect(main.getByText("You are signed in, but this account can't see another agency's calls.", { exact: false })).toBeVisible();
      // Signing in again would not help, so nothing offers it.
      await expect(main.getByRole("link", { name: /sign in/i })).toHaveCount(0);
      expect(await page.locator("body").innerText()).not.toMatch(words);
      expect(await page.title()).not.toMatch(words);
    }
    await expect.poll(async () => (await answers.read()).some((a) => a.startsWith("403 "))).toBe(true);
    expect((await answers.read()).filter((a) => words.test(a))).toEqual([]);
  });
});
