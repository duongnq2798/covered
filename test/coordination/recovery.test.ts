import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { recoverCampaigns } from "../../src/coordination/recovery.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import type { Rule } from "../../src/rules/catalog.js";
import type { FakeScript } from "../../src/telephony/fake-dialer.js";
import { settle } from "../../src/coordination/clock.js";
import { answer, harness, NOW } from "./harness.js";

let dir: string;
let path: string;
const open: Db[] = [];
const sec = (n: number) => n * 1000;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "covered-recovery-"));
  path = join(dir, "covered.db");
  const db = openDb(path);
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  db.close();
});
afterEach(() => {
  for (const d of open.splice(0)) d.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A "process": its own connection, clock, dialer and coordinator on the shared database file, starting at `at`. */
async function proc(o: { scripts?: Record<string, FakeScript>; rules?: Rule[]; at?: Date; onError?: (err: unknown, where: string) => void } = {}) {
  const db = openDb(path);
  open.push(db);
  const h = harness({ db, seed: false, scripts: o.scripts, rules: o.rules, onError: o.onError });
  if (o.at) await h.clock.advanceTo(o.at);
  return h;
}
const askFirst = (onTimeout: "book" | "keep_waiting"): Rule => ({ id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout } });
/** Spec 6.2: stored status == folded status. */
const consistent = (h: Awaited<ReturnType<typeof proc>>, id: string) => {
  const s = h.statusMatchesBoard(id);
  expect(s.stored).toBe(s.folded);
};
const filledCount = (h: Awaited<ReturnType<typeof proc>>, id: string) => h.types(id).filter((t) => t === "shift.filled").length;

describe("a 'book' hold due at the shift's start, across a restart (owner 2026-12-12, review 2)", () => {
  const longBook: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 240, onTimeout: "book" } };
  const START = Date.parse("2026-12-10T13:00:00Z"); // sh_lan_1, 8 a.m. to noon in New York

  async function heldThenDown() {
    const a = await proc({ scripts: { cg_minh: answer() }, rules: [longBook] });
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(4));
    expect(await a.coord.accept({ attemptId: a.attemptOf(id, "Minh") })).toMatchObject({ kind: "pending_approval", holdUntil: new Date(START).toISOString() });
    a.coord.stop(); // the process dies before the start
    return id;
  }

  it("back up 30 seconds after the start: the due yes is booked", async () => {
    const id = await heldThenDown();
    const b = await proc({ at: new Date(START + sec(30)) });
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    await b.clock.advance(sec(1));
    expect(b.coord.board(id).receipt).toMatchObject({ firstName: "Minh", via: "timeout" });
    expect(filledCount(b, id)).toBe(1);
    consistent(b, id);
  });

  it("back up after the shift is over: nobody is booked late, the shift closes unfilled", async () => {
    const id = await heldThenDown();
    const b = await proc({ at: new Date("2026-12-10T17:30:00Z") });
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    await b.clock.advance(sec(1));
    expect(b.coord.board(id).receipt).toBeNull();
    expect(b.status(id)).toBe("UNFILLED");
    consistent(b, id);
  });
});

describe("kill test: a new coordinator on the same database finishes the campaign", () => {
  it("resumes waves after a crash mid-wave, never redials anyone, and books once", async () => {
    const a = await proc();
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(10));
    a.coord.stop(); // the process dies: no more timers, its dialer is gone

    const b = await proc({ scripts: { cg_fatima: answer() }, at: new Date(NOW.getTime() + sec(60)) });
    expect(await recoverCampaigns({ db: b.db, coordinator: b.coord })).toEqual({ started: [], resumed: [id], closed: [] });
    await b.clock.advance(sec(5));
    const lanes = b.coord.board(id).lanes;
    expect(lanes.filter((l) => l.wave === 1).map((l) => l.state)).toEqual(["no_response", "no_response", "no_response"]);
    expect(lanes.filter((l) => l.wave === 2).map((l) => l.firstName)).toEqual(["Fatima", "Nadia", "Ivan"]);

    const out = await b.coord.accept({ attemptId: b.attemptOf(id, "Fatima") });
    expect(out.kind).toBe("won");
    const dialedTwice = [...a.dialer.dialed, ...b.dialer.dialed].map((r) => r.caregiverId);
    expect(new Set(dialedTwice).size).toBe(dialedTwice.length);
    expect(filledCount(b, id)).toBe(1);
    expect(b.status(id)).toBe("FILLED");
    consistent(b, id);
  });

  it("never double-books when the old process is still alive (split brain)", async () => {
    const a = await proc({ scripts: { cg_minh: answer(), cg_rosa: answer() } });
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(4));
    const b = await proc();
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    expect((await b.coord.accept({ attemptId: b.attemptOf(id, "Minh") })).kind).toBe("won");
    expect(await a.coord.accept({ attemptId: a.attemptOf(id, "Rosa") })).toEqual({ kind: "lost", winnerFirstName: "Minh" });
    expect(b.db.prepare("SELECT assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ assignee_id: "cg_minh" });
    expect(filledCount(b, id)).toBe(1);
    consistent(b, id);
  });

  it("starts a campaign whose start was interrupted", async () => {
    const db = openDb(path);
    open.push(db);
    const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error(r.error);
    const b = await proc();
    expect(await recoverCampaigns({ db: b.db, coordinator: b.coord })).toEqual({ started: [r.campaign.id], resumed: [], closed: [] });
    expect(b.coord.board(r.campaign.id).lanes.map((l) => l.firstName)).toEqual(["Minh", "Grace", "Rosa"]);
    consistent(b, r.campaign.id);
  });

  it("applies deadlines that passed while it was down: escalation, then shift start", async () => {
    const a = await proc({ scripts: { cg_minh: answer() } });
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(4));
    a.coord.stop();
    const b = await proc({ at: new Date("2026-12-10T10:20:00Z") });
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    await b.clock.advance(0);
    expect(b.coord.board(id).escalation?.reason).toBe("timer");
    await b.clock.advanceTo(new Date("2026-12-10T13:00:00Z"));
    expect(b.status(id)).toBe("UNFILLED");
    consistent(b, id);
  });
});

describe("restart during a pending-approval hold (Review Focus)", () => {
  it("keeps the hold's deadline across the restart and books on timeout exactly once", async () => {
    const a = await proc({ rules: [askFirst("book")], scripts: { cg_minh: answer() } });
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(4));
    await a.coord.accept({ attemptId: a.attemptOf(id, "Minh") });
    expect(a.status(id)).toBe("PENDING_APPROVAL");
    a.coord.stop();

    const b = await proc({ at: new Date(NOW.getTime() + sec(5 * 60)) });
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    expect(b.status(id)).toBe("PENDING_APPROVAL");
    expect(b.dialer.dialed).toEqual([]);
    await b.clock.advanceTo(new Date(NOW.getTime() + sec(10 * 60 + 5)));
    expect(b.coord.board(id).receipt).toMatchObject({ firstName: "Minh", via: "timeout" });
    await b.coord.advance(id);
    expect(filledCount(b, id)).toBe(1);
    consistent(b, id);
  });

  it("books at once if the hold expired while the process was down", async () => {
    const a = await proc({ rules: [askFirst("book")], scripts: { cg_minh: answer() } });
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(4));
    await a.coord.accept({ attemptId: a.attemptOf(id, "Minh") });
    a.coord.stop();
    const b = await proc({ at: new Date(NOW.getTime() + sec(15 * 60)) });
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    await b.clock.advance(0);
    expect(b.status(id)).toBe("FILLED");
    consistent(b, id);
  });

  it("lets the scheduler approve after the restart when the rule says keep waiting", async () => {
    const a = await proc({ rules: [askFirst("keep_waiting")], scripts: { cg_minh: answer() } });
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(4));
    await a.coord.accept({ attemptId: a.attemptOf(id, "Minh") });
    a.coord.stop();
    const b = await proc({ at: new Date(NOW.getTime() + sec(30 * 60)) });
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    // The deadline passed while it was down and during the hold: escalated, still held (I4).
    expect(b.status(id)).toBe("ESCALATED");
    expect([b.coord.board(id).pending?.firstName, b.coord.board(id).escalation?.reason]).toEqual(["Minh", "approval_pending"]);
    expect((await b.coord.approve({ campaignId: id })).kind).toBe("won");
    expect(b.coord.board(id).receipt?.via).toBe("approval");
    consistent(b, id);
  });
});

describe("late answer after a restart (minor 5)", () => {
  it("a leg that answers after a restart while the shift is held for someone else is hung up, not attached", async () => {
    const a = await proc({ rules: [askFirst("keep_waiting")], scripts: { cg_minh: answer(), cg_grace: { kind: "silent" } } });
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(4));
    a.dialer.hangup = async () => {}; // the process dies before Grace's cancel reaches the carrier
    await a.coord.accept({ attemptId: a.attemptOf(id, "Minh") });
    a.coord.stop();
    const grace = a.attemptOf(id, "Grace");

    // The carrier's answered webhook reaches the new process before (or without) its recovery pass.
    const b = await proc({ at: new Date(NOW.getTime() + sec(10)) });
    await b.dialer.deliver(grace, { kind: "answered", by: "human" });
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    expect(b.answered).toEqual([]);
    expect(b.events.forCampaign(id).some((e) => e.type === "attempt.answered" && e.attemptId === grace)).toBe(false);
    expect(b.dialer.hungUp).toContain(grace);
    consistent(b, id);
  });
});

describe("interruption points before the first dial", () => {
  it("dials wave 1 exactly once when the process died after the campaign opened but before any wave", async () => {
    const a = await proc();
    const id = a.callout();
    (a.coord as unknown as { decide: () => string[] }).decide = () => []; // crash right after open() committed: no wave is decided
    await a.coord.start(id);
    a.coord.stop();
    expect(a.status(id)).toBe("RANKING");
    expect(a.coord.board(id).lanes).toEqual([]);

    const b = await proc();
    await recoverCampaigns({ db: b.db, coordinator: b.coord });
    expect(b.dialer.dialed.map((r) => r.caregiverId)).toEqual(["cg_minh", "cg_grace", "cg_rosa"]);
    consistent(b, id);

    const c = await proc();
    await recoverCampaigns({ db: c.db, coordinator: c.coord });
    expect(c.dialer.dialed).toEqual([]);
    expect(c.coord.board(id).lanes.filter((l) => l.wave === 1)).toHaveLength(3);
    consistent(c, id);
  });

  it("redials nobody when wave 1 committed but the dials never went out; the backstop moves on to wave 2", async () => {
    const a = await proc();
    const id = a.callout();
    a.dialer.dial = () => new Promise(() => {}); // the process dies inside the dial effect
    void a.coord.start(id);
    await settle();
    a.coord.stop();
    expect(a.coord.board(id).lanes.map((l) => l.state)).toEqual(["dialing", "dialing", "dialing"]);

    const b = await proc({ at: new Date(NOW.getTime() + sec(60)) });
    expect(await recoverCampaigns({ db: b.db, coordinator: b.coord })).toEqual({ started: [], resumed: [id], closed: [] });
    expect(b.dialer.dialed).toEqual([]);
    await b.clock.advance(sec(5));
    const lanes = b.coord.board(id).lanes;
    expect(lanes.filter((l) => l.wave === 1).map((l) => l.state)).toEqual(["no_response", "no_response", "no_response"]);
    expect(lanes.filter((l) => l.wave === 2)).toHaveLength(3);
    const dialed = b.dialer.dialed.map((r) => r.caregiverId);
    expect(new Set(dialed).size).toBe(dialed.length);
    expect(dialed).not.toContain("cg_minh");
    consistent(b, id);
  });
});

describe("stale call-outs that were never started (I1)", () => {
  it("closes a CREATED campaign whose shift has already ended, with a reason, and dials nobody", async () => {
    const a = await proc();
    const id = a.callout(); // Plan 1 path: logged, never started
    const errors: string[] = [];
    const b = await proc({ at: new Date("2026-12-12T10:00:00Z"), onError: (_e, where) => errors.push(where) });
    expect(await recoverCampaigns({ db: b.db, coordinator: b.coord })).toEqual({ started: [], resumed: [], closed: [id] });
    await b.clock.advance(sec(60));
    expect(b.dialer.dialed).toEqual([]);
    expect(b.status(id)).toBe("CANCELLED");
    const cancelled = b.events.forCampaign(id).filter((e) => e.type === "campaign.cancelled");
    expect(cancelled).toMatchObject([{ by: "system", reason: "the shift ended before the call-out was handled" }]);
    expect(b.coord.board(id).timeline.at(-1)?.text).toBe("Covered stopped the calls: the shift ended before the call-out was handled.");
    expect(errors).toEqual([]);
    consistent(b, id);
    // A second boot finds nothing left to do.
    expect(await recoverCampaigns({ db: b.db, coordinator: b.coord })).toEqual({ started: [], resumed: [], closed: [] });
  });

  it("a CREATED campaign whose shift is under way is started, and then dials nobody and escalates", async () => {
    const a = await proc();
    const id = a.callout();
    const b = await proc({ at: new Date("2026-12-10T14:00:00Z") });
    expect(await recoverCampaigns({ db: b.db, coordinator: b.coord })).toEqual({ started: [id], resumed: [], closed: [] });
    expect(b.dialer.dialed).toEqual([]);
    expect(b.coord.board(id).escalation?.reason).toBe("shift_already_started");
    expect(b.status(id)).toBe("UNFILLED");
    consistent(b, id);
  });
});

describe("recovery rulings", () => {
  it("ends a leg that was still up when its campaign was cancelled, via the per-lane backstop", async () => {
    const a = await proc({ scripts: { cg_minh: answer() } });
    const id = a.callout();
    await a.coord.start(id);
    await a.clock.advance(sec(4));
    expect(a.coord.board(id).lanes.find((l) => l.firstName === "Minh")?.state).toBe("talking");
    a.dialer.hangup = async () => {}; // the process dies before the hangup reaches the carrier
    expect((await a.coord.cancel({ campaignId: id, caregiverId: "cg_lan" })).ok).toBe(true);
    a.coord.stop();
    expect(a.status(id)).toBe("CANCELLED");

    const errors: string[] = [];
    const b = await proc({ at: new Date(NOW.getTime() + sec(60)), onError: (_e, where) => errors.push(where) });
    expect(await recoverCampaigns({ db: b.db, coordinator: b.coord })).toEqual({ started: [], resumed: [], closed: [] });
    const minh = () => b.coord.board(id).lanes.find((l) => l.firstName === "Minh");
    expect(minh()?.endedAt).toBeNull();
    expect(b.clock.pending()).toBeGreaterThan(0);
    await b.clock.advance(sec(6 * 60));
    expect(minh()?.endedAt).not.toBeNull();
    expect(b.status(id)).toBe("CANCELLED");
    expect(b.dialer.dialed).toEqual([]);
    expect(errors).toEqual([]);
    consistent(b, id);
  });

  it("sends recovery failures to the injected onError, not to console.error (minor 8)", async () => {
    const a = await proc();
    const id = a.callout();
    await a.coord.start(id);
    a.coord.stop();
    const b = await proc({ at: new Date(NOW.getTime() + sec(60)) });
    vi.spyOn(b.coord, "advance").mockRejectedValue(new Error("boom"));
    const console_ = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: [string, string][] = [];
    try {
      expect(await recoverCampaigns({ db: b.db, coordinator: b.coord, onError: (err, where) => seen.push([(err as Error).message, where]) }))
        .toEqual({ started: [], resumed: [], closed: [] });
      expect(seen).toEqual([["boom", `recovery of campaign ${id}`]]);
      expect(console_).not.toHaveBeenCalled();
    } finally {
      console_.mockRestore();
    }
  });

  it("reports a campaign that fails to recover and still recovers the others", async () => {
    const a = await proc();
    const first = a.callout();
    const second = a.callout("sh_chloe_rossi", "cg_chloe");
    await a.coord.start(first);
    await a.coord.start(second);
    a.coord.stop();
    const b = await proc({ at: new Date(NOW.getTime() + sec(60)) });
    const real = b.coord.advance.bind(b.coord);
    vi.spyOn(b.coord, "advance").mockImplementation(async (cid) => {
      if (cid === first) throw new Error("boom");
      return real(cid);
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await recoverCampaigns({ db: b.db, coordinator: b.coord })).toEqual({ started: [], resumed: [second], closed: [] });
      expect(log).toHaveBeenCalledTimes(1);
      expect(String(log.mock.calls[0]?.[0])).toContain(first);
    } finally {
      log.mockRestore();
    }
    consistent(b, first);
    consistent(b, second);
  });
});
