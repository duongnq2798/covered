import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { InvitePage } from "../src/pages/invite-page";
import type { CeremonyOutcome } from "../src/staff/ceremony";

const TOKEN = "t".repeat(43);
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const show = (fetchImpl: typeof fetch, outcome: CeremonyOutcome = { kind: "signed_in", session: { name: "Dana", role: "owner", sandboxId: "demo" } }) =>
  render(<InvitePage token={TOKEN} fetchImpl={fetchImpl} ceremony={{ enroll: vi.fn(async () => outcome), supported: () => true }} />);

describe("/invite/:token (Review Focus 2)", () => {
  it("welcomes the person by name and makes the passkey", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: null }));
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome, Dana" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Create your passkey" }));
    expect(await screen.findByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeTruthy();
  });
  it.each([
    [410, "invite_expired", "This invite link has expired"],
    [410, "invite_used", "This invite link has already been used"],
    [404, "invite_unknown", "This invite link isn't one Covered made"],
  ])("%d %s has its own designed page", async (status, error, title) => {
    show(answer(status, { error, message: "x" }));
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeTruthy();
    // Spec §3.6: one sentence, one action, whom to ask.
    const card = screen.getByRole("heading", { level: 1 }).closest("[data-card]")!;
    expect(within(card as HTMLElement).getByText("Ask your agency owner for a new invite.")).toBeTruthy();
    expect(card.querySelectorAll("a, button")).toHaveLength(1);
  });
  it("is a single card: who invited, three ticks, one button, the small print (spec §3.6)", async () => {
    show(answer(200, { name: "Sam", role: "scheduler", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: "Dana" }));
    const h1 = await screen.findByRole("heading", { level: 1, name: "Welcome, Sam" });
    const card = h1.closest("[data-card]") as HTMLElement;
    expect(within(card).getByText(/Dana/).closest("p")!.textContent).toBe("Dana invited you to Covered");
    const ticks = within(card).getByRole("list", { name: "Before you start" });
    expect(within(ticks).getAllByRole("listitem")).toHaveLength(3);
    expect(ticks.querySelectorAll("svg[data-glyph='check']")).toHaveLength(3);
    expect(ticks.textContent).toMatch(/Nothing is sent to your phone/);
    expect(ticks.textContent).toMatch(/confirm bookings\.$/); // a scheduler is not told they can invite
    expect(within(card).getAllByRole("button")).toHaveLength(1);
    expect(within(card).getByText(/^Works once, expires \d{1,2}:\d\d\s[ap]\.m\.$/)).toBeTruthy();
  });
  it("a CLI invite with no inviter names the agency instead", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: null }));
    expect(await screen.findByText("Your agency invited you to Covered")).toBeTruthy();
    expect(screen.getByText(/invite your staff\.$/)).toBeTruthy();
  });
  it("a second tab that loses the race shows 'already used', not an error", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: null }), { kind: "refused", error: "invite_used", message: "This invite link has already been used." });
    await userEvent.click(await screen.findByRole("button", { name: "Create your passkey" }));
    expect(await screen.findByRole("heading", { level: 1, name: "This invite link has already been used" })).toBeTruthy();
  });
  it("a refused recovery invite (410 invite_expired) reads as an expired invite", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: true, invitedBy: "Dana" }), { kind: "refused", error: "invite_expired", message: "x" });
    await userEvent.click(await screen.findByRole("button", { name: "Create your passkey" }));
    expect(await screen.findByRole("heading", { level: 1, name: "This invite link has expired" })).toBeTruthy();
  });
  it("a passkey already on this device says sign in instead", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: true, invitedBy: "Dana" }), { kind: "already_registered" });
    await userEvent.click(await screen.findByRole("button", { name: "Create your passkey" }));
    expect(await screen.findByRole("link", { name: "Sign in with your passkey" })).toBeTruthy();
  });
  it("the unreachable error box keeps its code visible inside a technical element", async () => {
    show(vi.fn(async () => { throw new TypeError("offline"); }) as unknown as typeof fetch);
    const code = await screen.findByText("invite_unreachable");
    expect(code.closest("[data-technical]")).toBeTruthy();
  });
});

describe("/invite/:token after a ceremony", () => {
  const open = { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: null };
  it("moves focus to the new heading when the passkey is made, and drops the used token from the address bar", async () => {
    window.history.replaceState(null, "", `/invite/${TOKEN}`);
    show(answer(200, open));
    await userEvent.click(await screen.findByRole("button", { name: "Create your passkey" }));
    const h1 = await screen.findByRole("heading", { level: 1, name: "You're signed in, Dana" });
    await vi.waitFor(() => expect(document.activeElement).toBe(h1));
    expect(window.location.pathname).toBe("/sign-in");
    expect(window.location.href).not.toContain(TOKEN);
  });
  it("moves focus to the heading when the link turns out to be used", async () => {
    show(answer(200, open), { kind: "refused", error: "invite_used", message: "x" });
    await userEvent.click(await screen.findByRole("button", { name: "Create your passkey" }));
    const h1 = await screen.findByRole("heading", { level: 1, name: "This invite link has already been used" });
    await vi.waitFor(() => expect(document.activeElement).toBe(h1));
  });
  it("a browser that cannot use passkeys says so", async () => {
    render(<InvitePage token={TOKEN} fetchImpl={answer(200, open)} ceremony={{ enroll: vi.fn(), supported: () => false }} />);
    expect(await screen.findByRole("heading", { level: 1, name: "This browser can't use passkeys" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create your passkey" })).toBeNull();
  });
  it("keeps the used token in the address bar when the passkey was not made", async () => {
    window.history.replaceState(null, "", `/invite/${TOKEN}`);
    show(answer(200, open), { kind: "cancelled" });
    await userEvent.click(await screen.findByRole("button", { name: "Create your passkey" }));
    await screen.findByText(/Cancelled/);
    expect(window.location.pathname).toBe(`/invite/${TOKEN}`);
  });
});
