import { expect, test } from "@playwright/test";

// The recorded replay is prerendered with Technical details closed (the server cannot read this tab's storage); a visitor
// who left it open gets it reopened after hydration (spec §3.5). That late open must move nothing in view.
for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`at ${width}px, a remembered Technical details reopens on the replay without shifting the page`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/campaigns/cmp_demo_run/replay");
    const panel = page.locator("details[data-technical]");
    await panel.locator("summary").click();
    await expect(panel).toHaveAttribute("open", "");
    // A new visit (not a reload, which would restore the scroll to the panel): the page opens at its top.
    await page.goto("/campaigns/cmp_demo_run/replay");
    await expect(panel).toHaveAttribute("open", "");
    const shift = await page.evaluate(() => new Promise<number>((done) => {
      new PerformanceObserver((list) => {
        const shifts = list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[];
        done(shifts.reduce((sum, e) => sum + (e.hadRecentInput ? 0 : e.value), 0));
      }).observe({ type: "layout-shift", buffered: true });
      setTimeout(() => done(0), 500); // no entry at all: nothing shifted
    }));
    expect(shift).toBe(0);
    // It opened below the first screen: nothing the visitor was looking at moved.
    expect(await panel.evaluate((d) => d.getBoundingClientRect().top + window.scrollY)).toBeGreaterThan(height);
  });
}
