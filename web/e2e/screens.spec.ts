import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { E2E_INVITES } from "../../scripts/e2e-invites";
import { clippedContent } from "./clip";
import { gatePages } from "./pages";
import { ready } from "./world";

// The premium-product-ui review matrix: every gate page at four widths, written to reports/ui-review/screens
// for the three-lens review (and uploaded by CI). The test fails on horizontal scroll or clipped text, not on pixels.
const WIDTHS = [[1920, 1080], [1440, 900], [768, 1024], [390, 844]] as const;
const OUT = join(process.cwd(), "reports", "ui-review", "screens");

for (const [width, height] of WIDTHS) {
  test(`screens at ${width}px`, async ({ page, request }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const problems: string[] = [];
    for (const { name, path, heading } of await gatePages(request)) {
      await page.goto(path);
      if (heading) await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      else await ready(page, path);
      // No shot is a loading state (L4): a skeleton holds its own h1, so the heading wait alone passes on it.
      expect(await page.locator("[aria-busy='true']").count(), `${name}@${width} was captured while loading`).toBe(0);
      const sideways = await page.evaluate(() => (document.documentElement.scrollWidth > window.innerWidth ? [`page scrolls sideways (${document.documentElement.scrollWidth}px)`] : []));
      // Every element and text node, decorative (aria-hidden) ones included: sighted people read those too. The few cuts
      // that are on purpose are listed, with the reason, in ./clip.ts.
      problems.push(...[...sideways, ...(await clippedContent(page))].map((o) => `${name}@${width}: ${o}`));
      await page.screenshot({ path: join(OUT, `${name}-${width}.png`), fullPage: true });
    }
    expect(problems).toEqual([]);
  });
}

// The landing's first frame with motion allowed, and spec §3.3's first viewport: on the light canvas, the whole offer
// (eyebrow, headline, lead, both actions, honest line) fits the first screen at every width, and the one product frame starts under it.
for (const [width, height] of WIDTHS) {
  test(`landing first frame at ${width}px`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await ready(page, "/");
    const hero = page.locator("section[aria-labelledby='hero-heading']");
    // The light canvas (--paper), and no night hero (spec §3.0, §3.3).
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(250, 248, 243)");
    await expect(page.locator(".night, [data-sky]")).toHaveCount(0);
    // The hero holds exactly one product frame: the Board itself.
    await expect(hero.locator("[data-frame]")).toHaveCount(1);
    await expect(hero.locator("[data-frame]").getByRole("list", { name: "Who Covered called at once" })).toBeVisible();
    // The whole offer is in the first viewport.
    const honest = hero.getByText("Built on Twilio Voice", { exact: false });
    const parts = [
      hero.locator(".eyebrow").first(),
      hero.getByRole("heading", { level: 1 }),
      hero.getByText(/^When a caregiver calls in sick/),
      hero.getByRole("link", { name: "See a morning, start to finish" }),
      hero.getByRole("link", { name: "Take the call yourself" }),
      honest,
    ];
    for (const part of parts) {
      const box = (await part.boundingBox())!;
      expect(box.y + box.height, `${await part.textContent()} at ${width}px`).toBeLessThanOrEqual(height);
    }
    // The frame starts under the copy, never beside or over it.
    const honestBox = (await honest.boundingBox())!;
    expect((await hero.locator("[data-frame]").boundingBox())!.y).toBeGreaterThan(honestBox.y + honestBox.height);
    await page.screenshot({ path: join(OUT, `landing-first-frame-${width}.png`), fullPage: true });
  });
}

// Opening the invite page must not use the token: the same invite still opens after the screenshots.
test("the open invite still opens after its page was opened", async ({ page }) => {
  for (let i = 0; i < 2; i++) {
    await page.goto(`/invite/${E2E_INVITES.open}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Welcome, |A new passkey for )/);
  }
});
