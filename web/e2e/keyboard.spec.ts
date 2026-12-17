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

test("the promise tabs follow the keyboard: one tab stop, arrows, Home and End, each with a ring", async ({ page }) => {
  await page.goto("/");
  await ready(page, "/");
  const list = page.getByRole("tablist", { name: "What can go wrong on a call" });
  await list.scrollIntoViewIfNeeded();
  const tab = (name: string) => list.getByRole("tab", { name });
  await tab("Two yeses").focus();
  const ring = () => page.evaluate(() => { const cs = getComputedStyle(document.activeElement!); return cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2; });
  expect(await ring()).toBe(true);
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(tab("A voicemail")).toBeFocused();
  await expect(tab("A voicemail")).toHaveAttribute("aria-selected", "true");
  expect(await ring()).toBe(true);
  await page.keyboard.press("End");
  await expect(tab("Before the data")).toBeFocused();
  await page.keyboard.press("ArrowRight"); // wraps
  await expect(tab("Two yeses")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tab("Before the data")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tab("Two yeses")).toBeFocused();
  // Tab leaves the list for the open panel: one stop for the whole list.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tabpanel")).toBeFocused();
});

test("a question opens and closes by Enter, with a ring and a turning arrow", async ({ page }) => {
  await page.goto("/");
  await ready(page, "/");
  const box = page.locator("#faq details").first();
  const summary = box.locator("summary");
  await summary.scrollIntoViewIfNeeded();
  await summary.focus();
  const ring = await summary.evaluate((el) => { const cs = getComputedStyle(el); return cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2; });
  expect(ring).toBe(true);
  const turn = () => summary.locator("svg").evaluate((el) => getComputedStyle(el).transform);
  const closed = await turn();
  await page.keyboard.press("Enter");
  await expect(box).toHaveAttribute("open", "");
  await expect.poll(turn).not.toBe(closed);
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
