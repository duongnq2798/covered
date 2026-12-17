import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, StaffStore, type Staff } from "../../src/staff/store.js";
import { PasskeyStaffAuth, readCookie, SESSION_COOKIE } from "../../src/web/passkey-auth.js";

const T0 = new Date("2026-12-10T10:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

function setup() {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: T0 });
  const store = new StaffStore(db, "s".repeat(32));
  const inv = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 }).token, T0);
  if (inv.kind !== "open") throw new Error();
  const dana = store.enroll({ invite: inv.invite, userHandle: "uh", passkey: { id: "c1", publicKey: new Uint8Array([1]), counter: 0, transports: [], deviceType: "multiDevice", backedUp: true }, now: T0 }) as Staff;
  let now = T0;
  const auth = new PasskeyStaffAuth(store, () => now);
  const token = store.createSession(dana, T0);
  const req = (cookie?: string) => ({ headers: cookie === undefined ? {} : { cookie } }) as unknown as FastifyRequest;
  return { db, store, auth, token, dana, req, setNow: (d: Date) => { now = d; } };
}

/** A reply that records the headers set on it. */
function replyRecorder() {
  const headers: Record<string, string> = {};
  const reply = { header: (k: string, v: string) => { headers[k.toLowerCase()] = v; return reply; } };
  return { reply: reply as never, headers };
}

describe("readCookie", () => {
  it("finds one cookie among many and ignores look-alikes", () => {
    const r = { headers: { cookie: `x=1; ${SESSION_COOKIE}x=bad; ${SESSION_COOKIE}=good; y=2` } } as unknown as FastifyRequest;
    expect(readCookie(r, SESSION_COOKIE)).toBe("good");
    expect(readCookie({ headers: {} } as unknown as FastifyRequest, SESSION_COOKIE)).toBeNull();
  });
});

describe("PasskeyStaffAuth.sessionFor", () => {
  it("knows the signed-in person from the cookie", () => {
    const { auth, token, req } = setup();
    expect(auth.sessionFor(req(`${SESSION_COOKIE}=${token}`))).toMatchObject({ sandboxId: "demo", name: "Dana", role: "owner" });
    expect(auth.sessionFor(req())).toBeNull();
    expect(auth.sessionFor(req(`${SESSION_COOKIE}=not-a-token`))).toBeNull();
    expect(auth.sessionFor(req(`${SESSION_COOKIE}=${"x".repeat(43)}`))).toBeNull(); // the right shape, but no such session
  });

  it("is alive at last_seen + 12 h − 1 ms and expired at exactly last_seen + 12 h (M10, Review Focus 5)", () => {
    const { auth, token, req, setNow } = setup();
    const c = req(`${SESSION_COOKIE}=${token}`);
    setNow(at(SESSION_IDLE_MS - 1));
    expect(auth.sessionFor(c)).not.toBeNull(); // touches last_seen: it is now T0 + 12 h − 1
    const lastSeen = SESSION_IDLE_MS - 1;
    setNow(at(lastSeen + SESSION_IDLE_MS - 1));
    expect(auth.sessionFor(c)).not.toBeNull(); // a visit inside the window extends it; last_seen moves again
    const lastSeen2 = lastSeen + SESSION_IDLE_MS - 1;
    setNow(at(lastSeen2 + SESSION_IDLE_MS));
    expect(auth.sessionFor(c)).toBeNull();
  });

  it("an untouched session expires at exactly 12 h", () => {
    const { auth, token, req, setNow } = setup();
    const c = req(`${SESSION_COOKIE}=${token}`);
    setNow(at(SESSION_IDLE_MS));
    expect(auth.sessionFor(c)).toBeNull();
    setNow(at(SESSION_IDLE_MS - 1)); // an expired session is not revived by a clock that reads earlier: nothing was touched
    expect(auth.sessionFor(c)).not.toBeNull();
  });

  it("ends at 7 days even when used every hour", () => {
    const { auth, token, req, setNow } = setup();
    const c = req(`${SESSION_COOKIE}=${token}`);
    for (let h = 1; h * 3_600_000 < SESSION_ABSOLUTE_MS; h++) { setNow(at(h * 3_600_000)); expect(auth.sessionFor(c)).not.toBeNull(); }
    setNow(at(SESSION_ABSOLUTE_MS - 1));
    expect(auth.sessionFor(c)).not.toBeNull();
    setNow(at(SESSION_ABSOLUTE_MS));
    expect(auth.sessionFor(c)).toBeNull();
  });

  it("forgets a session that was ended", () => {
    const { auth, store, token, req } = setup();
    store.endSession(token, T0);
    expect(auth.sessionFor(req(`${SESSION_COOKIE}=${token}`))).toBeNull();
  });

  it("refuses a disabled person on every request, not only at sign-in", () => {
    const { db, auth, token, dana, req } = setup();
    const c = req(`${SESSION_COOKIE}=${token}`);
    expect(auth.sessionFor(c)).not.toBeNull();
    db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(T0.toISOString(), dana.id);
    expect(auth.sessionFor(c)).toBeNull();
  });
});

describe("PasskeyStaffAuth.start and end", () => {
  it("sets a __Host- cookie that is HttpOnly, Secure, SameSite=Strict for 7 days, and clears it on sign-out", () => {
    const { auth, dana, store, req } = setup();
    const started = replyRecorder();
    auth.start(dana, started.reply);
    const cookie = started.headers["set-cookie"]!;
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Strict$`));
    const pair = cookie.split(";")[0]!;
    const token = pair.slice(pair.indexOf("=") + 1);
    expect(auth.sessionFor(req(pair))).not.toBeNull();
    const ended = replyRecorder();
    auth.end(req(pair), ended.reply);
    expect(ended.headers["set-cookie"]).toBe(`${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
    expect(store.sessionByToken(token)!.endedAt).not.toBeNull();
    expect(auth.sessionFor(req(pair))).toBeNull();
  });
});
