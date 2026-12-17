import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";
import type { Db } from "../../src/domain/db.js";
import { INVITE_TTL_MS, RecoveryRefused, SESSION_ABSOLUTE_MS, StaffStore, type Staff } from "../../src/staff/store.js";
import { hashToken, newToken, TOKEN_SHAPE } from "../../src/staff/tokens.js";

const T0 = new Date("2026-12-10T10:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
function setup() {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: T0 });
  return { db, store: new StaffStore(db, "s".repeat(32)) };
}
const addSandbox = (db: Db, id: string) => db.prepare("INSERT INTO sandboxes (id, kind, created_at) VALUES (?, 'agency', ?)").run(id, T0.toISOString());
function enrolled(store: StaffStore, name: string, credId: string): Staff {
  const open = store.lookupInvite(store.createInvite({ sandboxId: "demo", name, role: "owner", now: T0 }).token, T0);
  if (open.kind !== "open") throw new Error();
  return store.enroll({ invite: open.invite, userHandle: `uh-${credId}`, passkey: { ...key, id: credId }, now: T0 })!;
}
const key = { id: "cred-1", publicKey: new Uint8Array([1, 2, 3]), counter: 0, transports: ["internal"], deviceType: "multiDevice" as const, backedUp: true };

describe("tokens", () => {
  it("are 43 url-safe characters and never stored raw", () => {
    const t = newToken();
    expect(t).toMatch(TOKEN_SHAPE);
    expect(hashToken("a".repeat(32), t)).not.toBe(t);
    expect(hashToken("a".repeat(32), t)).not.toBe(hashToken("b".repeat(32), t));
  });
});

describe("invites", () => {
  it("are open for 24 h, then expired", () => {
    const { store } = setup();
    const { token } = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 });
    expect(store.lookupInvite(token, at(INVITE_TTL_MS - 1)).kind).toBe("open");
    expect(store.lookupInvite(token, at(INVITE_TTL_MS)).kind).toBe("expired");
    expect(store.lookupInvite(newToken(), T0).kind).toBe("unknown");
  });

  it("enroll once: a second enrolment with the same invite gets nothing (Review Focus 2)", () => {
    const { store } = setup();
    const { token } = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 });
    const open = store.lookupInvite(token, T0);
    if (open.kind !== "open") throw new Error("invite should be open");
    const first = store.enroll({ invite: open.invite, userHandle: "uh-1", passkey: key, now: T0 });
    const second = store.enroll({ invite: open.invite, userHandle: "uh-2", passkey: { ...key, id: "cred-2" }, now: T0 });
    expect(first?.name).toBe("Dana");
    expect(second).toBeNull();
    expect(store.passkeyById("cred-2")).toBeNull();
    expect(store.lookupInvite(token, T0).kind).toBe("used");
  });

  it("a recovery invite adds a passkey to the same person, keeping the old one", () => {
    const { store } = setup();
    const a = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 }).token, T0);
    if (a.kind !== "open") throw new Error();
    const dana = store.enroll({ invite: a.invite, userHandle: "uh-1", passkey: key, now: T0 })!;
    const r = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", staffId: dana.id, now: T0 }).token, T0);
    if (r.kind !== "open") throw new Error();
    const again = store.enroll({ invite: r.invite, userHandle: "ignored", passkey: { ...key, id: "cred-2" }, now: T0 })!;
    expect(again.id).toBe(dana.id);
    expect(store.passkeysFor("demo", dana.id).map((p) => p.id).sort()).toEqual(["cred-1", "cred-2"]);
  });

  it("takes the invite's facts from the database, never from the object the caller passes in", () => {
    const { db, store } = setup();
    addSandbox(db, "other");
    const open = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "scheduler", now: T0 }).token, T0);
    if (open.kind !== "open") throw new Error();
    const tampered = { ...open.invite, sandboxId: "other", role: "owner" as const, name: "Mallory", staffId: null };
    const staff = store.enroll({ invite: tampered, userHandle: "uh-1", passkey: key, now: T0 })!;
    expect([staff.sandboxId, staff.role, staff.name]).toEqual(["demo", "scheduler", "Dana"]);
    expect(store.staffById("demo", staff.id)?.role).toBe("scheduler");
    expect(store.passkeyById("cred-1")?.sandboxId).toBe("demo");
    expect(store.listStaff("other")).toEqual([]);
  });

  it("a tampered object cannot turn a new-person invite into a recovery of someone else", () => {
    const { store } = setup();
    const dana = enrolled(store, "Dana", "cred-1");
    const open = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Sam", role: "scheduler", now: T0 }).token, T0);
    if (open.kind !== "open") throw new Error();
    const sam = store.enroll({ invite: { ...open.invite, staffId: dana.id }, userHandle: "uh-2", passkey: { ...key, id: "cred-2" }, now: T0 })!;
    expect(sam.id).not.toBe(dana.id);
    expect(store.passkeysFor("demo", dana.id).map((p) => p.id)).toEqual(["cred-1"]);
  });

  describe("a recovery invite refuses, rolls back and never creates a new person when its staff member", () => {
    function refuses(prepare: (db: Db, store: StaffStore) => string) {
      const { db, store } = setup();
      const staffId = prepare(db, store);
      const staffBefore = db.prepare("SELECT count(*) AS n FROM staff").get();
      db.exec("PRAGMA foreign_keys = OFF"); // only the "missing" case needs a dangling id; the others are valid references
      const { token } = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", staffId, now: T0 });
      db.exec("PRAGMA foreign_keys = ON");
      const open = store.lookupInvite(token, T0);
      if (open.kind !== "open") throw new Error();
      expect(() => store.enroll({ invite: open.invite, userHandle: "uh-new", passkey: { ...key, id: "cred-new" }, now: T0 })).toThrow(RecoveryRefused);
      expect(store.lookupInvite(token, T0).kind).toBe("open");
      expect(store.passkeyById("cred-new")).toBeNull();
      expect(db.prepare("SELECT count(*) AS n FROM staff").get()).toEqual(staffBefore);
    }

    it("is missing", () => refuses(() => "st_missing"));
    it("belongs to another sandbox", () => refuses((db, store) => {
      addSandbox(db, "other");
      const o = store.lookupInvite(store.createInvite({ sandboxId: "other", name: "Olu", role: "owner", now: T0 }).token, T0);
      if (o.kind !== "open") throw new Error();
      return store.enroll({ invite: o.invite, userHandle: "uh-o", passkey: key, now: T0 })!.id;
    }));
    it("is disabled", () => refuses((db, store) => {
      const dana = enrolled(store, "Dana", "cred-1");
      db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(T0.toISOString(), dana.id);
      return dana.id;
    }));
  });

  it("refuses a name outside 1–60 characters at the database", () => {
    const { store } = setup();
    expect(() => store.createInvite({ sandboxId: "demo", name: "", role: "owner", now: T0 })).toThrow();
    expect(() => store.createInvite({ sandboxId: "demo", name: "x".repeat(61), role: "owner", now: T0 })).toThrow();
  });
});

describe("sessions", () => {
  it("store only a hash, find the session by its token, and end it", () => {
    const { db, store } = setup();
    const a = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 }).token, T0);
    if (a.kind !== "open") throw new Error();
    const dana = store.enroll({ invite: a.invite, userHandle: "uh-1", passkey: key, now: T0 })!;
    const token = store.createSession(dana, T0);
    expect(JSON.stringify(db.prepare("SELECT * FROM staff_sessions").all())).not.toContain(token);
    const row = store.sessionByToken(token)!;
    expect(row.staffId).toBe(dana.id);
    expect(Date.parse(row.expiresAt) - T0.getTime()).toBe(SESSION_ABSOLUTE_MS);
    store.endSession(token, at(1000));
    expect(store.sessionByToken(token)!.endedAt).not.toBeNull();
  });
});
