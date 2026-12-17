import { expect, test, type Page } from "@playwright/test";
import { BARE_CLOCK, plainLanguageViolations } from "../src/words/plain-language";
import { gatePages } from "./pages";
import { ready, REPLAY } from "./world";

/**
 * The words a person meets by default (spec §3.2, §3.8): every text node the page renders and does not hide, the words
 * only a screen reader speaks (.sr-only text, aria-label, alt, title) included, and closed disclosures left out because
 * nobody sees them until they open them. Scanned with the one shared list (PLAIN_RULES, web/src/words/plain-language.ts).
 *
 * Exempt, and nothing else:
 * - `[data-technical]`: the Technical details disclosure on the Board and the approval card, and the error code inside
 *   an ErrorBox (states.tsx, "Code chunk_load"). These are the engineer's words by design, even when open.
 * - `[data-copy-value]`: the owner's invite link, a secret URL in a read-only input (owner-panel.tsx). An input's value
 *   is not page text, so this changes nothing today; it is named so a link never becomes "words" by accident.
 */
async function defaultWords(page: Page, alsoExempt = ""): Promise<string> {
  return page.evaluate((also) => {
    const EXEMPT = `[data-technical], [data-copy-value]${also ? `, ${also}` : ""}`;
    const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true });
    const parts: string[] = [];
    let lastParent: Element | null = null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest(EXEMPT) || el.closest("script, style, noscript, template") || !shown(el)) continue;
      // Siblings in one element read as one run of text; a new element starts a new line, so words never fuse across tags.
      parts.push(el === lastParent ? "" : "\n", n.textContent ?? "");
      lastParent = el;
    }
    for (const el of document.body.querySelectorAll("[aria-label], [alt], [title], [placeholder]")) {
      if (el.closest(EXEMPT)) continue;
      for (const attr of ["aria-label", "alt", "title", "placeholder"]) {
        const v = el.getAttribute(attr);
        if (v) parts.push("\n", v);
      }
    }
    return parts.join("") + "\n" + document.title;
  }, alsoExempt);
}

/**
 * Clock times a reader would have to translate (final review I5): 24-hour, or a lone hour without a.m./p.m. ("until
 * 5:12"). Scanned like the plain words, with durations also left out: the timer's face carries its unit in `data-unit`
 * and the replay's position ("0:12 / 0:28") is marked `data-duration`.
 */
async function bareClockTimes(page: Page): Promise<string[]> {
  const m = BARE_CLOCK.exec(await defaultWords(page, "[data-unit], [data-duration]"));
  return m ? [m[0]] : [];
}

// The scan's own check: it reads what is shown and what a screen reader says, and skips only the two exemptions.
test("the scan catches a tool name in plain view, in screen-reader text and in a label, and skips only the exemptions", async ({ page }) => {
  await page.goto(REPLAY);
  await ready(page, REPLAY);
  const before = plainLanguageViolations(await defaultWords(page));
  await page.evaluate(() => {
    const main = document.querySelector("main")!;
    const add = (html: string) => main.insertAdjacentHTML("beforeend", html);
    add('<p data-technical="">Code chunk_load</p>'); // exempt
    add('<input data-copy-value="" readonly value="https://example.test/invite/c_abc">'); // exempt (and not text)
    add('<p class="sr-only">lane 2</p>');
    add('<button aria-label="report_callout">?</button>');
  });
  const after = plainLanguageViolations(await defaultWords(page)).map((v) => v.match);
  expect(before).toEqual([]);
  expect(after.sort()).toEqual(["lane", "report_callout"]);
});

test("the clock scan catches a lone hour with no a.m./p.m. and skips durations and spelled times", async ({ page }) => {
  await page.goto(REPLAY);
  await ready(page, REPLAY);
  expect(await bareClockTimes(page)).toEqual([]); // the replay's own "0:12 / 0:28" and the timer are durations
  await page.evaluate(() => {
    const main = document.querySelector("main")!;
    main.insertAdjacentHTML("beforeend", '<p>at 5:12 a.m.</p><time data-unit="min">4:08</time><span data-duration="">0:12 / 0:28</span>');
  });
  expect(await bareClockTimes(page)).toEqual([]);
  await page.evaluate(() => document.querySelector("main")!.insertAdjacentHTML("beforeend", "<p>Holding the shift until 5:12.</p>"));
  expect(await bareClockTimes(page)).toEqual(["5:12"]);
});

for (const width of [1440, 390]) {
  test.describe(`plain words at ${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

    test("every route and main state speaks plainly", async ({ page, request }) => {
      test.setTimeout(90_000);
      const found: string[] = [];
      for (const { name, path, heading } of await gatePages(request)) {
        await page.goto(path);
        if (heading) await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        else await ready(page, path);
        found.push(...plainLanguageViolations(await defaultWords(page)).map((v) => `${name}: ${v.rule} "${v.match}"`));
        found.push(...(await bareClockTimes(page)).map((t) => `${name}: clock time without a.m./p.m. "${t}"`));
      }
      expect(found).toEqual([]);
    });

    test("the replay speaks plainly at every point of the run", async ({ page }) => {
      await page.goto(REPLAY);
      await ready(page, REPLAY);
      const slider = page.getByRole("slider", { name: "Position in the run" });
      await slider.focus();
      await page.keyboard.press("Home");
      const max = Number(await slider.getAttribute("max"));
      const found: string[] = [];
      // Every second of the run: each event's words are on screen for at least one of them.
      for (let s = 0; s <= max; s++) {
        found.push(...plainLanguageViolations(await defaultWords(page)).map((v) => `second ${s}: ${v.rule} "${v.match}"`));
        found.push(...(await bareClockTimes(page)).map((t) => `second ${s}: clock time without a.m./p.m. "${t}"`));
        await page.keyboard.press("ArrowRight");
      }
      await page.keyboard.press("End");
      found.push(...plainLanguageViolations(await defaultWords(page)).map((v) => `end: ${v.rule} "${v.match}"`));
      found.push(...(await bareClockTimes(page)).map((t) => `end: clock time without a.m./p.m. "${t}"`));
      expect(found).toEqual([]);
    });
  });
}
