import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { OwnerPanel } from "../src/pages/owner-panel";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const STAFF = { staff: [{ id: "s1", name: "Dana", role: "owner", passkeys: 1, createdAt: "2026-12-10T10:00:00Z" }, { id: "s2", name: "Sam", role: "scheduler", passkeys: 2, createdAt: "2026-12-10T10:00:00Z" }] };
const routed = (staff: () => Response | Promise<Response>, invites?: () => Response) =>
  vi.fn(async (url: string) => (String(url).endsWith("/api/auth/staff") ? staff() : invites ? invites() : json(500, {}))) as unknown as typeof fetch;

describe("OwnerPanel", () => {
  it("lists the people and makes an invite link, shown in a read-only field (not in the live region)", async () => {
    const link = `http://localhost/invite/${"a".repeat(43)}`;
    render(<OwnerPanel fetchImpl={routed(() => json(200, STAFF), () => json(200, { url: link, expiresAt: "2026-12-11T10:00:00Z" }))} />);
    expect((await screen.findAllByText("Sam")).length).toBeGreaterThan(0);
    expect(screen.getByText("Scheduler · 2 passkeys")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("First name"), "Lee");
    await userEvent.click(screen.getByRole("button", { name: "Make an invite link" }));
    const field = (await screen.findByLabelText("Invite link")) as HTMLInputElement;
    expect(field.readOnly).toBe(true);
    expect(field.value).toBe(link);
    expect(document.querySelector("[data-technical]")).toBeNull();
    expect(screen.getByRole("status").textContent).not.toContain(link);
  });
  it("401: tells the parent the person is signed out, and shows no list", async () => {
    const onSignedOut = vi.fn();
    render(<OwnerPanel fetchImpl={routed(() => json(401, { error: "sign_in_required", message: "x" }))} onSignedOut={onSignedOut} />);
    await waitFor(() => expect(onSignedOut).toHaveBeenCalled());
    expect(screen.queryByText("People who can sign in")).toBeNull();
  });
  it.each([["a 500", () => json(500, { error: "bad_request", message: "x" })], ["a network drop", () => { throw new TypeError("offline"); }], ["a malformed body", () => json(200, { nope: true })]])(
    "%s: a plain error with a retry, never an empty list that looks real", async (_n, answer) => {
      const fetchImpl = routed(answer as () => Response);
      render(<OwnerPanel fetchImpl={fetchImpl} />);
      expect(await screen.findByText("Couldn't load the list. Try again.")).toBeTruthy();
      expect(screen.queryByRole("list")).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1);
    },
  );
  it("a refused invite shows the server's message", async () => {
    render(<OwnerPanel fetchImpl={routed(() => json(200, STAFF), () => json(403, { error: "owner_only", message: "Only an owner can invite." }))} />);
    await screen.findAllByText("Sam");
    await userEvent.type(screen.getByLabelText("First name"), "Lee");
    await userEvent.click(screen.getByRole("button", { name: "Make an invite link" }));
    expect(await screen.findByText("Only an owner can invite.")).toBeTruthy();
  });
});
