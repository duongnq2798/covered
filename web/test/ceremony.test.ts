import { describe, expect, it, vi } from "vitest";
import { enroll, signIn, type CeremonyDeps } from "../src/staff/ceremony";

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const err = (name: string, code?: string) => Object.assign(new Error(name), { name, code });
function deps(o: Partial<CeremonyDeps> & { responses?: Response[] } = {}): CeremonyDeps {
  const queue = [...(o.responses ?? [ok({ ceremonyId: "c".repeat(43), options: { challenge: "x" } }), ok({ session: { name: "Dana", role: "owner", sandboxId: "demo" } })])];
  return {
    fetch: o.fetch ?? (vi.fn(async () => queue.shift()!) as unknown as typeof fetch),
    supports: o.supports ?? (() => true),
    startRegistration: o.startRegistration ?? (vi.fn(async () => ({ id: "k" })) as never),
    startAuthentication: o.startAuthentication ?? (vi.fn(async () => ({ id: "k" })) as never),
  };
}

describe("passkey ceremonies (Review Focus 3)", () => {
  it("signs in", async () => {
    expect(await signIn(deps())).toEqual({ kind: "signed_in", session: { name: "Dana", role: "owner", sandboxId: "demo" } });
  });
  it("enrols with an invite", async () => {
    expect(await enroll("t".repeat(43), deps())).toEqual({ kind: "signed_in", session: { name: "Dana", role: "owner", sandboxId: "demo" } });
  });
  it("says unsupported before asking the server anything", async () => {
    const d = deps({ supports: () => false });
    expect(await signIn(d)).toEqual({ kind: "unsupported" });
    expect(d.fetch).not.toHaveBeenCalled();
  });
  it("a cancelled or timed-out prompt is 'cancelled', never an error", async () => {
    expect(await signIn(deps({ startAuthentication: vi.fn(async () => { throw err("NotAllowedError", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"); }) as never }))).toEqual({ kind: "cancelled" });
    expect(await signIn(deps({ startAuthentication: vi.fn(async () => { throw err("AbortError", "ERROR_CEREMONY_ABORTED"); }) as never }))).toEqual({ kind: "cancelled" });
  });
  it("knows a passkey already on this device", async () => {
    const d = deps({ startRegistration: vi.fn(async () => { throw err("InvalidStateError", "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"); }) as never });
    expect(await enroll("t".repeat(43), d)).toEqual({ kind: "already_registered" });
  });
  it("passes the server's refusal through with its code", async () => {
    const d = deps({ responses: [ok({ error: "invite_used", message: "This invite link has already been used." }, 410)] });
    expect(await enroll("t".repeat(43), d)).toEqual({ kind: "refused", error: "invite_used", message: "This invite link has already been used." });
  });
  it("a network drop at either step is 'network'", async () => {
    expect(await signIn(deps({ fetch: vi.fn(async () => { throw new TypeError("Failed to fetch"); }) as never }))).toEqual({ kind: "network" });
    const halfway = deps({ responses: [ok({ ceremonyId: "c".repeat(43), options: {} })] });
    (halfway.fetch as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => ok({ ceremonyId: "c".repeat(43), options: {} })).mockImplementationOnce(async () => { throw new TypeError("offline"); });
    expect(await signIn(halfway)).toEqual({ kind: "network" });
  });
  it("an answer that is not the documented shape is 'network', never a crash", async () => {
    expect(await signIn(deps({ responses: [new Response("<html>", { status: 502 })] }))).toEqual({ kind: "network" });
  });
});
