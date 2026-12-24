import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { loadEvalFacts } from "../../src/domain/facts-loader.js";
import { Repo } from "../../src/domain/repo.js";
import { splitWith } from "../../src/coordination/split.js";
import type { Rule } from "../../src/rules/catalog.js";
import { candidateTools } from "../../src/tools/candidate.js";
import { ToolRegistry } from "../../src/tools/registry.js";
import { answer, harness, TZ } from "./harness.js";

// The demo shift is 8 a.m. to 12 p.m. in New York: 13:00 to 17:00 UTC.
const at = (h: number, m = 0) => `2026-12-10T${String(h + 5).padStart(2, "0")}:${String(m).padStart(2, "0")}:00.000Z`;
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };

/** Minh and Rosa pick up; Grace keeps ringing. */
async function connected(o: Parameters<typeof harness>[0] = {}) {
  const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, ...o });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  const hours = (cg: string) => (h.db.prepare("SELECT weekly_hours_scheduled AS n FROM caregivers WHERE id = ?").get(cg) as { n: number }).n;
  return { h, id, minh: h.attemptOf(id, "Minh"), grace: h.attemptOf(id, "Grace"), rosa: h.attemptOf(id, "Rosa"), hours };
}

describe("two part offers that cover the shift together", () => {
  it("are booked as one split shift: the first person keeps the hours they offered, the second does the rest", async () => {
    const { h, id, minh, rosa, grace, hours } = await connected();
    h.db.prepare("UPDATE campaigns SET followup_preference = 'callback' WHERE id = ?").run(id);
    const before = [hours("cg_rosa"), hours("cg_minh")];
    expect(await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) })).toMatchObject({ ok: true, booked: null, needed: null });
    // Minh can come from 9:30: Rosa was told 8 to 10, so the hand-over stays at 10.
    expect(await h.coord.partial({ attemptId: minh, startAt: at(9, 30), endAt: at(12) })).toMatchObject({ ok: true, booked: { startAt: at(10), endAt: at(12) }, needed: null });
    await h.clock.advance(1000);

    const b = h.coord.board(id);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
    expect(b.receipt).toMatchObject({ caregiverId: "cg_rosa", firstName: "Rosa", via: "auto", parts: [
      { caregiverId: "cg_rosa", firstName: "Rosa", attemptId: rosa, startAt: at(8), endAt: at(10) },
      { caregiverId: "cg_minh", firstName: "Minh", attemptId: minh, startAt: at(10), endAt: at(12) },
    ] });
    expect(b.lanes.map((l) => [l.firstName, l.state])).toEqual([["Minh", "won"], ["Grace", "cancelled"], ["Rosa", "won"]]);
    expect(h.dialer.hungUp).toContain(grace);
    expect(b.callerHears?.text).toBe("Rosa is covering Mrs. Alvarez from 8 a.m. to 10 a.m., then Minh until 12 p.m. You're all set.");
    expect(b.timeline.map((t) => t.text)).toContain("Booked Rosa 8:00 a.m.–10:00 a.m. and Minh 10:00 a.m.–12:00 p.m. for Mrs. Alvarez.");
    // Rosa hung up on "I'll call you back to confirm"; Minh heard it on the line.
    expect(b.followups.map((f) => [f.kind, f.to, f.line])).toEqual([
      ["replacement", "Rosa", "Good news, Rosa: someone can do the rest, so you're booked for Mrs. Alvarez today from 8 a.m. to 10 a.m."],
      ["family", "Sofia", "Lan can't make it today, so Rosa will be with Mrs. Alvarez from 8 a.m. to 10 a.m., then Minh until 12 p.m."],
      ["callback", "Lan", "Good news: Rosa is covering Mrs. Alvarez from 8 a.m. to 10 a.m., then Minh until 12 p.m. You're all set."],
    ]);
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ status: "covered", assignee_id: "cg_rosa" });
    expect([hours("cg_rosa"), hours("cg_minh")]).toEqual([before[0]! + 2, before[1]! + 2]);
    expect(h.types(id).filter((t) => t === "shift.filled")).toHaveLength(1);
    // Each of them may hear the address, with their own hours; a second yes changes nothing.
    const repo = new Repo(h.db);
    expect(repo.bookingDetails("demo", rosa)).toMatchObject({ address: "214 Pine Street", start_at: at(8), end_at: at(10) });
    expect(repo.bookingDetails("demo", minh)).toMatchObject({ address: "214 Pine Street", start_at: at(10), end_at: at(12) });
    expect(repo.bookingDetails("demo", grace)).toBeNull();
    expect(await h.coord.accept({ attemptId: minh })).toMatchObject({ kind: "won", alreadyBooked: true });
    // Both are busy for their own hours when another shift is planned.
    const facts = loadEvalFacts(h.db, { sandboxId: "demo", shiftId: "sh_chloe_rossi", calloutCaregiverId: "cg_chloe", now: h.clock.now(), tz: TZ });
    const busy = (cg: string) => facts.caregivers.find((c) => c.id === cg)!.busy.map((x) => [x.startAt, x.endAt]);
    expect(busy("cg_rosa")).toEqual([[at(8), at(10)]]);
    expect(busy("cg_minh")).toEqual([[at(10), at(12)]]);
  });

  it("a new day's seed clears a split shift like any other", async () => {
    const { h, minh, rosa } = await connected();
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) });
    await h.coord.partial({ attemptId: minh, startAt: at(10), endAt: at(12) });
    const parts = () => (h.db.prepare("SELECT COUNT(*) AS n FROM shift_parts").get() as { n: number }).n;
    expect(parts()).toBe(2);
    seedSandbox(h.db, { sandboxId: "demo", now: h.clock.now() });
    expect(parts()).toBe(0);
  });

  it("with a gap, the person on the line is asked for the missing hours, and their second offer replaces the first", async () => {
    const { h, id, minh, rosa } = await connected();
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) });
    expect(await h.coord.partial({ attemptId: minh, startAt: at(11), endAt: at(12) })).toMatchObject({ ok: true, booked: null, needed: { startAt: at(10), endAt: at(12) } });
    expect(h.coord.board(id).receipt).toBeNull();
    expect(await h.coord.partial({ attemptId: minh, startAt: at(10), endAt: at(12) })).toMatchObject({ ok: true, booked: { startAt: at(10), endAt: at(12) } });
    expect(h.coord.board(id).receipt?.parts?.map((p) => p.firstName)).toEqual(["Rosa", "Minh"]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });

  it("a replaced offer is gone: only the last one from the same person stays open", async () => {
    const { h, id, rosa } = await connected();
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(9) });
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) });
    expect(h.coord.board(id).partialOffers.map((o) => [o.endAt, o.status])).toEqual([[at(9), "superseded"], [at(10), "open"]]);
    expect(h.db.prepare("SELECT end_at, status FROM partial_offers WHERE status = 'open'").all()).toEqual([{ end_at: at(10), status: "open" }]);
  });

  it("someone who changes their mind withdraws their offer, so it is never booked", async () => {
    const { h, id, minh, rosa } = await connected();
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) });
    expect(await h.coord.decline({ attemptId: rosa, reason: "changed my mind" })).toMatchObject({ result: "declined", recorded: true });
    expect(h.coord.board(id).partialOffers.map((o) => o.status)).toEqual(["superseded"]);
    expect(h.coord.board(id).lanes.find((l) => l.firstName === "Rosa")?.state).toBe("declined");
    expect(await h.coord.partial({ attemptId: minh, startAt: at(10), endAt: at(12) })).toMatchObject({ ok: true, booked: null, needed: null });
    expect(h.coord.board(id).receipt).toBeNull();
  });

  it("asking not to be called withdraws the offer too", async () => {
    const { h, id, minh, rosa } = await connected();
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) });
    await h.coord.optOut({ attemptId: rosa });
    expect(await h.coord.partial({ attemptId: minh, startAt: at(10), endAt: at(12) })).toMatchObject({ ok: true, booked: null });
    expect(h.coord.board(id).partialOffers.map((o) => o.status)).toEqual(["superseded", "open"]);
  });

  it("someone who can no longer be booked is never half of a split", async () => {
    const { h, id, minh, rosa } = await connected();
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) });
    h.db.prepare("UPDATE caregivers SET active = 0 WHERE id = 'cg_rosa'").run();
    expect(await h.coord.partial({ attemptId: minh, startAt: at(10), endAt: at(12) })).toMatchObject({ ok: true, booked: null });
    expect(h.coord.board(id).receipt).toBeNull();
    expect(h.db.prepare("SELECT status FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ status: "open" });
  });

  it("when the scheduler confirms every booking, the pair goes to them and nobody is booked", async () => {
    const { h, id, minh, rosa } = await connected({ rules: [askFirst] });
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) });
    expect(await h.coord.partial({ attemptId: minh, startAt: at(10), endAt: at(12) })).toMatchObject({ ok: true, booked: null, needed: null });
    for (const leg of [rosa, minh]) await h.dialer.hangup(leg);
    await h.clock.advance(180_000);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "PARTIAL_PENDING", folded: "PARTIAL_PENDING" });
    expect(h.coord.board(id).timeline.map((t) => t.text)).toContain("Rosa and Minh cover the whole shift between them. You decide.");
  });

  it("a yes to the whole shift still wins over a part", async () => {
    const { h, id, minh, rosa } = await connected();
    await h.coord.partial({ attemptId: rosa, startAt: at(8), endAt: at(10) });
    expect(await h.coord.accept({ attemptId: minh })).toMatchObject({ kind: "won" });
    expect(h.coord.board(id).receipt).toMatchObject({ firstName: "Minh" });
    expect(h.coord.board(id).receipt?.parts).toBeUndefined();
  });
});

describe("what the caregiver hears (offer_partial)", () => {
  async function tools() {
    const c = await connected();
    const registry = new ToolRegistry(candidateTools({ tz: "America/New_York", actions: c.h.coord }));
    const offer = (attemptId: string, personId: string, start: string, end: string) => registry.execute("offer_partial", { start, end }, {
      sandboxId: "demo", callId: "call_x", role: "candidate", personId, attemptId, now: () => c.h.clock.now(), repo: new Repo(c.h.db), requestEnd: () => {},
    });
    return { ...c, offer };
  }

  it("negotiates the missing hours, then says booked with the address only in the won result", async () => {
    const { minh, rosa, offer } = await tools();
    expect(await offer(rosa, "cg_rosa", at(8), at(10))).toMatchObject({ ok: true, data: { result: "noted" }, say: "Thanks, I've noted that. If someone else can do the rest, I'll call you back to confirm." });
    const asked = await offer(minh, "cg_minh", at(11), at(12));
    expect(asked).toMatchObject({ ok: true, data: { result: "needs_other_hours", needed: { start: at(10), end: at(12) } }, say: "Thanks. Someone can do the rest if you take 10 a.m. to 12 p.m.: could you do that?" });
    expect(JSON.stringify(asked)).not.toMatch(/Rosa|Pine/);
    expect(await offer(minh, "cg_minh", at(10), at(12))).toMatchObject({
      ok: true, data: { result: "won", booking: { address: "214 Pine Street", start_at: at(10), end_at: at(12) } }, say: "You're booked from 10 a.m. to 12 p.m. Thank you so much!",
    });
  });

  it("an offer of the whole shift is not a part: it asks for a yes instead", async () => {
    const { h, id, minh, offer } = await tools();
    expect(await offer(minh, "cg_minh", at(8), at(12))).toMatchObject({ ok: false, error: "whole_shift", retryable: true, say: "That's the whole shift. Shall I book you for it?" });
    expect(h.coord.board(id).partialOffers).toEqual([]);
  });
});

describe("splitWith", () => {
  const shift = { startAt: at(8), endAt: at(12) };
  const o = (id: string, s: number, e: number) => ({ id, startAt: at(s), endAt: at(e) });
  it("finds the pair whichever half came first, and nothing when neither half touches an end", () => {
    expect(splitWith(shift, o("b", 10, 12), [o("a", 8, 10)])).toEqual({ kind: "covers", other: o("a", 8, 10), mine: { startAt: at(10), endAt: at(12) } });
    expect(splitWith(shift, o("a", 8, 11), [o("b", 10, 12)])).toEqual({ kind: "covers", other: o("b", 10, 12), mine: { startAt: at(8), endAt: at(10) } });
    expect(splitWith(shift, o("a", 8, 9), [o("b", 10, 12)])).toEqual({ kind: "gap", needed: { startAt: at(8), endAt: at(10) } });
    expect(splitWith(shift, o("a", 9, 10), [o("b", 10, 11)])).toBeNull();
    expect(splitWith(shift, o("a", 8, 10), [])).toBeNull();
  });
  it("asks for the smallest change", () => {
    expect(splitWith(shift, o("c", 11, 12), [o("a", 8, 9), o("b", 8, 10)])).toEqual({ kind: "gap", needed: { startAt: at(10), endAt: at(12) } });
  });
});
