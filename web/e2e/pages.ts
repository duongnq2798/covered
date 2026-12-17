import { expect, type APIRequestContext } from "@playwright/test";
import { E2E_INVITES } from "../../scripts/e2e-invites";
import { REPLAY, campaignOf } from "./world";

let settledRun: Promise<string> | undefined;
/**
 * One finished Try it run for the whole server (made once, so the gates add no live run each time they ask): the judge answers
 * Minh's call, says yes, and the run is waited on over the API until it has ended, so every scan reads a page that no longer
 * changes (Rosa, Grace and Minh have all finished). Its link is what a shared watcher opens (no write key).
 */
function finishedRun(request: APIRequestContext): Promise<string> {
  settledRun ??= (async () => {
    const created = (await (await request.post("/api/try/runs")).json()) as { runId: string; writeKey: string };
    const headers = { "x-try-key": created.writeKey };
    const base = `/api/try/runs/${created.runId}`;
    await expect.poll(async () => (await request.post(`${base}/answer`, { headers })).status(), { timeout: 20_000, message: "Minh's call rings" }).toBe(204);
    expect((await request.post(`${base}/say`, { headers, data: { text: "Yes, I can take it" } })).status()).toBe(204);
    await expect.poll(async () => ((await (await request.get(`${base}/status`)).json()) as { endedAt: string | null }).endedAt, { timeout: 30_000, message: "the run ends" }).not.toBeNull();
    await request.post(`${base}/hang-up`, { headers }); // nothing is left up (a no-op once the call has ended)
    return created.runId;
  })();
  return settledRun;
}

/** Every route and main state the gates read (axe, screenshots). Campaigns that the hold tests book are left out. */
export async function gatePages(request: APIRequestContext): Promise<{ name: string; path: string; heading?: string }[]> {
  const runId = await finishedRun(request);
  return [
    { name: "landing", path: "/" },
    { name: "try", path: "/try" },
    { name: "try-run-finished", path: `/try/${runId}` },
    { name: "try-receipt", path: `/r/${runId}` },
    { name: "status", path: "/status" },
    { name: "docs", path: "/docs" },
    { name: "privacy", path: "/privacy" },
    { name: "terms", path: "/terms" },
    { name: "replay", path: REPLAY },
    { name: "sign-in", path: "/sign-in" },
    { name: "invite-open", path: `/invite/${E2E_INVITES.open}` },
    { name: "invite-expired", path: `/invite/${E2E_INVITES.expired}`, heading: "This invite link has expired" },
    { name: "board-filled", path: `/board/${await campaignOf(request, "filled")}` },
    { name: "board-held", path: `/board/${await campaignOf(request, "holdStays")}` },
    { name: "board-escalated", path: `/board/${await campaignOf(request, "escalated")}` },
    { name: "board-missing", path: "/board/cmp_nobody", heading: "We can't find this call-out" },
    { name: "not-found", path: "/no-such-page", heading: "Nothing here" },
  ];
}
