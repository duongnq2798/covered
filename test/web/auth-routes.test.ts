import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@simplewebauthn/server", async (orig) => ({
  ...(await orig<typeof import("@simplewebauthn/server")>()),
  verifyRegistrationResponse: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
}));
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { Db } from "../../src/domain/db.js";
import { StaffStore, type Staff } from "../../src/staff/store.js";
import { newUserHandle } from "../../src/staff/tokens.js";
import { PasskeyStaffAuth, SESSION_COOKIE } from "../../src/web/passkey-auth.js";
import { pino } from "pino";
import type { Logger } from "../../src/observability/log.js";
import { rig } from "./rig.js";

const RP = { id: "localhost", name: "Covered", origin: "http://localhost:4173" };
const JSON_POST = { "content-type": "application/json", origin: "http://localhost:4173", host: "localhost:4173" };
const fakeResponse = (id: string) => ({ id, rawId: id, type: "public-key", response: {}, clientExtensionResults: {} });
const registered = (id: string) => ({
  verified: true,
  registrationInfo: { credential: { id, publicKey: new Uint8Array([9]), counter: 0, transports: ["internal"] }, credentialDeviceType: "multiDevice", credentialBackedUp: true },
});
const key = (id: string) => ({ id, publicKey: new Uint8Array([1]), counter: 0, transports: [], deviceType: "multiDevice" as const, backedUp: true });

async function setup(o: { now?: () => Date; log?: Logger } = {}) {
  let store!: StaffStore;
  let auth!: PasskeyStaffAuth;
  const r = await rig({
    webRoot: null,
    depsFor: (db) => {
      store = new StaffStore(db, "s".repeat(32));
      auth = new PasskeyStaffAuth(store, o.now);
      return { staffAuth: auth, passkeys: { store, auth, rp: RP, now: o.now }, ...(o.log ? { log: o.log } : {}) };
    },
  });
  /** Enrols a person straight through the store (no ceremony) at `at`. */
  const person = (name: string, role: Staff["role"], at = new Date(), sandboxId = "demo"): Staff => {
    const inv = store.lookupInvite(store.createInvite({ sandboxId, name, role, now: at }).token, at);
    if (inv.kind !== "open") throw new Error("invite not open");
    return store.enroll({ invite: inv.invite, userHandle: newUserHandle(), passkey: key(`k-${name}`), now: at })!;
  };
  const as = (staff: Staff) => ({ ...JSON_POST, cookie: `${SESSION_COOKIE}=${store.createSession(staff, new Date())}` });
  return { ...r, store, auth, person, as };
}
/** A second, empty agency in the same database (the seed's caregivers cannot be seeded twice). */
const addAgency = (db: Db, id: string) => db.prepare("INSERT INTO sandboxes (id, kind, created_at) VALUES (?, 'agency', ?)").run(id, new Date().toISOString());
const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"] ?? "").split(";")[0]!;

beforeEach(() => {
  vi.mocked(verifyRegistrationResponse).mockReset();
  vi.mocked(verifyAuthenticationResponse).mockReset();
});

describe("invite lookup", () => {
  it("answers open, expired, used and unknown with their own codes", async () => {
    const { app, store } = await setup();
    const open = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const old = store.createInvite({ sandboxId: "demo", name: "Old", role: "owner", now: new Date(Date.now() - 25 * 3_600_000) }).token;
    const res = await app.inject({ url: `/api/auth/invite/${open}` });
    expect(res.json()).toMatchObject({ name: "Dana", role: "owner", recovery: false, invitedBy: null });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect((await app.inject({ url: `/api/auth/invite/${old}` })).statusCode).toBe(410);
    expect((await app.inject({ url: `/api/auth/invite/${old}` })).json().error).toBe("invite_expired");
    expect((await app.inject({ url: `/api/auth/invite/${"x".repeat(43)}` })).statusCode).toBe(404);
    expect((await app.inject({ url: "/api/auth/invite/short" })).statusCode).toBe(404);
  });
});

describe("enrolment", () => {
  it("creates the person, signs them in with a strict cookie, and uses the invite", async () => {
    const { app, store } = await setup();
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const start = await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } });
    expect(start.statusCode).toBe(200);
    const { ceremonyId, options } = start.json();
    expect(options.rp).toEqual({ id: "localhost", name: "Covered" });
    expect(options.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce(registered("cred-1") as never);
    const done = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toEqual({ session: { name: "Dana", role: "owner", sandboxId: "demo" } });
    expect(String(done.headers["set-cookie"])).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Strict$`));
    expect(vi.mocked(verifyRegistrationResponse).mock.calls[0]![0]).toMatchObject({ expectedChallenge: options.challenge, expectedOrigin: RP.origin, expectedRPID: RP.id, requireUserVerification: true });
    const session = await app.inject({ url: "/api/auth/session", headers: { cookie: cookieOf(done) } });
    expect(session.json().session.name).toBe("Dana");
    expect(session.headers["cache-control"]).toBe("no-store");
    expect(store.lookupInvite(token, new Date()).kind).toBe("used");
  });

  it("two tabs racing one invite: one passkey, one 410 invite_used (Review Focus 2)", async () => {
    const { app, store } = await setup();
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const a = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    const b = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce(registered("cred-a") as never).mockResolvedValueOnce(registered("cred-b") as never);
    const [ra, rb] = await Promise.all([
      app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId: a.ceremonyId, response: fakeResponse("cred-a") } }),
      app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId: b.ceremonyId, response: fakeResponse("cred-b") } }),
    ]);
    expect([ra.statusCode, rb.statusCode].sort()).toEqual([200, 410]);
    expect([ra, rb].find((r) => r.statusCode === 410)!.json().error).toBe("invite_used");
    expect([ra, rb].find((r) => r.statusCode === 410)!.headers["set-cookie"]).toBeUndefined();
    expect([store.passkeyById("cred-a"), store.passkeyById("cred-b")].filter(Boolean)).toHaveLength(1);
  });

  it("a ceremony id works once, and a failed verification signs nobody in", async () => {
    const { app, store } = await setup();
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const { ceremonyId } = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce({ verified: false } as never);
    const bad = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("x") } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe("passkey_rejected");
    expect(bad.headers["set-cookie"]).toBeUndefined();
    const again = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("x") } });
    expect(again.json().error).toBe("ceremony_expired");
    expect(store.lookupInvite(token, new Date()).kind).toBe("open"); // a failed attempt does not burn the invite
  });

  it("a thrown verification (malformed response) is a 400, never a 500", async () => {
    const { app, store } = await setup();
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const { ceremonyId } = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    vi.mocked(verifyRegistrationResponse).mockRejectedValueOnce(new Error("Unexpected attestation"));
    const res = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("x") } });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).not.toMatch(/attestation/i);
  });

  it("a ceremony expires after five minutes, and a sign-in ceremony cannot finish an enrolment", async () => {
    let now = new Date("2026-12-10T10:00:00Z");
    const { app, store } = await setup({ now: () => now });
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now }).token;
    const reg = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    const signIn = (await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: JSON_POST, payload: {} })).json();
    vi.mocked(verifyRegistrationResponse).mockResolvedValue(registered("cred-1") as never);
    const crossed = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId: signIn.ceremonyId, response: fakeResponse("cred-1") } });
    expect(crossed.json().error).toBe("ceremony_expired");
    now = new Date(now.getTime() + 5 * 60_000);
    const late = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId: reg.ceremonyId, response: fakeResponse("cred-1") } });
    expect(late.json().error).toBe("ceremony_expired");
    expect(verifyRegistrationResponse).not.toHaveBeenCalled();
    expect(store.passkeyById("cred-1")).toBeNull();
  });

  it("a recovery invite adds a passkey to the same person, under the same user handle", async () => {
    const { app, store, person } = await setup();
    const sam = person("Sam", "scheduler");
    const token = store.createInvite({ sandboxId: "demo", name: "Sam", role: "scheduler", staffId: sam.id, now: new Date() }).token;
    expect((await app.inject({ url: `/api/auth/invite/${token}` })).json()).toMatchObject({ name: "Sam", recovery: true });
    const { ceremonyId, options } = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    expect(options.user.id).toBe(sam.webauthnUserId);
    expect(options.excludeCredentials.map((c: { id: string }) => c.id)).toEqual(["k-Sam"]);
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce(registered("cred-new") as never);
    const done = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-new") } });
    expect(done.statusCode).toBe(200);
    expect(store.passkeyById("cred-new")!.staffId).toBe(sam.id);
    expect(store.listStaff("demo")).toHaveLength(1);
  });

  it("a recovery invite for a disabled person is refused at the start and at the finish, and adds nothing", async () => {
    const { app, db, store, person } = await setup();
    const sam = person("Sam", "scheduler");
    const token = store.createInvite({ sandboxId: "demo", name: "Sam", role: "scheduler", staffId: sam.id, now: new Date() }).token;
    const { ceremonyId } = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(new Date().toISOString(), sam.id);
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce(registered("cred-new") as never);
    const done = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-new") } });
    expect(done.statusCode).toBe(410);
    expect(done.json().error).toBe("invite_expired");
    expect(done.headers["set-cookie"]).toBeUndefined();
    expect(store.passkeyById("cred-new")).toBeNull();
    const restart = await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } });
    expect(restart.statusCode).toBe(410);
    expect((await app.inject({ url: `/api/auth/invite/${token}` })).statusCode).toBe(410);
  });
});

describe("sign-in and sign-out", () => {
  async function enrolled() {
    const s = await setup();
    const token = s.store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const { ceremonyId } = (await s.app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce(registered("cred-1") as never);
    await s.app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
    return s;
  }
  const startSignIn = async (app: Awaited<ReturnType<typeof setup>>["app"]) =>
    (await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: JSON_POST, payload: {} })).json();

  it("signs in with a known passkey and stores the new counter", async () => {
    const { app, store } = await enrolled();
    const { ceremonyId, options } = await startSignIn(app);
    expect(options.userVerification).toBe("required");
    expect(options.allowCredentials ?? []).toEqual([]); // discoverable: the browser offers the passkey, nobody types a name
    vi.mocked(verifyAuthenticationResponse).mockResolvedValueOnce({ verified: true, authenticationInfo: { newCounter: 7 } } as never);
    const res = await app.inject({ method: "POST", url: "/api/auth/sign-in/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
    expect(res.statusCode).toBe(200);
    expect(vi.mocked(verifyAuthenticationResponse).mock.calls[0]![0]).toMatchObject({
      expectedChallenge: options.challenge, expectedOrigin: RP.origin, expectedRPID: RP.id, requireUserVerification: true, credential: { id: "cred-1", counter: 0 },
    });
    expect(store.passkeyById("cred-1")!.counter).toBe(7);
    const out = await app.inject({ method: "POST", url: "/api/auth/sign-out", headers: { ...JSON_POST, cookie: cookieOf(res) }, payload: {} });
    expect(String(out.headers["set-cookie"])).toMatch(/Max-Age=0/);
    expect((await app.inject({ url: "/api/auth/session", headers: { cookie: cookieOf(res) } })).json().session).toBeNull();
  });

  it("an unknown passkey is passkey_unknown (the screen offers an invite), not a crash", async () => {
    const { app } = await enrolled();
    const { ceremonyId } = await startSignIn(app);
    const res = await app.inject({ method: "POST", url: "/api/auth/sign-in/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("nobody") } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("passkey_unknown");
  });

  it("a disabled person's passkey is passkey_unknown, and the signature is never checked", async () => {
    const { app, db, store } = await enrolled();
    db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(new Date().toISOString(), store.passkeyById("cred-1")!.staffId);
    const { ceremonyId } = await startSignIn(app);
    const res = await app.inject({ method: "POST", url: "/api/auth/sign-in/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
    expect(res.json().error).toBe("passkey_unknown");
    expect(verifyAuthenticationResponse).not.toHaveBeenCalled();
  });

  it("a signature that does not verify, or throws, is passkey_rejected: no cookie, counter unchanged", async () => {
    const { app, store } = await enrolled();
    vi.mocked(verifyAuthenticationResponse).mockResolvedValueOnce({ verified: false } as never).mockRejectedValueOnce(new Error("Response counter value 0 was lower than expected 3"));
    for (let i = 0; i < 2; i++) {
      const { ceremonyId } = await startSignIn(app);
      const res = await app.inject({ method: "POST", url: "/api/auth/sign-in/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe("passkey_rejected");
      expect(res.json().message).not.toMatch(/counter/i);
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
    expect(store.passkeyById("cred-1")!.counter).toBe(0);
  });

  it("refuses every POST from another site, and anything but JSON", async () => {
    const { app } = await setup();
    const cross = await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: { ...JSON_POST, origin: "https://evil.example", "sec-fetch-site": "cross-site" }, payload: {} });
    expect(cross.statusCode).toBe(403);
    expect(cross.json().error).toBe("forbidden");
    const form = await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: { ...JSON_POST, "content-type": "application/x-www-form-urlencoded" }, payload: "a=1" });
    expect(form.statusCode).toBe(415);
    const broken = await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: "{not json" });
    expect(broken.statusCode).toBe(400);
    expect(broken.json().error).toBe("bad_request");
  });
});

describe("owner tools", () => {
  it("only an owner can invite; the link is on this site and the name is checked", async () => {
    const { app, person, as } = await setup();
    const t = Date.now();
    const dana = person("Dana", "owner", new Date(t));
    const sam = person("Sam", "scheduler", new Date(t + 1));
    const ok = await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(dana), payload: { name: "Lee", role: "scheduler" } });
    expect(ok.statusCode).toBe(200);
    // The invite page names who invited (spec §3.6): Dana made this one.
    expect((await app.inject({ url: new URL(ok.json().url).pathname.replace("/invite/", "/api/auth/invite/") })).json().invitedBy).toBe("Dana");
    expect(ok.json().url).toMatch(/^http:\/\/localhost:4173\/invite\/[A-Za-z0-9_-]{43}$/);
    expect((await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(sam), payload: { name: "Lee", role: "scheduler" } })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/auth/invites", headers: JSON_POST, payload: { name: "Lee", role: "scheduler" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(dana), payload: { name: "", role: "scheduler" } })).statusCode).toBe(400);
    const list = await app.inject({ url: "/api/auth/staff", headers: as(dana) });
    expect(list.json().staff.map((s: { name: string }) => s.name)).toEqual(["Dana", "Sam"]);
    expect(list.json().staff[0]).toEqual({ id: dana.id, name: "Dana", role: "owner", passkeys: 1, createdAt: dana.createdAt });
    expect((await app.inject({ url: "/api/auth/staff", headers: as(sam) })).statusCode).toBe(403);
    expect((await app.inject({ url: "/api/auth/staff" })).statusCode).toBe(401);
    const recover = await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(dana), payload: { staffId: sam.id } });
    expect(recover.statusCode).toBe(200);
    expect((await app.inject({ url: new URL(recover.json().url).pathname.replace("/invite/", "/api/auth/invite/") })).json()).toMatchObject({ name: "Sam", role: "scheduler", recovery: true });
  });

  it("sign-in is settled before the body is read (PF10): a malformed body still answers 401 or 403", async () => {
    const { app, person, as } = await setup();
    const sam = person("Sam", "scheduler");
    const noSession = await app.inject({ method: "POST", url: "/api/auth/invites", headers: JSON_POST, payload: "{not json" });
    expect(noSession.statusCode).toBe(401);
    expect(noSession.json().error).toBe("sign_in_required");
    const notOwner = await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(sam), payload: "{not json" });
    expect(notOwner.statusCode).toBe(403);
    expect(notOwner.json().error).toBe("owner_only");
  });

  it("an owner cannot send a recovery link for someone in another agency, or for a disabled person", async () => {
    const { app, db, person, as } = await setup();
    addAgency(db, "other");
    const dana = person("Dana", "owner");
    const elsewhere = person("Eve", "scheduler", new Date(), "other");
    const gone = person("Gus", "scheduler");
    db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(new Date().toISOString(), gone.id);
    for (const staffId of [elsewhere.id, gone.id, "st_nobody"]) {
      const res = await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(dana), payload: { staffId } });
      expect(res.statusCode, staffId).toBe(400);
    }
    const list = await app.inject({ url: "/api/auth/staff", headers: as(dana) });
    expect(list.json().staff.map((s: { name: string }) => s.name)).toEqual(["Dana"]);
  });
});

describe("ordering", () => {
  it("people enrolled in the same millisecond list in a stable order: created_at, then id (M10)", async () => {
    const { app, person, as } = await setup();
    const at = new Date();
    const people = ["Dana", "Ari", "Zoe", "Bo"].map((n, i) => person(n, i === 0 ? "owner" : "scheduler", at));
    const expected = [...people].sort((a, b) => (a.id < b.id ? -1 : 1)).map((p) => p.name);
    for (let i = 0; i < 3; i++) {
      const list = await app.inject({ url: "/api/auth/staff", headers: as(people[0]!) });
      expect(list.json().staff.map((s: { name: string }) => s.name)).toEqual(expected);
    }
  });
});

describe("logs", () => {
  it("never carry an invite token, a session token or a challenge", async () => {
    const lines: string[] = [];
    const log = pino({ level: "trace" }, { write: (line: string) => { lines.push(line); } });
    const { app, store, person, as } = await setup({ log });
    const dana = person("Dana", "owner");
    const token = store.createInvite({ sandboxId: "demo", name: "Lee", role: "scheduler", now: new Date() }).token;
    await app.inject({ url: `/api/auth/invite/${token}` });
    const { ceremonyId, options } = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    // @simplewebauthn quotes both challenges in this message.
    vi.mocked(verifyRegistrationResponse).mockRejectedValueOnce(new Error(`Unexpected registration response challenge "${"z".repeat(43)}", expected "${options.challenge}"`));
    await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
    const signIn = (await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: JSON_POST, payload: {} })).json();
    vi.mocked(verifyAuthenticationResponse).mockRejectedValueOnce(new Error(`Unexpected authentication response challenge "x", expected "${signIn.options.challenge}" ${signIn.options.challenge}`));
    await app.inject({ method: "POST", url: "/api/auth/sign-in/verify", headers: JSON_POST, payload: { ceremonyId: signIn.ceremonyId, response: fakeResponse("k-Dana") } });
    const headers = as(dana);
    await app.inject({ url: "/api/auth/staff", headers });
    await app.inject({ method: "POST", url: "/api/auth/sign-out", headers, payload: {} });
    const all = lines.join("");
    expect(all).toContain("incoming request"); // the logs were captured at all
    expect(all).toContain("did not verify");
    for (const secret of [token, options.challenge, signIn.options.challenge, ceremonyId, signIn.ceremonyId, headers.cookie.split("=")[1]!]) {
      expect(all).not.toContain(secret);
    }
  });
});

describe("the staff gate sees passkey sessions", () => {
  it("agency: no cookie 401, another agency's staff 403, its own staff 200; a disabled person is signed out at once", async () => {
    const { app, db, store, person } = await setup();
    db.prepare("UPDATE sandboxes SET kind = 'agency' WHERE id = 'demo'").run();
    addAgency(db, "other");
    const dana = person("Dana", "owner");
    const eve = person("Eve", "owner", new Date(), "other");
    const cookieFor = (staff: Staff) => `${SESSION_COOKIE}=${store.createSession(staff, new Date())}`;
    expect((await app.inject({ url: "/api/campaigns" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/campaigns", headers: { cookie: cookieFor(eve) } })).statusCode).toBe(403);
    const mine = cookieFor(dana);
    expect((await app.inject({ url: "/api/campaigns", headers: { cookie: mine } })).statusCode).toBe(200);
    db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(new Date().toISOString(), dana.id);
    expect((await app.inject({ url: "/api/campaigns", headers: { cookie: mine } })).statusCode).toBe(401);
  });
});
