import { expect, test, type Page } from "@playwright/test";
import { ready } from "./world";

declare global {
  interface Window {
    __shift: { value: number; sources: string[] };
  }
}

/** Every layout shift from the first paint on (buffered), with the elements that moved: CLS must stay 0 (spec §3.3). */
async function watchShifts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__shift = { value: 0, sources: [] };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Node }[] })[]) {
        if (e.hadRecentInput) continue;
        window.__shift.value += e.value;
        for (const s of e.sources ?? []) {
          const el = s.node instanceof Element ? s.node : s.node?.parentElement;
          window.__shift.sources.push(el ? `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)}` : "?");
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

/**
 * The boxes that must never move while the run plays: the frame, each person row and each person's word. Layout boxes
 * (offsets), not painted ones: the settle's 1.02 scale is a transform, which moves no layout and is no layout shift.
 */
async function boxes(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const r = (el: Element) => {
      let x = 0, y = 0;
      // Offsets are from the offset parent's padding edge, and a running transform can make an ancestor the offset parent:
      // adding each parent's border keeps the sum the same whichever ancestor it is.
      for (let n = el as HTMLElement | null; n; n = n.offsetParent as HTMLElement | null) {
        x += n.offsetLeft + ((n.offsetParent as HTMLElement | null)?.clientLeft ?? 0);
        y += n.offsetTop + ((n.offsetParent as HTMLElement | null)?.clientTop ?? 0);
      }
      const h = el as HTMLElement;
      return `${x},${y},${h.offsetWidth}x${h.offsetHeight}`;
    };
    const frame = document.querySelector("[data-frame]")!;
    const rows = [...frame.querySelectorAll("ol > li")];
    const pills = rows.map((li) => li.lastElementChild!);
    return [`frame ${r(frame)}`, ...rows.map((li, i) => `row ${i} ${r(li)}`), ...pills.map((p, i) => `word ${i} ${r(p)}`)];
  });
}

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]] as const) {
  test(`at ${width} px the run plays through with no layout shift, and no row or word moves between phases`, async ({ page }) => {
    test.setTimeout(90_000);
    await watchShifts(page);
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await ready(page, "/");
    const frame = page.locator("[data-frame]");
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible(); // autoplay started
    const first = await boxes(page);
    const seen = new Set<string>();
    // Sample through the whole run (28.5 s, real time) until it stops on the last frame.
    while (await page.getByRole("button", { name: "Pause" }).isVisible()) {
      const now = await boxes(page);
      expect(now, `${width}px at ${await page.getByRole("slider").getAttribute("aria-valuetext")}`).toEqual(first);
      seen.add((await frame.getAttribute("data-warm")) ?? "");
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(800); // the warming and the stamp finish
    expect(await boxes(page)).toEqual(first);
    expect([...seen].sort()).toEqual(["off", "on"]);
    await expect(frame).toHaveAttribute("data-warm", "on");
    const { value, sources } = await page.evaluate(() => window.__shift);
    expect(sources).toEqual([]);
    expect(value).toBe(0);
  });
}

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width}×${height} the Board's top (the shift and the first person) is in the first viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await ready(page, "/");
    const frame = page.locator("[data-frame]");
    const shift = await frame.getByRole("region", { name: "The open shift" }).boundingBox();
    const firstRow = await frame.getByRole("list", { name: "Who Covered called at once" }).locator(":scope > li").first().boundingBox();
    expect(shift!.y).toBeGreaterThan(0);
    expect(firstRow!.y + firstRow!.height, "the first row's bottom edge").toBeLessThanOrEqual(height);
    // One "Simulated run" label in the frame's own header; the run's sentence is the caption under the slider.
    await expect(frame.getByText("Simulated run", { exact: true })).toHaveCount(1);
  });
}
