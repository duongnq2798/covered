import { describe, expect, it } from "vitest";
import { acceptShift } from "../../src/domain/booking.js";
import { ProposalsRepo } from "../../src/domain/proposals-repo.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import type { Rule } from "../../src/rules/catalog.js";
import { watchStoredStatus } from "../../src/coordination/status-invariant.js";
import { answer, harness } from "./harness.js";

const sec = (n: number) => n * 1000;
const askFirst = (onTimeout: "book" | "keep_waiting"): Rule => ({ id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout } });

/** Minh and Rosa answer after 3 s; Grace keeps ringing. */
async function connected(o: Parameters<typeof harness>[0] = {}) {
  const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, ...o });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(sec(4));
  return { h, id, minh: h.attemptOf(id, "Minh"), grace: h.attemptOf(id, "Grace"), rosa: h.attemptOf(id, "Rosa") };
}

describe("accept", () => {
  it("books the first yes, tells the caller, plans the family call, and wraps up the other lanes", async () => {
    const { h, id, minh, grace, rosa } = await connected();
    const out = await h.coord.accept({ attemptId: minh });
    expect(out).toMatchObject({ kind: "won", alreadyBooked: false });
    await h.clock.advance(sec(1));
    const b = h.coord.board(id);
    expect(b.status).toBe("FILLED");
    expect(b.receipt).toMatchObject({ caregiverId: "cg_minh", via: "auto", attemptId: minh, timeToFillMs: 4000 });
    expect(b.callerHears?.text).toBe("Minh is covering Mrs. Alvarez at 8 a.m. You're all set.");
    expect(b.followups).toEqual([{ kind: "family", to: "Sofia", line: "Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m.", at: "2026-12-10T10:02:04.000Z" }]);
    for (const f of b.followups) expect(f.line).not.toMatch(/\b(sick|ill|unwell|fever|reason)\b/i);
    expect(b.lanes.map((l) => [l.firstName, l.state])).toEqual([["Minh", "won"], ["Grace", "cancelled"], ["Rosa", "lost_race"]]);
    expect(h.wrapUps).toEqual([{ attemptId: rosa, reason: "filled" }]);
    expect(h.dialer.hungUp).toEqual(expect.arrayContaining([grace, rosa]));
    expect(h.dialer.hungUp).not.toContain(minh);
    expect(await h.coord.accept({ attemptId: rosa })).toEqual({ kind: "lost", winnerFirstName: "Minh" });
    expect(h.types(id).filter((t) => t === "attempt.outcome")).toHaveLength(2);
    expect(await h.coord.accept({ attemptId: minh })).toMatchObject({ kind: "won", alreadyBooked: true });
    expect(h.types(id).filter((t) => t === "shift.filled")).toHaveLength(1);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });

  it("plans a callback to the caller who asked for one", async () => {
    const { h, id, minh } = await connected();
    h.db.prepare("UPDATE campaigns SET followup_preference = 'callback' WHERE id = ?").run(id);
    await h.coord.accept({ attemptId: minh });
    expect(h.coord.board(id).followups.map((f) => [f.kind, f.to, f.line])).toEqual([
      ["family", "Sofia", "Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m."],
      ["callback", "Lan", "Good news: Minh is covering Mrs. Alvarez at 8 a.m. You're all set."],
    ]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });
});

describe("cancel versus accept (Review Focus)", () => {
  it("cancel first: the late yes is told the call-out was withdrawn and nothing is booked", async () => {
    const { h, id, minh } = await connected();
    await h.coord.cancel({ campaignId: id, caregiverId: "cg_lan" });
    expect(await h.coord.accept({ attemptId: minh })).toEqual({ kind: "closed", status: "CANCELLED" });
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ status: "scheduled", assignee_id: "cg_lan" });
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "CANCELLED", folded: "CANCELLED" });
  });

  it("accept first: the caller's cancel is too late and the booking stands", async () => {
    const { h, id, minh } = await connected();
    await h.coord.accept({ attemptId: minh });
    expect(await h.coord.cancel({ campaignId: id, caregiverId: "cg_lan" })).toEqual({ ok: false, error: "too_late" });
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ status: "covered", assignee_id: "cg_minh" });
    expect(h.status(id)).toBe("FILLED");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });
});

describe("decline, partial, opt-out", () => {
  it("a decline with an availability change proposes a rule; the next wave starts once the wave has decided", async () => {
    const { h, id, minh, grace, rosa } = await connected();
    const r = await h.coord.decline({ attemptId: minh, reason: "can't do mornings now", availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: "2027-03-01" } });
    expect(r.proposalId).toMatch(/^pr_/);
    const proposals = new ProposalsRepo(h.db);
    expect(proposals.list("demo", "proposed").map((p) => p.sentence)).toEqual(["Don't offer Minh shifts between 06:00 and 12:00 until 2027-03-01."]);
    expect(new RulesRepo(h.db).currentVersion("demo")).toBe(1);
    expect(h.coord.board(id).proposals).toHaveLength(1);
    await h.coord.decline({ attemptId: rosa, reason: null });
    expect(h.coord.board(id).wave).toBe(1);
    await h.dialer.hangup(grace);
    await h.clock.advance(sec(1));
    expect(h.coord.board(id).wave).toBe(2);
    expect(proposals.confirm({ id: r.proposalId!, author: "dana", now: h.clock.now() })).toBe(2);
    expect(new RulesRepo(h.db).ruleSet("demo").rules.some((x) => x.subjectId === "cg_minh" && x.type === "caregiver_unavailable")).toBe(true);
    const sm = h.statusMatchesBoard(id);
    expect(sm.stored).toBe(sm.folded);
  });

  it("a decline from a held caregiver withdraws the yes: the hold is released, waves resume, nobody is booked", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("book")] });
    await h.coord.accept({ attemptId: minh });
    const r = await h.coord.decline({ attemptId: minh, reason: "changed my mind" });
    expect(r).toMatchObject({ result: "hold_withdrawn", recorded: true, laneState: "held", proposalId: null });
    await h.clock.advance(sec(4));
    const b = h.coord.board(id);
    expect([b.status, b.pending, b.wave]).toEqual(["DIALING", null, 2]);
    expect(b.lanes.find((l) => l.firstName === "Minh")?.state).toBe("declined");
    expect(b.timeline.map((t) => t.text)).toContain("Stopped holding the shift for Minh: Minh changed their mind.");
    expect(await h.coord.approve({ campaignId: id })).toEqual({ kind: "no_hold" });
    await h.clock.advance(sec(15 * 60)); // the onTimeout "book" timer must not book them either
    expect(h.coord.board(id).receipt).toBeNull();
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toMatchObject({ status: "open", assignee_id: null });
    expect(h.statusMatchesBoard(id).stored).toBe(h.statusMatchesBoard(id).folded);
  });

  it("a decline from a booked caregiver does not unbook them: it flags the scheduler instead", async () => {
    const { h, id, minh } = await connected();
    await h.coord.accept({ attemptId: minh });
    const outcomes = () => h.types(id).filter((t) => t === "attempt.outcome").length;
    const n = outcomes();
    const r = await h.coord.decline({ attemptId: minh, reason: "can't make it" });
    expect(r).toMatchObject({ result: "already_booked", recorded: false, laneState: "won" });
    expect(outcomes()).toBe(n);
    const b = h.coord.board(id);
    expect([b.status, b.receipt?.firstName, b.lanes.find((l) => l.firstName === "Minh")?.state]).toEqual(["FILLED", "Minh", "won"]);
    const flag = "Minh says they can't make the shift they were booked for; Dana needs to follow up.";
    expect(b.flags.map((f) => f.text)).toEqual([flag]);
    expect(b.timeline.map((t) => t.text)).toContain(flag);
    expect(b.callerHears?.text).toBe("Minh is covering Mrs. Alvarez at 8 a.m. You're all set."); // the caller's ticker is untouched
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toMatchObject({ status: "covered", assignee_id: "cg_minh" });
    await h.coord.decline({ attemptId: minh, reason: "again" });
    expect(h.types(id).filter((t) => t === "scheduler.flag")).toHaveLength(1); // a repeat does not flag twice
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });

  it("a booked caregiver's availability change still becomes a proposal", async () => {
    const { h, id, minh } = await connected();
    await h.coord.accept({ attemptId: minh });
    const r = await h.coord.decline({ attemptId: minh, reason: "mornings are hard now", availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: null } });
    expect(r).toMatchObject({ result: "already_booked", recorded: false, proposalId: expect.stringMatching(/^pr_/) });
    expect(h.coord.board(id).proposals.map((p) => p.sentence)).toEqual(["Don't offer Minh shifts between 06:00 and 12:00."]);
    expect(h.coord.board(id).status).toBe("FILLED");
  });

  it("a decline on any other decided lane is only noted", async () => {
    const { h, id, minh, rosa } = await connected();
    await h.coord.accept({ attemptId: minh });
    await h.clock.advance(sec(1));
    const r = await h.coord.decline({ attemptId: rosa, reason: null });
    expect(r).toMatchObject({ result: "noted", recorded: false, laneState: "lost_race" });
    expect(h.coord.board(id).lanes.find((l) => l.firstName === "Rosa")?.state).toBe("lost_race");
  });

  it("records partial offers and hands them to the scheduler when the waves run out (ruling R8)", async () => {
    const { h, id, minh, rosa } = await connected();
    expect(await h.coord.partial({ attemptId: rosa, startAt: "2026-12-10T12:00:00Z", endAt: "2026-12-10T15:00:00Z" })).toEqual({ ok: false, error: "outside_shift" });
    const ok = await h.coord.partial({ attemptId: rosa, startAt: "2026-12-10T14:00:00Z", endAt: "2026-12-10T17:00:00Z" });
    expect(ok).toMatchObject({ ok: true });
    await h.coord.decline({ attemptId: minh, reason: null });
    await h.clock.advance(sec(120));
    const b = h.coord.board(id);
    expect(b.partialOffers.map((o) => [o.firstName, o.startAt, o.endAt])).toEqual([["Rosa", "2026-12-10T14:00:00.000Z", "2026-12-10T17:00:00.000Z"]]);
    expect(h.status(id)).toBe("PARTIAL_PENDING");
    expect(b.escalation).toBeNull();
    expect(b.timeline.map((t) => t.text)).toContain("Rosa can do 9:00 a.m.–12:00 p.m.");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "PARTIAL_PENDING", folded: "PARTIAL_PENDING" });
  });

  it("an opt-out takes effect at once, is recorded as an applied rule, and is never dialed again", async () => {
    const { h, id, minh } = await connected();
    await h.coord.optOut({ attemptId: minh });
    expect(h.db.prepare("SELECT calls_opt_in FROM caregivers WHERE id = 'cg_minh'").get()).toEqual({ calls_opt_in: 0 });
    expect(new RulesRepo(h.db).ruleSet("demo").rules.find((r) => r.id === "r_cg_minh_no_calls")).toBeTruthy();
    expect(new ProposalsRepo(h.db).list("demo").map((p) => [p.source, p.status, p.appliedVersion])).toEqual([["opt_out", "applied", 2]]);
    expect(h.coord.board(id).optedOut).toEqual(["cg_minh"]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: h.status(id), folded: h.status(id) });
    // B1: start the second campaign after quiet hours (06:00 local = 11:00Z) so the lanes are not empty for the wrong reason.
    await h.clock.advanceTo(new Date("2026-12-10T11:30:00Z"));
    const other = h.callout("sh_lan_2");
    await h.coord.start(other);
    const ob = h.coord.board(other);
    expect(ob.lanes.length).toBeGreaterThan(0);
    expect(ob.lanes.map((l) => l.caregiverId)).not.toContain("cg_minh");
    expect(ob.excluded.find((x) => x.caregiverId === "cg_minh")).toMatchObject({ reason: "not opted in to calls" });
    expect(h.statusMatchesBoard(other)).toEqual({ stored: h.status(other), folded: h.status(other) });
  });
});

describe("approval holds (ask-first)", () => {
  it("holds for the first yes, wraps up the others, resumes waves on rejection, books on approval", async () => {
    const { h, id, minh, rosa } = await connected({ rules: [askFirst("keep_waiting")] });
    expect(await h.coord.accept({ attemptId: minh })).toMatchObject({ kind: "pending_approval", holdUntil: "2026-12-10T10:12:04.000Z" });
    await h.clock.advance(sec(1));
    let b = h.coord.board(id);
    expect([b.status, b.pending?.firstName, b.callerHears?.text]).toEqual(["PENDING_APPROVAL", "Minh", "Minh said yes; I'm confirming with Dana."]);
    expect(b.lanes.map((l) => [l.firstName, l.state])).toEqual([["Minh", "held"], ["Grace", "cancelled"], ["Rosa", "lost_race"]]);
    expect(h.wrapUps).toEqual([{ attemptId: rosa, reason: "held" }]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "PENDING_APPROVAL", folded: "PENDING_APPROVAL" });

    expect(await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" })).toEqual({ released: true });
    await h.clock.advance(sec(4));
    b = h.coord.board(id);
    expect([b.status, b.wave, b.lanes.find((l) => l.firstName === "Minh")?.state]).toEqual(["DIALING", 2, "released"]);

    const fatima = h.attemptOf(id, "Fatima");
    await h.dialer.deliver(fatima, { kind: "answered", by: "human" });
    await h.coord.accept({ attemptId: fatima });
    expect(await h.coord.approve({ campaignId: id })).toMatchObject({ kind: "won" });
    b = h.coord.board(id);
    expect([b.status, b.receipt?.firstName, b.receipt?.via]).toEqual(["FILLED", "Fatima", "approval"]);
    expect(b.timeline.slice(-3).map((t) => t.text)).toEqual([
      "You confirmed Fatima; booked for Mrs. Alvarez.",
      "Will call Fatima back to confirm: “Good news, Fatima: Dana confirmed it, so you're booked for Mrs. Alvarez today at 8 a.m.”",
      "Will let Sofia know: “Lan can't make it today, so Fatima will be with Mrs. Alvarez at 8 a.m.”",
    ]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });

  it("books on timeout when the rule says so", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("book")] });
    await h.coord.accept({ attemptId: minh });
    await h.clock.advance(sec(10 * 60 + 1));
    expect(h.coord.board(id).receipt).toMatchObject({ firstName: "Minh", via: "timeout" });
    expect(h.status(id)).toBe("FILLED");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });

  it("never books a needs-approval caregiver on timeout, even when the rule says book", async () => {
    const h = harness({ scripts: { cg_minh: answer() }, rules: [askFirst("book")] });
    const armed: number[] = [];
    const setTimer = h.clock.setTimer.bind(h.clock);
    h.clock.setTimer = (at, fn) => { armed.push(at.getTime()); return setTimer(at, fn); };
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(4));
    // Minh picks up while under the overtime threshold; by the time he says yes he would be over it (needs approval).
    h.db.prepare("UPDATE caregivers SET weekly_hours_scheduled = 38 WHERE id = 'cg_minh'").run();
    const out = await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    expect(out).toMatchObject({ kind: "pending_approval", onTimeout: "keep_waiting" });
    await h.clock.advance(sec(10 * 60 + 5));
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ status: "open", assignee_id: null });
    // Still held, never booked; the escalation deadline (10:10) passed during the hold, so the scheduler was told (I4).
    expect(h.coord.board(id).pending?.firstName).toBe("Minh");
    expect(h.coord.board(id).escalation?.reason).toBe("approval_pending");
    expect(h.coord.board(id).receipt).toBeNull();
    expect(armed).not.toContain(Date.parse((out as { holdUntil: string }).holdUntil));
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "ESCALATED", folded: "ESCALATED" });
  });

  it("keeps waiting when the rule says so, without spinning, until the shift starts", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("keep_waiting")] });
    await h.coord.accept({ attemptId: minh });
    await h.clock.advance(sec(30 * 60));
    // Still held and no new wave; the deadline passed during the hold, so the scheduler was told (I4).
    expect(h.status(id)).toBe("ESCALATED");
    expect([h.coord.board(id).pending?.firstName, h.coord.board(id).escalation?.reason, h.coord.board(id).wave]).toEqual(["Minh", "approval_pending", 1]);
    await h.clock.advanceTo(new Date("2026-12-10T13:00:00Z"));
    expect(h.status(id)).toBe("UNFILLED");
    expect(h.db.prepare("SELECT held_for FROM campaigns WHERE id = ?").get(id)).toEqual({ held_for: null });
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "UNFILLED", folded: "UNFILLED" });
  });
});

describe("a hold ends no later than the shift's start (owner, 2026-12-12)", () => {
  const longAskFirst = (onTimeout: "book" | "keep_waiting"): Rule => ({ id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 240, onTimeout } });
  const START = "2026-12-10T13:00:00.000Z"; // sh_lan_1, 8 a.m. in New York

  it("a timeout that would run past the start is cut to the start, on the outcome and on the Board", async () => {
    const { h, id, minh } = await connected({ rules: [longAskFirst("keep_waiting")] });
    expect(await h.coord.accept({ attemptId: minh })).toMatchObject({ kind: "pending_approval", holdUntil: START });
    expect(h.coord.board(id).pending?.holdUntil).toBe(START);
    expect(h.db.prepare("SELECT held_until FROM campaigns WHERE id = ?").get(id)).toEqual({ held_until: START });
  });

  it("a hold that books on timeout books the yes at the start, never closing the shift unfilled", async () => {
    const { h, id, minh } = await connected({ rules: [longAskFirst("book")] });
    await h.coord.accept({ attemptId: minh });
    await h.clock.advanceTo(new Date(START));
    expect(h.coord.board(id).receipt).toMatchObject({ firstName: "Minh", via: "timeout" });
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });

});

describe("fix round 1", () => {
  it("a rejected caregiver cannot take the hold back, even when the rule books on timeout", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("book")], scripts: { cg_minh: answer(), cg_rosa: answer(), cg_fatima: answer() } });
    await h.coord.accept({ attemptId: minh });
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    await h.clock.advance(sec(4));
    const wave2 = () => h.coord.board(id).lanes.filter((l) => l.wave === 2).map((l) => [l.firstName, l.state]);
    expect(wave2().length).toBeGreaterThan(0);
    const before = wave2();
    expect(await h.coord.accept({ attemptId: minh })).toEqual({ kind: "lost", winnerFirstName: null });
    expect(wave2()).toEqual(before);
    expect(h.coord.board(id).lanes.find((l) => l.attemptId === minh)?.state).toBe("released");
    await h.clock.advance(sec(11 * 60));
    expect(h.coord.board(id).receipt).toBeNull();
    expect(h.db.prepare("SELECT status FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ status: "open" });
    expect(h.statusMatchesBoard(id).stored).toBe(h.statusMatchesBoard(id).folded);
  });

  it("partial is refused on lanes that are already decided", async () => {
    const { h, id, minh, rosa } = await connected({ rules: [askFirst("keep_waiting")] });
    await h.coord.accept({ attemptId: minh });
    const win = { startAt: "2026-12-10T14:00:00Z", endAt: "2026-12-10T17:00:00Z" };
    expect(await h.coord.partial({ attemptId: minh, ...win })).toEqual({ ok: false, error: "not_open" });
    expect(await h.coord.partial({ attemptId: rosa, ...win })).toEqual({ ok: false, error: "not_open" });
    await h.clock.advance(sec(1));
    expect(h.db.prepare("SELECT COUNT(*) AS n FROM partial_offers").get()).toEqual({ n: 0 });
    expect(h.coord.board(id).lanes.map((l) => [l.firstName, l.state])).toEqual([["Minh", "held"], ["Grace", "cancelled"], ["Rosa", "lost_race"]]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "PENDING_APPROVAL", folded: "PENDING_APPROVAL" });
  });

  it("an opt-out retried changes nothing the second time", async () => {
    const { h, id, minh } = await connected();
    await h.coord.optOut({ attemptId: minh });
    await h.coord.optOut({ attemptId: minh });
    expect(new RulesRepo(h.db).currentVersion("demo")).toBe(2);
    expect(new ProposalsRepo(h.db).list("demo")).toHaveLength(1);
    expect(h.types(id).filter((t) => t === "caregiver.opted_out")).toHaveLength(1);
    expect(h.types(id).filter((t) => t === "attempt.outcome")).toHaveLength(1);
  });

  it("a decline on a decided lane still records the proposal; an invalid change is reported and the decline stands", async () => {
    const errors: [unknown, string][] = [];
    const { h, id, minh, rosa } = await connected({ onError: (e: unknown, w: string) => { errors.push([e, w]); } });
    await h.coord.accept({ attemptId: minh });
    const outcomes = () => h.types(id).filter((t) => t === "attempt.outcome").length;
    const n = outcomes();
    const r = await h.coord.decline({ attemptId: rosa, reason: null, availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: null } });
    expect(r.proposalId).toMatch(/^pr_/);
    expect(outcomes()).toBe(n);
    expect(new ProposalsRepo(h.db).list("demo", "proposed")).toHaveLength(1);

    const h2 = harness({ scripts: { cg_minh: answer() }, onError: (e: unknown, w: string) => { errors.push([e, w]); } });
    const id2 = h2.callout();
    await h2.coord.start(id2);
    await h2.clock.advance(sec(4));
    const m2 = h2.attemptOf(id2, "Minh");
    const bad = await h2.coord.decline({ attemptId: m2, reason: "no", availabilityChange: { windows: [{ start: "bogus", end: "x" }], until: null } });
    expect(bad).toMatchObject({ proposalId: null, result: "declined" });
    expect(errors.map(([, w]) => w)).toEqual(["decline"]);
    expect(h2.coord.board(id2).lanes.find((l) => l.attemptId === m2)?.state).toBe("declined");
    expect(new ProposalsRepo(h2.db).list("demo")).toEqual([]);
  });

  it("an accept while the shift is held for someone else is told it was held, not booked", async () => {
    const { h, id, rosa } = await connected({ rules: [askFirst("keep_waiting")] });
    acceptShift(h.db, { campaignId: id, caregiverId: "cg_minh", attemptId: null, now: h.clock.now(), tz: "America/New_York" });
    expect(await h.coord.accept({ attemptId: rosa })).toEqual({ kind: "lost", winnerFirstName: null });
    expect(h.coord.board(id).timeline.map((t) => t.text)).toContain("Told Rosa someone else just said yes, so Rosa isn't needed for now."); // never "taken" while only held (review I1)
  });

  it("the timeout re-checks the hold at fire time and never books someone who now needs approval", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("book")], maxTalkMs: 3_600_000 });
    expect(await h.coord.accept({ attemptId: minh })).toMatchObject({ kind: "pending_approval", onTimeout: "book" });
    await h.clock.advance(sec(9 * 60)); // later lane timers have all fired; the hold timer is still armed
    h.db.prepare("UPDATE caregivers SET weekly_hours_scheduled = 38 WHERE id = 'cg_minh'").run();
    await h.clock.advance(sec(70));
    expect(h.coord.board(id).receipt).toBeNull();
    expect(h.db.prepare("SELECT status FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ status: "open" });
    // The 10:10 deadline fell inside the hold: escalated with the hold still in place (I4).
    expect(h.coord.board(id).pending?.firstName).toBe("Minh");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "ESCALATED", folded: "ESCALATED" });
  });

  it("approving a hold that turned ineligible releases it and resumes the waves", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("keep_waiting")] });
    await h.coord.accept({ attemptId: minh });
    h.db.prepare("UPDATE caregivers SET active = 0 WHERE id = 'cg_minh'").run();
    expect(await h.coord.approve({ campaignId: id })).toMatchObject({ kind: "ineligible" });
    await h.clock.advance(sec(1));
    const b = h.coord.board(id);
    expect([b.status, b.wave, b.lanes.find((l) => l.attemptId === minh)?.state]).toEqual(["DIALING", 2, "released"]);
    const sm = h.statusMatchesBoard(id);
    expect(sm.stored).toBe(sm.folded);
  });
});

describe("follow-up calls for a caregiver who was put on hold (I3)", () => {
  const planned = (h: ReturnType<typeof harness>, id: string) => h.events.forCampaign(id).flatMap((e) => (e.type === "followup.planned" ? [[e.kind, e.to, e.line]] : []));
  const noLeak = (line: string) => {
    expect(line).not.toMatch(/sick|ill|unwell/i);
    expect(line).not.toContain("214 Pine");
  };

  it("approval: the held caregiver is called back once to hear they are booked", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("keep_waiting")] });
    await h.coord.accept({ attemptId: minh });
    expect(planned(h, id)).toEqual([]);
    await h.coord.approve({ campaignId: id });
    const p = planned(h, id);
    expect(p.map(([k, to]) => [k, to])).toEqual([["replacement", "Minh"], ["family", "Sofia"]]);
    expect(p[0]![2]).toBe("Good news, Minh: Dana confirmed it, so you're booked for Mrs. Alvarez today at 8 a.m.");
    noLeak(p[0]![2]!);
    expect(h.coord.board(id).timeline.map((t) => t.text)).toContain(
      "Will call Minh back to confirm: “Good news, Minh: Dana confirmed it, so you're booked for Mrs. Alvarez today at 8 a.m.”",
    );
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });

  it("timeout that books: the held caregiver is called back once", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("book")] });
    await h.coord.accept({ attemptId: minh });
    await h.clock.advance(sec(10 * 60 + 1));
    const p = planned(h, id);
    expect(p.map(([k, to]) => [k, to])).toEqual([["replacement", "Minh"], ["family", "Sofia"]]);
    expect(p[0]![2]).toBe("Good news, Minh: no one objected in time, so you're booked for Mrs. Alvarez today at 8 a.m.");
    noLeak(p[0]![2]!);
  });

  it("auto mode: no replacement call, the caregiver heard 'booked' on the line", async () => {
    const { h, id, minh } = await connected();
    await h.coord.accept({ attemptId: minh });
    expect(planned(h, id).map(([k]) => k)).toEqual(["family"]);
  });

  it("rejection: the held caregiver is told once that the hold ended", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("keep_waiting")] });
    await h.coord.accept({ attemptId: minh });
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    await h.clock.advance(sec(4));
    const p = planned(h, id);
    expect(p).toEqual([["hold_released", "Minh", "Thanks for saying yes, Minh. Mrs. Alvarez's shift won't go ahead with you after all, so you're free."]]);
    noLeak(p[0]![2]!);
    expect(h.coord.board(id).timeline.map((t) => t.text)).toContain(
      "Will let Minh know the hold ended: “Thanks for saying yes, Minh. Mrs. Alvarez's shift won't go ahead with you after all, so you're free.”",
    );
    expect(h.statusMatchesBoard(id).stored).toBe(h.statusMatchesBoard(id).folded);
  });

  it("the caller cancels during the hold: the hold is cleared and the held caregiver is told once", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("keep_waiting")] });
    await h.coord.accept({ attemptId: minh });
    expect((await h.coord.cancel({ campaignId: id, caregiverId: "cg_lan" })).ok).toBe(true);
    expect(planned(h, id).map(([k, to]) => [k, to])).toEqual([["hold_released", "Minh"]]);
    // Minor 6: nothing stale is left behind.
    expect(h.db.prepare("SELECT status, held_for, held_until FROM campaigns WHERE id = ?").get(id)).toEqual({ status: "CANCELLED", held_for: null, held_until: null });
    expect(h.db.prepare("SELECT status FROM attempts WHERE id = ?").get(minh)).toEqual({ status: "released" });
    const b = h.coord.board(id);
    expect([b.pending, b.lanes.find((l) => l.firstName === "Minh")?.state]).toEqual([null, "released"]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "CANCELLED", folded: "CANCELLED" });
  });

  it("the shift starts during the hold: the held caregiver is told once", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("keep_waiting")] });
    await h.coord.accept({ attemptId: minh });
    await h.clock.advanceTo(new Date("2026-12-10T13:00:00Z"));
    expect(planned(h, id).map(([k, to]) => [k, to])).toEqual([["hold_released", "Minh"]]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "UNFILLED", folded: "UNFILLED" });
  });
});

describe("the escalation deadline still runs while a hold exists (I4)", () => {
  it("a keep-waiting hold escalates at the deadline, says an approval is pending, and can still be approved", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("keep_waiting")] });
    const watch = watchStoredStatus(h.events, h.db);
    await h.coord.accept({ attemptId: minh });
    expect(h.coord.board(id).escalateAt).toBe("2026-12-10T10:10:00.000Z");
    await h.clock.advanceTo(new Date("2026-12-10T10:10:00Z"));
    const b = h.coord.board(id);
    expect(b.escalation).toEqual({ reason: "approval_pending", at: "2026-12-10T10:10:00.000Z" });
    expect(b.timeline.map((t) => t.text)).toContain("Needs you: time ran out while a yes waits for you to confirm.");
    expect(b.callerHears?.text).toBe("Minh said yes and is waiting for Dana's okay; I've passed this to Dana.");
    expect(b.pending?.firstName).toBe("Minh");
    expect(h.status(id)).toBe("ESCALATED");
    // No new wave while held and escalated.
    await h.clock.advance(sec(5 * 60));
    expect(h.coord.board(id).wave).toBe(1);
    expect(await h.coord.approve({ campaignId: id })).toMatchObject({ kind: "won" });
    expect(h.status(id)).toBe("FILLED");
    expect(watch.mismatches).toEqual([]);
  });

  it("a held caregiver who became ineligible is released (and told), then the campaign escalates", async () => {
    const { h, id, minh } = await connected({ rules: [askFirst("book")] });
    const watch = watchStoredStatus(h.events, h.db);
    await h.coord.accept({ attemptId: minh });
    h.db.prepare("UPDATE caregivers SET active = 0 WHERE id = 'cg_minh'").run();
    // The next decision (Grace's ring timeout at 10:02:25) finds Minh ineligible, releases him, and the waves resume.
    await h.clock.advanceTo(new Date("2026-12-10T10:10:00Z"));
    const types = h.types(id);
    expect(types.indexOf("campaign.hold_released")).toBeGreaterThan(-1);
    expect(types.indexOf("campaign.hold_released")).toBeLessThan(types.indexOf("campaign.escalated"));
    const b = h.coord.board(id);
    expect(b.pending).toBeNull();
    expect(b.lanes.find((l) => l.firstName === "Minh")?.state).toBe("released");
    expect(b.followups.map((f) => [f.kind, f.to])).toEqual([["hold_released", "Minh"]]);
    expect(b.lanes.find((l) => l.firstName === "Minh")?.reason).toBe("inactive");
    expect(b.wave).toBe(2);
    expect(b.escalation?.reason).toBe("waves_exhausted");
    expect(h.db.prepare("SELECT held_for FROM campaigns WHERE id = ?").get(id)).toEqual({ held_for: null });
    expect(h.status(id)).toBe("ESCALATED");
    expect(b.receipt).toBeNull();
    expect(watch.mismatches).toEqual([]);
  });
});

describe("calls that stay on the line (minor 2, 3) and offers after a booking (minor 9)", () => {
  it("an undecided call that reaches the talk limit is hung up and recorded as talk_limit, not as no answer", async () => {
    const h = harness({ scripts: { cg_minh: answer() }, maxTalkMs: 60_000 });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(3 + 60 + 1));
    const minh = h.coord.board(id).lanes.find((l) => l.firstName === "Minh")!;
    expect([minh.state, minh.endedAt]).toEqual(["talk_limit", "2026-12-10T10:03:03.000Z"]);
    expect(h.coord.board(id).timeline.map((t) => t.text)).toContain("The call with Minh ran long and ended.");
    expect(h.db.prepare("SELECT status, ended_at FROM attempts WHERE id = ?").get(minh.attemptId)).toEqual({ status: "talk_limit", ended_at: "2026-12-10T10:03:03.000Z" });
    expect(h.dialer.hungUp).toContain(minh.attemptId);
  });

  it("decided lanes still on the phone (won, declined, partial, held) get the talk-limit backstop; the outcome stays", async () => {
    const h = harness({ scripts: { cg_minh: answer(), cg_grace: answer(), cg_rosa: answer() }, maxTalkMs: 60_000, rules: [askFirst("keep_waiting")] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(4));
    const [minh, grace, rosa] = ["Minh", "Grace", "Rosa"].map((n) => h.attemptOf(id, n)) as [string, string, string];
    await h.coord.decline({ attemptId: grace, reason: "busy" });
    await h.coord.partial({ attemptId: rosa, startAt: "2026-12-10T14:00:00Z", endAt: "2026-12-10T17:00:00Z" });
    await h.coord.accept({ attemptId: minh }); // held
    // Nobody hangs up: all three stay on the line.
    await h.clock.advance(sec(60));
    const lanes = h.coord.board(id).lanes.filter((l) => l.wave === 1).map((l) => [l.firstName, l.state, l.endedAt !== null]);
    expect(lanes).toEqual([["Minh", "held", true], ["Grace", "declined", true], ["Rosa", "partial", true]]);
    expect(h.db.prepare("SELECT caregiver_id, status FROM attempts WHERE campaign_id = ? AND wave = 1 AND ended_at IS NOT NULL ORDER BY rank").all(id))
      .toEqual([{ caregiver_id: "cg_minh", status: "pending_approval" }, { caregiver_id: "cg_grace", status: "declined" }, { caregiver_id: "cg_rosa", status: "partial" }]);
    expect(h.dialer.hungUp).toEqual(expect.arrayContaining([minh, grace, rosa]));
    expect(h.statusMatchesBoard(id).stored).toBe(h.statusMatchesBoard(id).folded);
  });

  it("the winner's call gets the backstop too, so no attempt stays open forever", async () => {
    const h = harness({ scripts: { cg_minh: answer() }, maxTalkMs: 60_000 });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(4));
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    await h.clock.advance(sec(60));
    const minh = h.coord.board(id).lanes.find((l) => l.firstName === "Minh")!;
    expect([minh.state, minh.endedAt !== null]).toEqual(["won", true]);
    expect(h.db.prepare("SELECT COUNT(*) n FROM attempts WHERE campaign_id = ? AND ended_at IS NULL").get(id)).toEqual({ n: 0 });
  });

  it("open partial offers are marked superseded once the shift is filled", async () => {
    const { h, id, minh, rosa } = await connected();
    const ok = await h.coord.partial({ attemptId: rosa, startAt: "2026-12-10T14:00:00Z", endAt: "2026-12-10T17:00:00Z" });
    expect(h.coord.board(id).partialOffers.map((o) => o.status)).toEqual(["open"]);
    await h.coord.accept({ attemptId: minh });
    expect(h.db.prepare("SELECT status FROM partial_offers WHERE id = ?").get((ok as { offerId: string }).offerId)).toEqual({ status: "superseded" });
    expect(h.coord.board(id).partialOffers.map((o) => [o.firstName, o.status])).toEqual([["Rosa", "superseded"]]);
  });
});
