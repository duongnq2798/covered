import { expect, test, type Page } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test("the landing reads whole without JavaScript", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Call in sick. Go back to bed." })).toBeVisible();
  await expect(page.getByText("Simulated run", { exact: false }).first()).toBeVisible();
  for (const n of ["01 Hears", "02 Chooses", "03 Calls", "04 Books and tells"]) await expect(page.getByText(n, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  // The proof band's number (the page-wide proof line also carries data-proof, so the band is named).
  await expect(page.locator("#proof [data-proof]")).toHaveText("Covered in 18 seconds");
  await expect(page.getByText("Built on Twilio ConversationRelay", { exact: false })).toBeVisible();
  // The recorded run is in the HTML: the replay is a page of its own, the landing already has every event.
  await expect(page.getByText("Booked Minh for Mrs. Alvarez.").first()).toBeAttached();
  // Without JavaScript the run stays on its first frame, and the list says so instead of claiming every event.
  await expect(page.getByText(/^Events so far · \d+ of \d+$/)).toBeVisible();
});

/**
 * The words a page's <noscript> holds, read from the HTML the server sends. Playwright turns scripts off by emulation, and
 * Chromium still parses <noscript> as raw text then, so the line cannot be checked as visible here; a browser with
 * JavaScript off shows it.
 */
async function noscriptLines(page: Page, path: string): Promise<string[]> {
  const html = await (await page.request.get(path)).text();
  return [...html.matchAll(/<noscript>(.*?)<\/noscript>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").trim());
}

// Lighthouse: these two painted only after their code ran (LCP ~2.0 s). Their first frame is now in the HTML.
test("/status shows its heading and its five rows without JavaScript, and no value it has not read", async ({ page }) => {
  await page.goto("/status");
  await expect(page).toHaveTitle("Status · Covered");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const term of ["Last real call", "Daily self-check", "Server reply time (median, 24 h)", "Spend today", "Version"]) await expect(page.getByText(term, { exact: true })).toBeVisible();
  await expect(page.getByText(/None yet|Not run yet|Not metered yet/)).toHaveCount(0);
  // It cannot ask the server without JavaScript, so it says that, in plain words, instead of loading forever.
  expect(await noscriptLines(page, "/status")).toEqual(["This page needs JavaScript to read the live status from the server. Turn JavaScript on, then reload."]);
});

test("the recorded run's replay shows its first second without JavaScript, labelled as simulated", async ({ page }) => {
  await page.goto("/campaigns/cmp_demo_run/replay");
  await expect(page).toHaveTitle("Replay · Simulated run · Covered");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Mrs. Alvarez");
  await expect(page.getByText("Simulated run", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("Updating live")).toHaveCount(0);
  expect(await noscriptLines(page, "/campaigns/cmp_demo_run/replay")).toEqual(["Playing the run needs JavaScript. Without it, this page shows the run's first second."]);
});
