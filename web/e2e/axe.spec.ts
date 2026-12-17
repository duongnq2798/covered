import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { gatePages } from "./pages";
import { campaignOf, ready } from "./world";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Waits for every animation that ends (a word's crossfade, a block's arrival) to finish: axe reads a colour at rest, not mid-transition. Loops are left running. */
async function atRest(page: Page): Promise<void> {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? 0)).map((a) => a.finished.catch(() => undefined))));
}

async function open(page: Page, path: string, heading?: string): Promise<void> {
  await page.goto(path);
  if (heading) await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  else await ready(page, path);
  await atRest(page);
}

async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return found.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(" ")}`);
}

test("every route and main state is axe-clean (WCAG 2.2 AA), with motion and with reduced motion", async ({ page, request }) => {
  test.setTimeout(150_000); // 8 pages twice, each with a full axe scan
  const found: string[] = [];
  const pages = await gatePages(request);
  // Reduced motion first: axe reads the final frame, not a colour halfway through a transition. Then the page as most people see it.
  for (const reduced of [true, false]) {
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    for (const { name, path, heading } of pages) {
      await open(page, path, heading);
      if (!reduced) await page.waitForTimeout(500); // entrance animations settled: colour is read at rest
      found.push(...(await violations(page)).map((v) => `${name}${reduced ? " (reduced)" : ""}: ${v}`));
    }
  }
  expect(found).toEqual([]);
});

test("the hold control's states stay axe-clean (idle, short press)", async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const id = await campaignOf(request, "holdStays");
  await open(page, `/board/${id}`);
  expect(await violations(page)).toEqual([]);
  // The held states are scanned in the next two tests, with the hold's timers stretched: a scan outlasts the 600 ms hold.
  const hold = page.getByRole("button", { name: /^Hold to confirm / });
  await hold.hover();
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(page.getByText("Hold a little longer to confirm.")).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

/**
 * Stretches the hold's own timers (the 200 and 400 ms steps and the 600 ms hold) to ten minutes, so a press can be held, and
 * scanned by a slow axe run, without ever completing. (page.clock freezes axe's own timers as well, so it cannot be used.)
 */
async function stretchHoldTimers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => real(fn, [200, 400, 600].includes(Number(ms)) ? 600_000 : ms, ...args)) as typeof window.setTimeout;
  });
}

for (const reduced of [true, false]) {
  test(`the hold control stays axe-clean while it is held, by pointer and by Space, and books nothing (${reduced ? "reduced motion" : "motion"})`, async ({ page, request }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await stretchHoldTimers(page);
    const approvals: string[] = [];
    page.on("request", (r) => { if (r.url().endsWith("/approve")) approvals.push(r.url()); });
    const id = await campaignOf(request, "holdStays");
    await open(page, `/board/${id}`);
    const holding = page.locator("section[data-phase='holding']");
    const hold = page.getByRole("button", { name: /^Hold to confirm / });

    await hold.hover();
    await page.mouse.down();
    await expect(holding).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.mouse.up();
    await expect(holding).toHaveCount(0);

    await hold.focus();
    await page.keyboard.down("Space");
    await expect(holding).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.keyboard.up("Space");
    await expect(holding).toHaveCount(0);

    expect(approvals).toEqual([]);
    expect(((await (await request.get(`/api/campaigns/${id}`)).json()) as { status: string }).status).toBe("PENDING_APPROVAL");
  });
}

test("a judge's own run is axe-clean while it rings and while the call is open", async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/try");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("Covered is calling", { exact: true })).toBeVisible({ timeout: 15_000 });
  expect(await violations(page)).toEqual([]);
  await page.getByRole("button", { name: "Answer" }).click();
  await expect(page.locator("[data-speaker='agent']").first()).toBeVisible();
  await expect(page.locator("[data-state='leaving']")).toHaveCount(0); // the Board's word crossfade (ringing to talking) is over: colour is read at rest
  await atRest(page);
  expect(await violations(page)).toEqual([]);
});

/**
 * A phone run's page (Try it phone spec §7: "axe on a phone run's page"). The e2e server has phone mode off (it needs real
 * Twilio), so the browser is given a phone run: the run's status says mode "phone", the stream is a stand-in EventSource
 * that sends one snapshot (the "offered" fixture: Minh on the call) and stays open, and the transcript is two lines.
 * No telephony and no real call are involved.
 */
test("a phone run's page, with the phone-call panel showing, is axe-clean", async ({ page }) => {
  const RUN = "P".repeat(22);
  const board = JSON.parse(readFileSync(new URL("../test/fixtures/tryit-offered.json", import.meta.url), "utf8")) as unknown;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(({ board, run }) => {
    const Real = window.EventSource;
    class StandIn extends EventTarget {
      readonly url: string; readyState = 0; onopen: ((e: Event) => void) | null = null; onerror: ((e: Event) => void) | null = null;
      constructor(url: string) {
        super();
        this.url = url;
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.(new Event("open"));
          const data = JSON.stringify({ board, serverNow: "2026-12-10T10:02:30.000Z", canApprove: false, source: "sim" });
          this.dispatchEvent(new MessageEvent("snapshot", { data }));
        }, 0);
      }
      close() { this.readyState = 2; }
    }
    window.EventSource = function (url: string | URL, init?: EventSourceInit) {
      return String(url).includes(`/api/try/runs/${run}/`) ? new StandIn(String(url)) : new Real(url, init);
    } as unknown as typeof EventSource;
  }, { board, run: RUN });
  await page.route(`**/api/try/runs/${RUN}/status`, (route) => route.fulfill({ json: { mode: "phone", endedAt: null, endReason: null, messagesLeft: 0, maxMinutes: 5 } }));
  await page.route(`**/api/try/runs/${RUN}/receipt`, (route) => route.fulfill({ json: { transcript: [
    { speaker: "agent", text: "Hi, this is Covered, the AI scheduling line.", at: "2026-12-10T10:02:01.000Z" },
    { speaker: "person", text: "Hi, yes, this is Minh.", at: "2026-12-10T10:02:05.000Z" },
  ] } }));
  await page.goto(`/try/${RUN}`);
  await expect(page.getByText("Phone mode: Covered called your phone")).toBeVisible();
  await expect(page.getByRole("heading", { name: "On the call" })).toBeVisible();
  await expect(page.getByText("Minh's call is real. Rosa and Grace are simulated.")).toBeVisible();
  await expect(page.getByText("Hi, yes, this is Minh.")).toBeVisible();
  await atRest(page);
  expect(await violations(page)).toEqual([]);
});

/**
 * A phone run's receipt: it names the one real call above What happened, and the run's time zone in words. The browser
 * is given the receipt and the run's summary (the e2e server has phone mode off); no telephony is involved.
 */
test("a phone run's receipt, with its real-call line and time zone line, is axe-clean", async ({ page }) => {
  const RUN = "Q".repeat(22);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(`**/api/try/runs/${RUN}/receipt`, (route) => route.fulfill({ json: {
    runId: RUN, mode: "phone", campaignId: "cmp_x", status: "FILLED", startedAt: "2026-12-10T10:00:00.000Z", endedAt: "2026-12-10T10:01:00.000Z", endReason: "finished",
    steps: [
      { eventId: 1, at: "2026-12-10T10:00:00.000Z", text: "Calling Minh, Grace and Rosa at once." },
      { eventId: 2, at: "2026-12-10T10:00:40.000Z", text: "Minh said yes." },
    ],
    booking: { result: "won", firstName: "Minh" },
    latency: { turns: 2, p50Ms: 700, p95Ms: 3600, singleMs: null },
    transcript: [
      { speaker: "agent", text: "Hi, this is Covered, the AI scheduling line.", at: "2026-12-10T10:00:30.000Z" },
      { speaker: "person", text: "Yep.", at: "2026-12-10T10:00:38.000Z" },
    ],
    tz: "America/New_York",
  } }));
  await page.route(`**/api/try/runs/${RUN}`, (route) => route.fulfill({ json: { campaignId: "cmp_x", clientName: "Mrs. Alvarez" } }));
  await page.goto(`/r/${RUN}`);
  await expect(page.getByText("Phone mode: Covered called the judge's phone")).toBeVisible();
  await expect(page.getByText("Minh's call is real. Rosa and Grace are simulated.")).toBeVisible();
  await expect(page.getByText("Times are New York time.")).toBeVisible();
  await atRest(page);
  expect(await violations(page)).toEqual([]);
});
