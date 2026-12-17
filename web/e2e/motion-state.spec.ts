import { expect, test, type Page } from "@playwright/test";
import { campaignOf, readStateLog, ready, REPLAY, watchStateChanges, type RecordedAnimation, type StateLog } from "./world";

// Spec §3.8: motion means a state change. Task 3's guard reads the stylesheets; this gate reads what the browser runs, so
// it also sees CSS nesting, inline styles, `element.animate` from a component, and an animation keyed to an attribute
// that is not a state. It fails the build.

const WINDOW_MS = 150;

const within = (a: RecordedAnimation, at: number) => Math.abs(at - a.at) <= WINDOW_MS;
/** `inner` is `outer` or inside it (paths are DOM paths from <body>). */
const inside = (inner: string, outer: string) => inner === outer || inner.startsWith(`${outer}/`) || inner.startsWith(`${outer}::`);

/**
 * Every animation must start within 150 ms of a state change on its element or an ancestor: a data-* attribute changing
 * value, or the element arriving with its data-state. An element merely arriving (a row by its data-key, a receipt by its
 * data-receipt) is not a state change, and there is no grace period at load. A transition may also follow a hover, focus
 * or press on its element (the pointer on a button eases its arrow); a keyframe or script animation never may.
 */
function unexplained(log: StateLog): string[] {
  return log.animations
    .filter((a) => !log.changes.some((c) => within(a, c.at) && inside(a.path, c.path)))
    .filter((a) => !(a.kind === "transition" && log.inputs.some((i) => within(a, i.at) && (inside(i.path, a.path) || inside(a.path, i.path)))))
    .map((a) => `${a.kind} ${a.name} on ${a.path} at ${Math.round(a.at)} ms (load at ${Math.round(log.loadAt)} ms)`);
}

/** Plays the recorded run across its booking, as motion.spec.ts does for the moment of covering. */
async function playAcrossTheBooking(page: Page): Promise<void> {
  await page.goto(REPLAY);
  await ready(page, REPLAY);
  const slider = page.getByRole("slider", { name: "Position in the run" });
  await slider.focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < 16; i++) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_600);
}

test.describe("with motion allowed", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the landing run: every animation is a state change", async ({ page }) => {
    test.setTimeout(90_000);
    await watchStateChanges(page);
    await page.goto("/");
    await ready(page, "/");
    // The receipt's ticks run once it is on screen (the first screen); then the run plays once scrolled to.
    await page.waitForTimeout(2_000);
    await page.locator("[data-frame]").scrollIntoViewIfNeeded();
    // The recorded run lasts 28.5 s (its last event is at 10:02:28.5): 29 s plays all of it once, the tail included.
    await page.waitForTimeout(29_000);
    const log = await readStateLog(page);
    expect(log.animations.map((a) => a.name)).toEqual(expect.arrayContaining([expect.stringMatching(/tick/), expect.stringMatching(/settle/), expect.stringMatching(/ring/)]));
    expect(unexplained(log)).toEqual([]);
  });

  test("the replay played across the booking: every animation is a state change", async ({ page }) => {
    await watchStateChanges(page);
    await playAcrossTheBooking(page);
    const log = await readStateLog(page);
    expect(log.animations.some((a) => a.name.includes("settle"))).toBe(true); // the recorder sees the moment of covering
    expect(unexplained(log)).toEqual([]);
  });

  test("a reload of a covered Board animates nothing (Review Focus 4)", async ({ page, request }) => {
    const path = `/board/${await campaignOf(request, "filled")}`;
    await page.goto(path);
    await ready(page, path);
    await watchStateChanges(page);
    await page.reload();
    await ready(page, path);
    await page.waitForTimeout(1_000);
    const log = await readStateLog(page);
    // Nothing that ends: no settle, rise, fade, slide or crossfade. A loop may run only while its state holds (the
    // skeleton's breathing while the stream connects); the covered Board itself has none.
    expect(log.animations.filter((a) => a.endTime !== null).map((a) => `${a.kind} ${a.name} on ${a.path}`)).toEqual([]);
    const loops = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === Infinity).length);
    expect(loops).toBe(0);
  });
});

// The gate's own check: what it must catch, it does. Each probe is added by this test only, never shipped; the page's
// CSP (style-src 'self') would refuse the probe stylesheet, so this one test bypasses it.
test.describe("the gate itself", () => {
  test.use({ bypassCSP: true });

  test("catches an animation with no state change: nested CSS, an inline style, element.animate", async ({ page }) => {
    await watchStateChanges(page);
    await page.goto(REPLAY);
    await ready(page, REPLAY);
    await page.waitForTimeout(600); // past the page's own arrival (main's data-loading turns off): no state change is near
    await page.evaluate(() => {
      const style = document.createElement("style");
      // CSS nesting, keyed to an attribute that is not a state (data-key): the static guard can read neither.
      style.textContent = "@keyframes probe-nested { to { opacity: 0.9; } } main { & li[data-key] { animation: probe-nested 300ms; } }";
      document.head.append(style);
      document.querySelector<HTMLElement>("h1")!.style.animation = "probe-nested 300ms 2"; // an inline style
      document.querySelector("main p")!.animate([{ transform: "translateX(4px)" }, { transform: "none" }], { duration: 300 }); // from script
    });
    await page.waitForTimeout(500);
    const caught = unexplained(await readStateLog(page)).join("\n");
    expect(caught).toMatch(/animation probe-nested on .*LI/);
    expect(caught).toMatch(/animation probe-nested on .*H1/);
    expect(caught).toMatch(/script element\.animate on .*P/);
  });
});

test.describe("with reduced motion", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /** Spec §3.3 and the global constraints: under reduced motion nothing moves; every change is an opacity crossfade of 120 ms or less. */
  function moving(log: StateLog): string[] {
    return log.animations
      .filter((a) => a.props.some((p) => p !== "opacity") || a.endTime === null || a.endTime > 120)
      .map((a) => `${a.kind} ${a.name} on ${a.path}: ${a.props.join(", ")} over ${a.endTime === null ? "a loop that never ends" : `${a.endTime} ms`}`);
  }

  test("the gate catches a slide, and a fade longer than 120 ms (probes added by this test only)", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await watchStateChanges(page);
    await page.goto(REPLAY);
    await ready(page, REPLAY);
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const p = document.querySelector("main p")!;
      p.animate([{ transform: "translateY(4px)" }, { transform: "none" }], { duration: 100 });
      p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
    });
    await page.waitForTimeout(400);
    expect(moving(await readStateLog(page))).toEqual([
      expect.stringMatching(/transform over 100 ms$/),
      expect.stringMatching(/opacity over 300 ms$/),
    ]);
  });

  test("the landing: nothing translates, every animation is a fade of 120 ms or less", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await watchStateChanges(page);
    await page.goto("/");
    await ready(page, "/");
    await page.waitForTimeout(2_000);
    expect(moving(await readStateLog(page))).toEqual([]);
  });

  test("the replay across the booking: nothing translates, every animation is a fade of 120 ms or less", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await watchStateChanges(page);
    await playAcrossTheBooking(page);
    const log = await readStateLog(page);
    expect(log.animations.some((a) => a.name.includes("fade-in"))).toBe(true); // the booking still crossfades in
    expect(moving(log)).toEqual([]);
    expect(unexplained(log)).toEqual([]);
  });
});
