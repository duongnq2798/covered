import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// The e2e server (scripts/e2e-server.ts) runs Try it with fake telephony and a scripted model that books on a yes.
test("a judge books the shift, sees the Snap, and gets a receipt", async ({ page }) => {
  await page.goto("/try");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("Covered is calling", { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Answer" }).click();
  await expect(page.locator("[data-speaker='agent']").first()).toBeVisible();
  await page.getByRole("button", { name: "Yes, I can take it" }).click();
  // The Board's own covered marker: Minh's row turns "covered" only after accept_shift returned won.
  await expect(page.locator("li[data-state='covered']")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Text mode: no phone rang").first()).toBeVisible();
  await page.getByRole("link", { name: "See your receipt" }).click();
  await expect(page.getByText("Minh was booked.")).toBeVisible();
});

test("a judge who doesn't answer sees Covered move on", async ({ page }) => {
  test.setTimeout(60_000); // the ring runs its production 25 s
  await page.goto("/try");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("Covered is calling", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Missed call. Covered moved on to the next people.")).toBeVisible({ timeout: 40_000 });
});

test("a shared link can watch, not speak", async ({ page, browser }) => {
  await page.goto("/try");
  await page.getByRole("button", { name: "Start" }).click();
  await page.waitForURL(/\/try\/[A-Za-z0-9_-]{22}$/);
  const other = await browser.newContext();
  const visitor = await other.newPage();
  await visitor.goto(page.url());
  await expect(visitor.getByText("This run is someone else's. Start your own.")).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Answer" })).toHaveCount(0);
  await other.close();
});

// The e2e server has phone mode off (it needs a real Twilio setup: config.telephony === "twilio"), so the options answer is
// stubbed in the browser. No telephony is involved: the test only opens the form and never presses Start.
test("with phone mode on, the card offers Call my phone and its form is axe-clean", async ({ page }) => {
  await page.route("**/api/try/options", (route) => route.fulfill({ json: { phone: { countries: ["US", "CA"] } } }));
  await page.goto("/try");
  await page.getByRole("radio", { name: "Call my phone" }).check();
  await expect(page.getByLabel("Access code")).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

// Call-in (2026-12-18): the judge calls Covered. The options answer is stubbed (the e2e server has phone mode off) with a
// fictional 555 number; nothing is dialed, and the page has nothing to start.
for (const width of [390, 768, 1440]) {
  test(`with call-in on, the card shows the number to call and the steps, fits and is axe-clean at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/try/options", (route) => route.fulfill({ json: { phone: null, callIn: { number: "+12015550123", display: "+1 (201) 555-0123" } } }));
    await page.goto("/try");
    await page.getByRole("radio", { name: "Call Covered" }).check();
    const link = page.getByRole("link", { name: "+1 (201) 555-0123" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "tel:+12015550123");
    await expect(page.getByRole("list", { name: "What happens on the call" }).getByRole("listitem")).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Start" })).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Call my phone" })).toHaveCount(0);
    // Nothing scrolls sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
}

test("with phone mode off (the server's own answer), the card shows Start and no 'Call my phone' choice", async ({ page }) => {
  const options = page.waitForResponse((r) => r.url().endsWith("/api/try/options"));
  await page.goto("/try");
  await options;
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Call my phone" })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Call Covered" })).toHaveCount(0);
});
