import { expect, test } from "@playwright/test";
import { ready, REPLAY } from "./world";

declare global {
  interface Window {
    __lateShift: { value: number; sources: string[] };
  }
}

// A slow connection: the web fonts arrive well after the first paint. Lighthouse caught this as a race (CLS 0.0002 on the
// replay, one run in nine: the header nav moved when Geist 400 replaced its fallback). Delaying every woff2 makes the race
// lose every time, so CLS 0 (spec §3.3) is checked on the late path, not only on the lucky one.
const LATE_MS = 1500;

for (const path of ["/", "/status", REPLAY]) {
  for (const [width, height] of [[412, 823], [1440, 900]] as const) {
    test(`${path} at ${width} px: nothing moves when the web fonts arrive late`, async ({ page }) => {
      await page.addInitScript(() => {
        window.__lateShift = { value: 0, sources: [] };
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Node }[] })[]) {
            if (e.hadRecentInput) continue;
            window.__lateShift.value += e.value;
            for (const s of e.sources ?? []) {
              const el = s.node instanceof Element ? s.node : s.node?.parentElement;
              window.__lateShift.sources.push(el ? `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)}` : "?");
            }
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      await page.route(/\.woff2$/, async (route) => {
        await new Promise((r) => setTimeout(r, LATE_MS));
        await route.continue();
      });
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await ready(page, path);
      // Past the delay, plus two frames for a late face to be laid out if it is going to be.
      await page.waitForTimeout(LATE_MS + 300);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const shift = await page.evaluate(() => window.__lateShift);
      expect(shift.sources, `moved: ${shift.sources.join(", ")}`).toEqual([]);
      expect(shift.value).toBe(0);
    });
  }
}
