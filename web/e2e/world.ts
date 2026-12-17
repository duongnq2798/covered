import type { APIRequestContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import type { CampaignListResponse } from "@shared/api";

/** The e2e world's campaigns (scripts/e2e-world.ts), found by shift: ids are generated per run. */
export const SHIFT = {
  filled: "sh_lan_1",
  escalated: "sh_lan_2",
  holdPointer: "sh_chloe_rossi",
  holdEnter: "sh_haddad_1",
  holdStays: "sh_kowalski_1",
} as const;

export const REPLAY = "/campaigns/cmp_demo_run/replay";

export async function campaignOf(request: APIRequestContext, which: keyof typeof SHIFT): Promise<string> {
  const list = (await (await request.get("/api/campaigns")).json()) as CampaignListResponse;
  const c = list.campaigns.find((x) => x.shiftId === SHIFT[which]);
  if (!c) throw new Error(`no e2e campaign for ${which}`);
  return c.campaignId;
}

/** The name the held Board says yes for ("Minh said yes" is its h2). */
export async function heldName(page: Page): Promise<string> {
  const heading = page.getByRole("heading", { level: 2, name: / said yes$/ });
  await expect(heading).toBeVisible();
  return (await heading.innerText()).replace(/ said yes$/, "");
}

/** Waits until a page shows its real content, not a skeleton, with its fonts loaded. */
export async function ready(page: Page, path: string): Promise<void> {
  if (path.startsWith("/board/")) {
    await expect(page.getByRole("region", { name: "Shift" }).getByRole("heading", { level: 1 })).toBeVisible();
    // The stream is open: the badge is connection state only ("Updating live"), and the control is unlocked after it.
    await expect(page.getByText("Updating live", { exact: true })).toBeVisible();
  } else if (path === "/status") {
    await expect(page.getByText("Version", { exact: true })).toBeVisible();
  } else if (path.endsWith("/replay")) {
    await expect(page.getByRole("slider", { name: "Position in the run" })).toBeVisible();
  } else {
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  }
  // A skeleton has its own h1, so a heading alone proves nothing: wait until no loading state is left (L4).
  await expect(page.locator("[aria-busy='true']")).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

declare global {
  interface Window {
    __snap: { firstFilledPaint: string | null; onAt: number[]; offAt: number[] };
  }
}

/** Watches the Board's `data-snap`: when it turned on and off, and what the first painted frame with a receipt carried. */
export async function watchSnap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__snap = { firstFilledPaint: null, onAt: [], offAt: [] };
    let last: string | null = null;
    let armed = false;
    new MutationObserver(() => {
      const v = document.querySelector("[data-snap]")?.getAttribute("data-snap") ?? null;
      if (v !== last) {
        (v === "on" ? window.__snap.onAt : window.__snap.offAt).push(performance.now());
        last = v;
      }
      // The first frame painted after the receipt exists: a requestAnimationFrame callback runs right before that paint.
      if (!armed && document.querySelector("[data-receipt]")) {
        armed = true;
        requestAnimationFrame(() => { window.__snap.firstFilledPaint = document.querySelector("[data-snap]")?.getAttribute("data-snap") ?? "none"; });
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-snap"] });
  });
}

/** One animation the page ran: a CSS animation, a CSS transition, or one started from script (`element.animate`). */
export interface RecordedAnimation {
  at: number;
  path: string;
  name: string;
  kind: "animation" | "transition" | "script";
  /** The properties its keyframes animate. */
  props: string[];
  /** When it ends, delay included; null for a loop that never ends. */
  endTime: number | null;
}
export interface StateLog {
  loadAt: number;
  /** A data-* attribute that changed value (`attr`), or an element that arrived carrying its data-state (`attr` null). */
  changes: { at: number; path: string; attr: string | null }[];
  animations: RecordedAnimation[];
  /** Where the pointer, focus or a key went: a hover or press may run a transition, never a keyframe animation. */
  inputs: { at: number; path: string }[];
}

declare global {
  interface Window { __states: StateLog }
}

/**
 * Records every state change (a data-* attribute changing value, or an element arriving with its data-state) and every
 * animation the page runs, with the element's DOM path. Animations are read from `document.getAnimations()` on every
 * frame, so CSS animations, CSS transitions and script animations are all seen, whatever wrote them: a stylesheet, CSS
 * nesting, an inline style or a component calling `element.animate` (what Task 3's static CSS guard cannot read).
 */
export async function watchStateChanges(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const path = (el: Element | null): string => {
      const parts: string[] = [];
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        parts.unshift(`${e.tagName}:${e.parentElement ? [...e.parentElement.children].indexOf(e) : 0}`);
      }
      return parts.join("/");
    };
    const log: StateLog = { loadAt: -1, changes: [], animations: [], inputs: [] };
    window.__states = log;
    addEventListener("load", () => { log.loadAt = performance.now(); });
    // An element with a state shows it from the first frame that renders it, not from the moment it was inserted: the parser
    // inserts a prerendered page's elements while a stylesheet may still block rendering (the full e2e run once saw the
    // landing's first rings start 150+ ms after their <li> was parsed). So its arrival counts at insertion and again at the
    // next frame (rAF runs only once rendering can happen). This is still one element, one state, one window.
    const arrived = (el: Element, now: number) => {
      const states = [...(el.hasAttribute("data-state") ? [el] : []), ...el.querySelectorAll("[data-state]")];
      if (states.length === 0) return;
      for (const d of states) log.changes.push({ at: now, path: path(d), attr: null });
      requestAnimationFrame(() => {
        const shown = performance.now();
        for (const d of states) if (d.isConnected) log.changes.push({ at: shown, path: path(d), attr: null });
      });
    };
    new MutationObserver((records) => {
      const now = performance.now();
      for (const r of records) {
        if (r.type === "attributes" && r.attributeName?.startsWith("data-")) {
          const el = r.target as Element;
          if (el.getAttribute(r.attributeName) !== r.oldValue) log.changes.push({ at: now, path: path(el), attr: r.attributeName });
        }
        if (r.type === "childList") r.addedNodes.forEach((n) => { if (n instanceof Element) arrived(n, now); });
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true });
    for (const type of ["pointerover", "pointerdown", "pointerup", "focusin", "keydown"]) {
      document.addEventListener(type, (e) => { log.inputs.push({ at: performance.now(), path: path(e.target as Element) }); }, true);
    }
    const seen = new WeakSet<Animation>();
    const SKIP = new Set(["offset", "easing", "composite", "computedOffset"]);
    const watch = () => {
      const now = performance.now();
      for (const a of document.getAnimations()) {
        if (seen.has(a)) continue;
        seen.add(a);
        const effect = a.effect as KeyframeEffect | null;
        const target = effect?.target ?? null;
        const props = [...new Set((effect?.getKeyframes() ?? []).flatMap((k) => Object.keys(k).filter((p) => !SKIP.has(p))))];
        const end = Number(effect?.getComputedTiming().endTime ?? 0);
        const kind = a instanceof CSSAnimation ? "animation" : a instanceof CSSTransition ? "transition" : "script";
        const name = a instanceof CSSAnimation ? a.animationName : a instanceof CSSTransition ? a.transitionProperty : a.id || "element.animate";
        log.animations.push({
          at: typeof a.startTime === "number" ? Math.min(a.startTime, now) : now,
          path: path(target) + (effect?.pseudoElement ?? ""), name, kind, props,
          endTime: Number.isFinite(end) ? end : null,
        });
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
}

export const readStateLog = (page: Page): Promise<StateLog> => page.evaluate(() => window.__states);
