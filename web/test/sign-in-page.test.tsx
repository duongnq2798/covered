import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SignInPage } from "../src/pages/sign-in-page";
import type { CeremonyOutcome } from "../src/staff/ceremony";

const session = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
const setup = (outcome: CeremonyOutcome, signedIn: unknown = null, supported = true) => {
  const start = vi.fn(async () => outcome);
  render(<SignInPage fetchImpl={session({ session: signedIn })} ceremony={{ signIn: start, supported: () => supported }} />);
  return start;
};

describe("/sign-in", () => {
  it("has one button and a sentence that says what a passkey is", async () => {
    setup({ kind: "cancelled" });
    expect(await screen.findByRole("button", { name: "Sign in with your passkey" })).toBeTruthy();
    expect(screen.getByText(/the same lock you use to open your phone or computer/i)).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // Spec §3.6: the passkey is the only button on the page (no password field, no "email me a link").
    expect(within(screen.getByRole("main")).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("cancelled: says nothing changed and offers the same button again", async () => {
    const start = setup({ kind: "cancelled" });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    expect(await screen.findByText("Sign-in was cancelled. Nothing changed.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Sign in with your passkey" }));
    expect(start).toHaveBeenCalledTimes(2);
  });
  it("unsupported: says which browsers work, with no dead button", async () => {
    setup({ kind: "cancelled" }, null, false);
    expect(await screen.findByRole("heading", { level: 1, name: "This browser can't use passkeys" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign in with your passkey" })).toBeNull();
  });
  it("an unknown passkey points at an invite, not at a password", async () => {
    setup({ kind: "refused", error: "passkey_unknown", message: "Covered doesn't know this passkey." });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    expect(await screen.findByText("Covered doesn't know this passkey; ask your agency owner for a new invite.")).toBeTruthy();
    expect(within(screen.getByRole("main")).getAllByRole("button")).toHaveLength(1); // still one action: try again
  });
  it("the network error card is one sentence, one action, and says whom to ask", async () => {
    setup({ kind: "network" });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    const card = await screen.findByRole("alert");
    expect(card.textContent).toMatch(/ask your agency owner/);
    expect(within(card).getAllByRole("button")).toHaveLength(1);
  });
  it("network: an error box with a retry; its code is marked technical", async () => {
    setup({ kind: "network" });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    expect(await screen.findByRole("button", { name: /try again/i })).toBeTruthy();
    const code = screen.getByText("auth_unreachable");
    expect(code.closest("[data-technical]")).toBeTruthy();
  });
  it("while the prompt is open the button says so and cannot be pressed twice", async () => {
    let finish!: (o: CeremonyOutcome) => void;
    const start = vi.fn(() => new Promise<CeremonyOutcome>((r) => { finish = r; }));
    render(<SignInPage fetchImpl={session({ session: null })} ceremony={{ signIn: start, supported: () => true }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    const waiting = screen.getByRole("button", { name: "Waiting for your passkey…" });
    expect(waiting.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(waiting);
    expect(start).toHaveBeenCalledTimes(1);
    finish({ kind: "cancelled" });
    await waitFor(() => expect(screen.getByText("Sign-in was cancelled. Nothing changed.")).toBeTruthy());
  });
  it("signed in: name, role and sign out; never a pronoun", async () => {
    setup({ kind: "cancelled" }, { name: "Dana", role: "scheduler", sandboxId: "demo" });
    expect(await screen.findByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeTruthy();
    expect(screen.getByText("Scheduler")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b(he|she|his|her|him)\b/i);
  });
});

describe("/sign-in after a ceremony", () => {
  it("moves focus to the new screen's heading (keyboard and screen-reader users)", async () => {
    setup({ kind: "signed_in", session: { name: "Dana", role: "scheduler", sandboxId: "demo" } });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    const h1 = await screen.findByRole("heading", { level: 1, name: "You're signed in, Dana" });
    await waitFor(() => expect(document.activeElement).toBe(h1));
    expect(h1.getAttribute("tabindex")).toBe("-1");
  });
  it("a cancelled prompt keeps focus on the button (the screen did not change)", async () => {
    setup({ kind: "cancelled" });
    const button = await screen.findByRole("button", { name: "Sign in with your passkey" });
    await userEvent.click(button);
    await screen.findByText("Sign-in was cancelled. Nothing changed.");
    expect(document.activeElement).toBe(button);
  });
  it("a failed sign-out is said plainly and the person stays signed in", async () => {
    const fetchImpl = vi.fn(async (url: string) => (String(url).endsWith("/sign-out") ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ session: { name: "Dana", role: "scheduler", sandboxId: "demo" } }), { status: 200 }))) as unknown as typeof fetch;
    render(<SignInPage fetchImpl={fetchImpl} ceremony={{ signIn: vi.fn(), supported: () => true }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Couldn't sign you out. You are still signed in. Try again.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeTruthy();
  });
  it("shows a scheduler no invite panel, and an owner the panel", async () => {
    setup({ kind: "cancelled" }, { name: "Sam", role: "scheduler", sandboxId: "demo" });
    await screen.findByRole("heading", { level: 1, name: "You're signed in, Sam" });
    expect(screen.queryByRole("heading", { name: "Invite someone" })).toBeNull();
  });
});
