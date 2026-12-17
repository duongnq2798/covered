import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { E2E_INVITES } from "../../scripts/e2e-invites";

// WebAuthn refuses an IP as relying party (ruling B12): these tests use http://localhost, mapped to the e2e server.
const port = Number(process.env.E2E_PORT ?? 4173);
test.use({ baseURL: `http://localhost:${port}`, launchOptions: { args: ["--host-resolver-rules=MAP localhost 127.0.0.1"] } });
test.describe.configure({ mode: "serial" });

async function authenticator(page: Page): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return { cdp, id: authenticatorId };
}

test("an invite makes a passkey, the chip shows the name, sign-out and sign-in work", async ({ page }) => {
  const { cdp, id } = await authenticator(page);
  await page.goto(`/invite/${E2E_INVITES.open}`);
  await expect(page.getByRole("heading", { level: 1, name: "Welcome, Dana" })).toBeVisible();
  await page.getByRole("button", { name: "Create your passkey" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeVisible();
  const cookie = (await page.context().cookies()).find((c) => c.name === "__Host-covered_staff");
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict", path: "/" });

  await page.goto("/status");
  await expect(page.getByRole("link", { name: "Signed in as Dana" })).toBeVisible();

  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in with your passkey" })).toBeVisible();

  await cdp.send("WebAuthn.setUserVerified", { authenticatorId: id, isUserVerified: false });
  await page.getByRole("button", { name: "Sign in with your passkey" }).click();
  await expect(page.getByText("Sign-in was cancelled. Nothing changed.")).toBeVisible();

  await cdp.send("WebAuthn.setUserVerified", { authenticatorId: id, isUserVerified: true });
  await page.getByRole("button", { name: "Sign in with your passkey" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeVisible();
});

test("the used invite cannot make a second passkey", async ({ page }) => {
  await authenticator(page);
  await page.goto(`/invite/${E2E_INVITES.open}`);
  await expect(page.getByRole("heading", { level: 1, name: "This invite link has already been used" })).toBeVisible();
});

for (const [which, title] of [["expired", "This invite link has expired"], ["used", "This invite link has already been used"]] as const) {
  test(`a ${which} invite has its own page`, async ({ page }) => {
    await page.goto(`/invite/${E2E_INVITES[which]}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  });
}

test("a browser without passkeys is told so, with no dead button", async ({ page }) => {
  await page.addInitScript(() => { delete (window as { PublicKeyCredential?: unknown }).PublicKeyCredential; });
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "This browser can't use passkeys" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with your passkey" })).toHaveCount(0);
});
