import { expect, test, type Page } from "@playwright/test";
import { REPLAY, campaignOf, ready, watchSnap } from "./world";

declare global {
  interface Window {
    __anim: { snap: number; any: number; names: string[]; slow: string[]; settled: string[] };
  }
}

/**
 * Records, on every frame (so inside the Snap window too), every CSS animation and transition that runs (the longest
 * `settle` of the moment of covering, the longest of any kind, delay included, and which elements settled) and every
 * element whose declared transition is slower than 120 ms. CSS Modules hash keyframe names (`_settle_1x2y3`), so names
 * are matched by what they contain.
 */
async function watchAnimations(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__anim = { snap: 0, any: 0, names: [], slow: [], settled: [] };
    const slowSeen = new Set<string>();
    const watch = () => {
      for (const a of document.getAnimations()) {
        const t = a.effect?.getComputedTiming();
        if (!t || !Number.isFinite(Number(t.endTime))) continue;
        window.__anim.any = Math.max(window.__anim.any, Number(t.endTime));
        if (!(a instanceof CSSAnimation)) continue;
        if (a.animationName.includes("settle")) {
          window.__anim.snap = Math.max(window.__anim.snap, Number(t.duration));
          const el = (a.effect as KeyframeEffect | null)?.target;
          const who = el instanceof HTMLElement ? (el.tagName === "LI" ? `li[${el.dataset.state}]` : `${el.tagName.toLowerCase()}[${el.dataset.state}]`) : "?";
          if (!window.__anim.settled.includes(who)) window.__anim.settled.push(who);
        }
        if (!window.__anim.names.includes(a.animationName)) window.__anim.names.push(a.animationName);
      }
      for (const el of document.querySelectorAll("*")) {
        const cs = getComputedStyle(el);
        if (cs.transitionProperty === "none") continue;
        const longest = Math.max(...cs.transitionDuration.split(",").map((d) => parseFloat(d) * (d.trim().endsWith("ms") ? 1 : 1000)));
        const key = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)} ${cs.transitionDuration} (snap ${document.querySelector("[data-snap]")?.getAttribute("data-snap")})`;
        if (longest > 120 && !slowSeen.has(key)) { slowSeen.add(key); window.__anim.slow.push(key); }
      }
      requestAnimationFrame(watch);
    };
    watch();
  });
}

/** Plays the recorded run across its booking so the moment of covering fires. */
async function playAcrossTheBooking(page: Page): Promise<void> {
  await page.goto(REPLAY);
  await ready(page, REPLAY);
  await watchAnimations(page);
  const slider = page.getByRole("slider", { name: "Position in the run" });
  await slider.focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < 16; i++) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1600);
}

test("with motion allowed, the winner row and the stamp settle once, in the settle time, inside the 1.2 s window", async ({ page }) => {
  await watchSnap(page);
  await playAcrossTheBooking(page);
  const { snap, names, settled } = await page.evaluate(() => window.__anim);
  expect(snap).toBe(600); // DURATION.settle
  expect(names.filter((n) => n.includes("settle"))).toHaveLength(1);
  expect(names.some((n) => /snap-|crossfade/.test(n))).toBe(false); // the 2a Snap is gone
  expect(settled.sort()).toEqual(["li[covered]", "p[covered]"]); // the winner row and the shift card's stamp
  const { onAt, offAt } = await page.evaluate(() => window.__snap);
  // One interval, once: playback ticks every 100 ms, so the window is 1.2 s give or take a tick.
  expect(onAt).toHaveLength(1);
  const off = offAt.find((t) => t > onAt[0]!)!;
  expect(off - onAt[0]!).toBeGreaterThan(1000);
  expect(off - onAt[0]!).toBeLessThan(1500);
});

test("a Board that is already filled on load never plays the Snap", async ({ page, request }) => {
  await watchSnap(page);
  const id = await campaignOf(request, "filled");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible();
  expect(await page.evaluate(() => window.__snap.firstFilledPaint)).toBe("off");
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__snap.onAt)).toEqual([]);
});

test("with reduced motion, every animation is a fade of 120 ms or less and the words still change", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await playAcrossTheBooking(page);
  const { snap, any, names } = await page.evaluate(() => window.__anim);
  expect(snap).toBe(0); // nothing settles or rises: it fades
  expect(names.some((n) => n.includes("fade-in"))).toBe(true);
  expect(any).toBeGreaterThan(0);
  expect(any).toBeLessThanOrEqual(120);
  await expect(page.locator("[data-frozen='true']")).toHaveText(/^Covered in\s*0:\d\d$/);
  const infinite = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === Infinity).length);
  expect(infinite).toBe(0);
  // The declared transitions are as short, sampled on every frame of the run, the Snap window included (a rule that applies
  // only while data-snap="on" is seen too): nothing the page animates by transition outlasts 120 ms either.
  expect(await page.evaluate(() => window.__anim.slow)).toEqual([]);
});

test("with reduced motion, the landing shows the run's last frame and every event, without playing", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await ready(page, "/");
  const durations = await page.evaluate(() => document.getAnimations().map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0)));
  expect(durations.filter((d) => d > 120)).toEqual([]);
  await expect(page.getByRole("group", { name: "Every event in this run" })).toBeVisible();
});
