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

/**
 * Equal boxes, to the pixel. While the settle's transform runs, the offset parent can change, and each offset is a rounded
 * integer: the same layout can then sum 1 px apart. More than 1 px, or any size change, is a real move.
 */
function sameBoxes(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((line, i) => {
    const [na, nb] = [line, b[i]!].map((l) => l.match(/-?\d+/g)!.map(Number));
    const label = (l: string) => l.replace(/-?\d+/g, "#");
    return label(line) === label(b[i]!) && na!.every((v, j) => j >= na!.length - 2 ? v === nb![j] : Math.abs(v - nb![j]!) <= 1);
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
    // The run sits in section 1, below the receipt: it starts the first time it is mostly on screen.
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
    await frame.scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible(); // autoplay started
    const first = await boxes(page);
    const seen = new Set<string>();
    // Sample through the whole run (28.5 s, real time) until it stops on the last frame.
    while (await page.getByRole("button", { name: "Pause" }).isVisible()) {
      const now = await boxes(page);
      expect(sameBoxes(now, first), `${width}px at ${await page.getByRole("slider").getAttribute("aria-valuetext")}: ${now.join(" | ")}`).toBe(true);
      seen.add((await frame.getAttribute("data-warm")) ?? "");
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(800); // the warming and the stamp finish
    expect(sameBoxes(await boxes(page), first)).toBe(true); // the settle holds its last transform (fill both), so the same 1 px rounding
    expect([...seen].sort()).toEqual(["off", "on"]);
    await expect(frame).toHaveAttribute("data-warm", "on");
    const { value, sources } = await page.evaluate(() => window.__shift);
    expect(sources).toEqual([]);
    expect(value).toBe(0);
  });
}

test("the run does not start until it is scrolled into view, so nobody arrives at a finished run", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await ready(page, "/");
  await page.waitForTimeout(1500);
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await expect(page.locator("#calls").getByRole("slider")).toHaveValue("0");
});

// The first screen is the promise and its proof: the headline, the way in, and the receipt of one call-out.
for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width}×${height} the headline, the first action and the receipt's head are in the first viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await ready(page, "/");
    const hero = page.locator("section[aria-labelledby='hero-heading']");
    const bottom = async (l: ReturnType<typeof page.locator>) => { const b = (await l.boundingBox())!; return b.y + b.height; };
    expect(await bottom(hero.getByRole("heading", { level: 1, name: "Every call-out leaves a receipt." }))).toBeLessThanOrEqual(height);
    expect(await bottom(hero.getByRole("link", { name: /Take the call yourself/ }).or(hero.getByText("Take the call yourself")).first())).toBeLessThanOrEqual(height);
    const receipt = hero.getByRole("article", { name: "Receipt" });
    expect((await receipt.getByRole("heading", { name: "Receipt", exact: true }).boundingBox())!.y).toBeLessThan(height);
    // On a wide screen the whole receipt, its total and who reads it are there too.
    if (width >= 1024) expect(await bottom(receipt.getByText("Read by"))).toBeLessThanOrEqual(height);
    // One "Simulated run" label in the receipt's head.
    await expect(receipt.getByText("Simulated run", { exact: true })).toHaveCount(1);
  });
}
