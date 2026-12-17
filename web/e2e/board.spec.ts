import { expect, test } from "@playwright/test";
import { REPLAY, campaignOf, heldName, ready, watchSnap } from "./world";

/** What the done card says once the booking row is written (the phase after it may add "Calling X to confirm…"). */
const BOOKED = /^Booked \w+ at \d{1,2}:\d\d:\d\d\s[ap]\.m\.(?: Calling \w+ to confirm…)?$/;

test("the filled Board comes from the stream, and a reload shows the same Board", async ({ page, request }) => {
  const id = await campaignOf(request, "filled");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible();
  await expect(page.locator("[data-frozen='true']")).toHaveText(/^Covered in\s*0:\d\d$/);
  // This Board is simulated, and says so in its own words.
  await expect(page.getByRole("region", { name: "Shift" }).getByText("Simulated run", { exact: true })).toBeVisible();
  await expect(page).toHaveTitle(/^Board · Mrs\. Alvarez, .* · Covered$/);
  const before = await page.locator("main").innerText();
  await page.reload();
  await ready(page, `/board/${id}`);
  expect(await page.locator("main").innerText()).toBe(before);
});

test("the escalated Board says it needs you, why, and that nobody was called", async ({ page, request }) => {
  const id = await campaignOf(request, "escalated");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  await expect(page.getByRole("region", { name: "Shift" }).getByText("Needs you: nobody can be called under your rules", { exact: true })).toBeVisible();
  const needs = page.getByRole("region", { name: "Needs you" });
  await expect(needs).toBeVisible();
  await expect(needs.getByText("Nobody can be called under your rules.", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Who Covered called" }).getByText("Nobody was called.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Why these people" }).getByText("Nobody can be called under your rules.")).toBeVisible();
});

test("the held Board offers the hold control, and an unknown id gets a designed page", async ({ page, request }) => {
  const id = await campaignOf(request, "holdStays");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const name = await heldName(page);
  await expect(page.getByRole("button", { name: `Hold to confirm ${name}` })).toBeVisible();
  await expect(page.locator("[data-frozen='false']")).toBeVisible(); // the timer is still running: nothing froze it
  // A yes is waiting on the scheduler: Needs you holds the card, and the shift card says who it is waiting on.
  const needs = page.getByRole("region", { name: "Needs you" });
  await expect(needs.getByRole("button", { name: `Hold to confirm ${name}` })).toBeVisible();
  await expect(page.getByRole("region", { name: "Shift" }).getByText(`Waiting for you to confirm ${name}`, { exact: true })).toBeVisible();
  // The others who said yes lost to a hold, not a booking: nothing says the shift is taken (review I1).
  const main = await page.locator("main").innerText();
  expect(main).not.toMatch(/took it first|shift is taken/);

  await page.goto("/board/cmp_nobody");
  await expect(page.getByRole("heading", { level: 1, name: "We can't find this call-out" })).toBeVisible();
  await expect(page).toHaveTitle("Board · Covered");
});

test("a booking made in one tab reaches another tab's Board over the stream, and its first FILLED paint carries the Snap, once", async ({ page, context, request }) => {
  const id = await campaignOf(request, "holdPointer");
  await watchSnap(page);
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  await expect(page.locator("[data-snap]")).toHaveAttribute("data-snap", "off");
  const other = await context.newPage();
  await other.goto(`/board/${id}`);
  await ready(other, `/board/${id}`);

  const name = await heldName(other);
  const hold = other.getByRole("button", { name: `Hold to confirm ${name}` });
  await hold.hover();
  await other.mouse.down();
  await expect(other.locator("[data-phase='holding']")).toBeVisible();
  await other.waitForTimeout(800);
  await other.mouse.up();
  const done = other.locator("section[data-phase] [role='status']");
  await expect(done).toHaveText(BOOKED);
  await expect(done).toContainText(`Booked ${name} at`);

  // The watching tab never reloaded: the receipt arrived as stream deltas.
  await expect(page.getByRole("heading", { name: new RegExp(`^Booked: ${name} for `) })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Hold to confirm / })).toHaveCount(0);
  await expect(page.locator("[data-frozen='true']")).toHaveText(/^Covered in\s*\d+:\d\d$/);

  // The first frame painted with the receipt already had data-snap="on" (not a frame later), and it ran 1200 ms, once.
  await expect.poll(() => page.evaluate(() => window.__snap.firstFilledPaint)).not.toBeNull();
  expect(await page.evaluate(() => window.__snap.firstFilledPaint)).toBe("on");
  await expect(page.locator("[data-snap]")).toHaveAttribute("data-snap", "off", { timeout: 3000 });
  await page.waitForTimeout(400);
  const { onAt, offAt } = await page.evaluate(() => window.__snap);
  expect(onAt).toHaveLength(1);
  const ran = offAt.find((t) => t > onAt[0]!)! - onAt[0]!;
  expect(ran).toBeGreaterThan(1100);
  expect(ran).toBeLessThan(1400);
});

test("on a 390 px phone the header is one line, the staff sign-in included (review Minor c)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The Board pages carry the staff chip in the header (the landing has none).
  await page.goto(REPLAY);
  await ready(page, REPLAY);
  const signIn = page.getByRole("banner").getByRole("link", { name: "Staff sign-in" });
  await expect(signIn).toBeVisible();
  const [brand, link] = await Promise.all([page.getByRole("link", { name: "Covered, home" }).boundingBox(), signIn.boundingBox()]);
  // One line: the sign-in link sits beside the brand, not on a row below it.
  expect(Math.abs((link!.y + link!.height / 2) - (brand!.y + brand!.height / 2))).toBeLessThan(8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
