import { expect, test, type Page } from "@playwright/test";
import { REPLAY, campaignOf, ready } from "./world";

/** Tabs through the page and returns, for each stop, what it is and whether a focus ring is drawn. */
async function tabStops(page: Page, max = 60) {
  const stops: { what: string; ring: boolean }[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2) || cs.boxShadow !== "none";
      return { what: `${el.tagName.toLowerCase()} ${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? ""}`, ring };
    });
    if (!stop || (stops.length > 0 && stop.what === stops[0]!.what)) break;
    stops.push(stop);
  }
  return stops;
}

test("the landing starts with a skip link, and every tab stop draws a focus ring", async ({ page }) => {
  await page.goto("/");
  await ready(page, "/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();

  await page.goto("/");
  const stops = await tabStops(page);
  expect(stops.length).toBeGreaterThan(4);
  expect(stops.filter((s) => !s.ring)).toEqual([]);
});

test("the engineers' disclosure is a control: reached by Tab, opened and closed by Enter, with a ring and a turning arrow", async ({ page }) => {
  await page.goto("/");
  await ready(page, "/");
  const box = page.locator("#books details[data-engineers]");
  const summary = box.locator("summary");
  await expect(summary.locator("svg[data-glyph='arrow']")).toBeVisible();
  await page.locator("#books h2").scrollIntoViewIfNeeded();
  // Tab to it from the 04 heading's neighbourhood, so the stop is reached the way a keyboard user reaches it.
  await page.evaluate(() => (document.querySelector("#books [aria-label='Who hears back']") as HTMLElement | null)?.setAttribute("tabindex", "-1"));
  await page.locator("#books [aria-label='Who hears back']").focus();
  await page.keyboard.press("Tab");
  await expect(summary).toBeFocused();
  const ring = await summary.evaluate((el) => { const cs = getComputedStyle(el); return cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2; });
  expect(ring).toBe(true);
  const turn = () => summary.locator("svg").evaluate((el) => getComputedStyle(el).transform);
  const closed = await turn();
  await page.keyboard.press("Enter");
  await expect(box).toHaveAttribute("open", "");
  expect(await turn()).not.toBe(closed);
  await page.keyboard.press("Enter");
  await expect(box).not.toHaveAttribute("open", "");
});

test("the Board's tab stops draw focus rings, and the hold control is reachable", async ({ page, request }) => {
  const id = await campaignOf(request, "holdStays");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const stops = await tabStops(page);
  expect(stops.filter((s) => !s.ring)).toEqual([]);
  expect(stops.some((s) => s.what.startsWith("button Hold to confirm"))).toBe(true);
});

test("a held Board is booked from the keyboard alone: Space holds, a short press books nothing", async ({ page, request }) => {
  const id = await campaignOf(request, "holdStays");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const hold = page.getByRole("button", { name: /^Hold to confirm / });
  await hold.focus();
  await page.keyboard.down("Space");
  await expect(page.locator("[data-phase='holding']")).toBeVisible();
  await page.keyboard.up("Space");
  await expect(page.getByText("Hold a little longer to confirm.")).toBeVisible();
});

test("the replay is driven from the keyboard", async ({ page }) => {
  await page.goto(REPLAY);
  await ready(page, REPLAY);
  const slider = page.getByRole("slider", { name: "Position in the run" });
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", /^0:00 of /);
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", /^0:01 of /);
  await page.keyboard.press("End");
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible();
});

test("an in-app link click moves focus to main, for a header link and the hero call to action", async ({ page }) => {
  await page.goto("/");
  await ready(page, "/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Status" }).click();
  await expect(page).toHaveURL(/\/status$/);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("MAIN");

  await page.goto("/");
  await ready(page, "/");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY"); // the first load does not steal focus
  await page.getByRole("link", { name: "See a morning, start to finish" }).first().click();
  await expect(page).toHaveURL(/\/replay$/);
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("MAIN");
});
