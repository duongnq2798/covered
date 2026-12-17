import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { campaignOf, heldName, ready } from "./world";

const BOOKED = /^Booked \w+ at \d{1,2}:\d\d:\d\d\s[ap]\.m\.(?: Calling \w+ to confirm…)?$/;

test("a plain click and a short press book nothing", async ({ page, request }) => {
  const id = await campaignOf(request, "holdStays");
  const approvals: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/approve")) approvals.push(r.url()); });
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const hold = page.getByRole("button", { name: /^Hold to confirm / });

  await hold.click();
  await hold.hover();
  await page.mouse.down();
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect(page.getByText("Hold a little longer to confirm.")).toBeVisible();
  await page.waitForTimeout(700); // longer than the whole hold: a late timer would book now
  expect(approvals).toEqual([]);
  const board = await (await request.get(`/api/campaigns/${id}`)).json();
  expect(board.status).toBe("PENDING_APPROVAL");
});

test("Enter confirms at once, and done shows the booking in words, with its time", async ({ page, request }) => {
  const id = await campaignOf(request, "holdEnter");
  const bodies: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/approve")) bodies.push(r.postData() ?? ""); });
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const name = await heldName(page);
  const hold = page.getByRole("button", { name: `Hold to confirm ${name}` });
  await hold.focus();
  await page.keyboard.press("Enter");
  const status = page.locator("section[data-phase] [role='status']");
  await expect(status).toHaveText(BOOKED);
  await expect(status).toContainText(`Booked ${name} at`);
  await expect(page.getByRole("heading", { name: new RegExp(`^Booked: ${name} for `) })).toBeVisible();
  // The approval names the call the scheduler saw (a hold that changed is refused, never booked for someone else).
  expect(bodies).toHaveLength(1);
  expect(JSON.parse(bodies[0]!)).toEqual({ attemptId: expect.stringMatching(/^att_/) });
  const board = await (await request.get(`/api/campaigns/${id}`)).json();
  expect(board.status).toBe("FILLED");
  // The booked state is axe-clean too (the receipt, the done card).
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("[data-snap]")).toHaveAttribute("data-snap", "off", { timeout: 3000 }); // axe reads the settled card, not the Snap mid-dim
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
});

test("the hold control is in the first viewport on a 390 x 844 phone", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const id = await campaignOf(request, "holdStays");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const box = await page.getByRole("button", { name: /^Hold to confirm / }).boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  // Comfortably tappable: no smaller than the 44 px touch target.
  expect(box!.height).toBeGreaterThanOrEqual(44);
});
