import { chromium, expect, test } from "@playwright/test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clippedContent } from "./clip";
import { REPLAY, campaignOf } from "./world";

// Real text zoom (WCAG 1.4.4): Chromium's own default font size, set in the profile before launch. Playwright's headless
// shell ignores the preference, so this launches the full Chromium (channel "chromium") with a persistent profile.
// default_font_size 16 is the default root; 20 / 24 / 32 is a 125 / 150 / 200 % root. Every page, every width, every zoom: the page never scrolls
// sideways, the header wraps, and no element hides content that a person would need to read.
const WIDTHS = [320, 360, 390] as const;

for (const size of [16, 20, 24, 32] as const) {
  test(`at a ${size}px root font size, no page scrolls sideways or clips text at 320, 360 and 390 px`, async ({ baseURL, request }) => {
    test.setTimeout(180_000);
    const held = `/board/${await campaignOf(request, "holdStays")}`;
    const profile = mkdtempSync(join(tmpdir(), "covered-zoom-"));
    mkdirSync(join(profile, "Default"), { recursive: true });
    writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify({ webkit: { webprefs: { default_font_size: size, default_fixed_font_size: Math.round((size * 13) / 16), minimum_font_size: 0 } } }));
    const context = await chromium.launchPersistentContext(profile, { channel: "chromium", viewport: { width: 390, height: 900 }, baseURL });
    const problems: string[] = [];
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        for (const path of ["/", "/status", "/docs", "/privacy", held, REPLAY]) {
          const at = `${path.slice(0, 8)}@${width}`;
          await page.goto(path);
          await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached();
          if (path === held) await expect(page.getByText("Updating live", { exact: true })).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(250);
          const m = await page.evaluate(() => ({
            root: getComputedStyle(document.documentElement).fontSize,
            page: document.documentElement.scrollWidth,
            client: document.documentElement.clientWidth,
            header: document.querySelector("header")!.scrollWidth,
            nav: document.querySelector("header nav")!.getBoundingClientRect().right,
          }));
          expect(m.root).toBe(`${size}px`); // the zoom really applied: a headless shell would stay at 16px
          if (m.page > m.client) problems.push(`${at}: page scrolls sideways (${m.page} > ${m.client})`);
          if (m.header > m.client || m.nav > m.client) problems.push(`${at}: header ${m.header}, nav edge ${Math.round(m.nav)}, viewport ${m.client}`);
          problems.push(...(await clippedContent(page)).map((c) => `${at}: ${c}`));
        }
      }
    } finally {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    }
    expect(problems).toEqual([]);
  });
}

// Call-in (2026-12-18): the number to call and its steps at 200 % text (a 32px root), on the narrowest phones. The options
// answer is stubbed with a fictional 555 number (the e2e server has phone mode off).
test("at a 32px root font size, the call-in card never scrolls sideways or clips at 320 and 390 px", async ({ baseURL }) => {
  test.setTimeout(90_000);
  const profile = mkdtempSync(join(tmpdir(), "covered-zoom-"));
  mkdirSync(join(profile, "Default"), { recursive: true });
  writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify({ webkit: { webprefs: { default_font_size: 32, default_fixed_font_size: 26, minimum_font_size: 0 } } }));
  const context = await chromium.launchPersistentContext(profile, { channel: "chromium", viewport: { width: 390, height: 900 }, baseURL });
  const problems: string[] = [];
  try {
    await context.route("**/api/try/options", (route) => route.fulfill({ json: { phone: null, callIn: { number: "+12015550123", display: "+1 (201) 555-0123" } } }));
    const page = context.pages()[0] ?? (await context.newPage());
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/try");
      await page.getByRole("radio", { name: "Call Covered" }).check();
      await expect(page.getByRole("link", { name: "+1 (201) 555-0123" })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const m = await page.evaluate(() => ({ root: getComputedStyle(document.documentElement).fontSize, page: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(m.root).toBe("32px");
      if (m.page > m.client) problems.push(`/try call-in@${width}: page scrolls sideways (${m.page} > ${m.client})`);
      problems.push(...(await clippedContent(page)).map((c) => `/try call-in@${width}: ${c}`));
    }
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
  expect(problems).toEqual([]);
});
