import { describe, expect, it, vi } from "vitest";
import { wrapUpLine } from "../../src/conversation/lane-lines.js";
import { acceptShift } from "../../src/domain/booking.js";
import type { Rule } from "../../src/rules/catalog.js";
import { answer, harness, NOW, TZ } from "./harness.js";

const sec = (n: number) => n * 1000;

describe("start", () => {
  it("pins the rules version, ranks, saves the decision snapshot and dials the first wave", async () => {
    const h = harness();
    const id = h.callout();
    expect(await h.coord.start(id)).toEqual({ calling: ["Minh", "Grace", "Rosa"] });
    expect(h.types(id)).toEqual(["campaign.created", "campaign.ranked", "campaign.wave_started", "attempt.dialing", "attempt.dialing", "attempt.dialing"]);
    expect(h.db.prepare("SELECT status, rules_version, wave FROM campaigns WHERE id = ?").get(id)).toEqual({ status: "DIALING", rules_version: 1, wave: 1 });
    expect(h.dialer.dialed.map((r) => [r.caregiverId, r.to, r.ringTimeoutSeconds, r.playedByAi])).toEqual([
      ["cg_minh", "+15550100002", 25, true], ["cg_grace", "+15550100004", 25, true], ["cg_rosa", "+15550100003", 25, true],
    ]);
    const b = h.coord.board(id);
    expect(b).toMatchObject({ status: "DIALING", rulesVersion: 1, escalateAt: "2026-12-10T10:10:00.000Z", wave: 1 });
    expect(b.lanes.map((l) => [l.firstName, l.state, l.ringTimeoutAt])).toEqual([
      ["Minh", "dialing", "2026-12-10T10:02:25.000Z"], ["Grace", "dialing", "2026-12-10T10:02:25.000Z"], ["Rosa", "dialing", "2026-12-10T10:02:25.000Z"],
    ]);
    expect((h.db.prepare("SELECT COUNT(*) n FROM decision_traces WHERE campaign_id = ?").get(id) as { n: number }).n).toBe(1);
    expect(h.db.prepare("SELECT count FROM offers_ledger WHERE caregiver_id = 'cg_minh'").get()).toEqual({ count: 1 });
    expect(h.heard.map((e) => e.type).slice(0, 2)).toEqual(["campaign.created", "campaign.ranked"]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "DIALING", folded: "DIALING" });
  });

  it("is idempotent", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    expect(await h.coord.start(id)).toEqual({ calling: [] });
    expect(h.dialer.dialed).toHaveLength(3);
  });

  it("escalates at once when the rules exclude everyone (Review Focus)", async () => {
    const portuguese: Rule = { id: "r_pt", scope: "client", subjectId: "cl_alvarez", type: "language_required", params: { languages: ["pt"] } };
    const h = harness({ rules: [portuguese] });
    const id = h.callout();
    expect(await h.coord.start(id)).toEqual({ calling: [] });
    expect(h.dialer.dialed).toEqual([]);
    expect(h.status(id)).toBe("ESCALATED");
    expect(h.coord.board(id).escalation).toEqual({ reason: "no_candidates", at: NOW.toISOString() });
    expect(h.coord.board(id).callerHears?.text).toBe("I've passed this to Dana, who will take it from here.");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "ESCALATED", folded: "ESCALATED" });
  });
});

describe("waves", () => {
  it("moves to the next wave when one ends, then escalates when waves run out, then goes unfilled at shift start", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(26));
    expect(h.coord.board(id).lanes.map((l) => [l.firstName, l.wave, l.state])).toEqual([
      ["Minh", 1, "no_answer"], ["Grace", 1, "no_answer"], ["Rosa", 1, "no_answer"],
      ["Fatima", 2, "ringing"], ["Nadia", 2, "ringing"], ["Ivan", 2, "ringing"],
    ]);
    await h.clock.advance(sec(30));
    expect(h.status(id)).toBe("ESCALATED");
    expect(h.coord.board(id).escalation?.reason).toBe("waves_exhausted");
    expect(h.dialer.dialed).toHaveLength(6);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "ESCALATED", folded: "ESCALATED" });
    await h.clock.advanceTo(new Date("2026-12-10T13:00:00Z"));
    expect(h.status(id)).toBe("UNFILLED");
    expect(h.coord.board(id).timeline.at(-1)?.text).toBe("The shift started without cover.");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "UNFILLED", folded: "UNFILLED" });
  });

  it("re-checks each candidate before dialing and skips who can no longer be called", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    h.db.prepare("UPDATE caregivers SET calls_opt_in = 0 WHERE id = 'cg_fatima'").run();
    await h.clock.advance(sec(26));
    const b = h.coord.board(id);
    expect(b.skipped).toEqual([{ caregiverId: "cg_fatima", firstName: "Fatima", reason: "not opted in to calls" }]);
    expect(b.lanes.filter((l) => l.wave === 2).map((l) => l.firstName)).toEqual(["Nadia", "Ivan", "Keisha"]);
  });

  it("escalates on the deadline while a wave is still talking, and starts no new wave after (ruling R6)", async () => {
    const h = harness({ scripts: { cg_minh: answer() }, maxTalkMs: 3_600_000 });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(60));
    expect(h.coord.board(id).wave).toBe(1);
    await h.clock.advanceTo(new Date("2026-12-10T10:10:00Z"));
    expect(h.coord.board(id).escalation).toEqual({ reason: "timer", at: "2026-12-10T10:10:00.000Z" });
    await h.coord.hangUpLane(h.attemptOf(id, "Minh"));
    await h.clock.advance(sec(1));
    expect(h.coord.board(id).wave).toBe(1);
    expect(h.status(id)).toBe("ESCALATED");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "ESCALATED", folded: "ESCALATED" });
  });
});

describe("dialer callbacks (Review Focus: duplicate and late callbacks)", () => {
  it("records each callback once, even when every webhook arrives twice or late", async () => {
    const h = harness({ echo: true, scripts: { cg_minh: { kind: "answer", by: "human", ringMs: 3000, hangupAfterMs: 5000 }, cg_grace: { kind: "busy" } } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(10));
    const per = (attemptId: string) => h.events.forCampaign(id).filter((e) => "attemptId" in e && e.attemptId === attemptId).map((e) => e.type);
    const minh = h.attemptOf(id, "Minh");
    const grace = h.attemptOf(id, "Grace");
    expect(per(minh)).toEqual(["attempt.dialing", "attempt.ringing", "attempt.answered", "attempt.ended"]);
    expect(per(grace)).toEqual(["attempt.dialing", "attempt.ringing", "attempt.ended"]);
    expect(h.answered.filter((a) => a.attemptId === minh)).toHaveLength(1);
    await h.dialer.deliver(grace, { kind: "ended", result: "completed" });
    await h.dialer.deliver(grace, { kind: "answered", by: "human" });
    await h.dialer.deliver("att_unknown", { kind: "ended", result: "busy" });
    expect(per(grace)).toEqual(["attempt.dialing", "attempt.ringing", "attempt.ended"]);
    expect(h.coord.board(id).lanes.find((l) => l.attemptId === grace)?.state).toBe("busy");
  });

  it("treats a leg that never calls back as no_response after the backstop, and a dial error as failed", async () => {
    const h = harness({ scripts: { cg_minh: { kind: "silent" }, cg_grace: { kind: "dial_error", error: "invalid number" } } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(1));
    expect(h.coord.board(id).lanes.find((l) => l.firstName === "Grace")?.state).toBe("failed");
    await h.clock.advance(sec(25 + 15));
    const minh = h.coord.board(id).lanes.find((l) => l.firstName === "Minh")!;
    expect([minh.state, minh.endedAt]).toEqual(["no_response", "2026-12-10T10:02:40.000Z"]);
    expect(h.dialer.hungUp).toContain(minh.attemptId);
    expect(h.coord.board(id).wave).toBe(2);
  });

  it("changes nothing in the campaign when a callback arrives after it is filled (ruling A6)", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(5));
    const grace = h.attemptOf(id, "Grace");
    const won = acceptShift(h.db, { campaignId: id, caregiverId: "cg_rosa", attemptId: h.attemptOf(id, "Rosa"), now: h.clock.now(), tz: TZ });
    expect(won.kind).toBe("won");
    if (won.kind !== "won") throw new Error("setup: expected a win");
    // What Task 14 does after the booking: record the fill, so the fold shows Rosa as the winner.
    h.events.append({ sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "shift.filled", caregiverId: "cg_rosa", firstName: "Rosa", attemptId: h.attemptOf(id, "Rosa"), bookingId: won.bookingId, via: "auto" });
    const snap = () => ({
      campaign: h.db.prepare("SELECT status, wave, booking_id, filled_by, held_for FROM campaigns WHERE id = ?").get(id),
      shift: h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get(),
      wave: h.coord.board(id).wave,
      dialed: h.dialer.dialed.length,
    });
    await h.coord.advance(id);
    const before = snap();
    expect(before.campaign).toMatchObject({ status: "FILLED", filled_by: "cg_rosa" });
    const eventsBefore = h.events.forCampaign(id).length;
    const hungBefore = [...h.dialer.hungUp];
    await h.dialer.deliver(grace, { kind: "answered", by: "human" });
    await h.dialer.deliver(grace, { kind: "ended", result: "completed" });
    expect(snap()).toEqual(before);
    const fresh = h.events.forCampaign(id).slice(eventsBefore);
    expect(fresh.map((e) => [e.type, "attemptId" in e ? e.attemptId : null])).toEqual([["attempt.ended", grace]]);
    expect(h.answered.map((a) => a.firstName)).toEqual(["Minh"]);
    expect(h.dialer.hungUp).not.toContain(h.attemptOf(id, "Rosa"));
    expect(h.dialer.hungUp.slice(hungBefore.length)).toEqual([grace]); // the late leg only; the winner is never hung up
  });
});

describe("errors are never swallowed (ruling B6)", () => {
  const boom = { cg_minh: { kind: "silent" as const } };

  it("reaches an injected onError when a dial throws, and the lane ends as failed", async () => {
    const onError = vi.fn();
    const h = harness({ onError, scripts: boom });
    h.dialer.dial = async () => { throw new Error("carrier down"); };
    const id = h.callout();
    await h.coord.start(id);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "carrier down" }), "dial");
    const b = h.coord.board(id);
    expect(h.types(id).filter((t) => t === "campaign.wave_started")).toHaveLength(2);
    expect(b.lanes).toHaveLength(6);
    expect(new Set(b.lanes.map((l) => l.state))).toEqual(new Set(["failed"]));
    expect(b.escalation?.reason).toBe("waves_exhausted");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "ESCALATED", folded: "ESCALATED" });
  });

  it("logs to console.error by default", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const h = harness({ scripts: boom });
      h.dialer.dial = async () => { throw new Error("carrier down"); };
      const id = h.callout();
      await h.coord.start(id);
      expect(spy).toHaveBeenCalledWith("coordinator dial failed", expect.objectContaining({ message: "carrier down" }));
    } finally {
      spy.mockRestore();
    }
  });
});

describe("late and failing callbacks", () => {
  it("hangs up a late answer for a lane that already ended", async () => {
    const h = harness({ onError: () => undefined });
    h.dialer.dial = async () => { throw new Error("carrier down"); };
    const id = h.callout();
    await h.coord.start(id);
    const minh = h.attemptOf(id, "Minh");
    expect(h.coord.board(id).lanes.find((l) => l.attemptId === minh)?.state).toBe("failed");
    const events = h.events.forCampaign(id).length;
    await h.dialer.deliver(minh, { kind: "answered", by: "human" });
    expect(h.dialer.hungUp).toContain(minh);
    expect(h.events.forCampaign(id).length).toBe(events);
    expect(h.answered).toEqual([]);
  });

  it("reports a rejecting onAnswered hook and hangs the lane up", async () => {
    const onError = vi.fn();
    const h = harness({ onError, scripts: { cg_minh: answer() }, onAnswered: async () => { throw new Error("relay broke"); } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(5));
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "relay broke" }), "answered");
    expect(h.dialer.hungUp).toContain(h.attemptOf(id, "Minh"));
  });
});

describe("stored status follows the folded status", () => {
  it("escalation moves the stored status even from a state outside the dialing ones", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    h.db.prepare("UPDATE campaigns SET status = 'PENDING_APPROVAL' WHERE id = ?").run(id);
    await h.clock.advance(sec(60));
    expect(h.coord.board(id).escalation).toBeTruthy();
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "ESCALATED", folded: "ESCALATED" });
  });

  it("releases a stale hold with an event when the shift starts", async () => {
    const h = harness({ scripts: { cg_minh: answer() }, maxTalkMs: 86_400_000 });
    const id = h.callout();
    await h.coord.start(id);
    h.db.prepare("UPDATE campaigns SET held_for = 'cg_minh', held_until = ?, status = 'PENDING_APPROVAL' WHERE id = ?").run("2026-12-10T12:00:00.000Z", id);
    await h.clock.advanceTo(new Date("2026-12-10T13:00:00Z"));
    const t = h.types(id);
    expect(t.indexOf("campaign.hold_released")).toBeGreaterThan(-1);
    expect(t.indexOf("campaign.hold_released")).toBeLessThan(t.indexOf("campaign.unfilled"));
    expect(h.db.prepare("SELECT held_for FROM campaigns WHERE id = ?").get(id)).toEqual({ held_for: null });
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "UNFILLED", folded: "UNFILLED" });
  });
});

describe("cancel", () => {
  it("says not_found for an unknown campaign", async () => {
    const h = harness();
    expect(await h.coord.cancel({ campaignId: "cmp_nope", caregiverId: "cg_lan" })).toEqual({ ok: false, error: "not_found" });
  });

  it("keeps the max-talk timer for a leg that is still up when the hang-up throws", async () => {
    const onError = vi.fn();
    const h = harness({ onError, scripts: { cg_minh: answer() } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(5));
    const real = h.dialer.hangup.bind(h.dialer);
    let first = true;
    h.dialer.hangup = async (attemptId: string) => { if (first) { first = false; throw new Error("hangup failed"); } return real(attemptId); };
    await h.coord.cancel({ campaignId: id, caregiverId: "cg_lan" });
    const minh = h.attemptOf(id, "Minh");
    expect(h.coord.board(id).lanes.find((l) => l.attemptId === minh)?.state).toBe("talking");
    expect(h.clock.pending()).toBeGreaterThan(0);
    await h.clock.advance(sec(301));
    expect(h.coord.board(id).lanes.find((l) => l.attemptId === minh)?.endedAt).toBeTruthy();
    expect(h.dialer.live()).toEqual([]);
    expect(h.status(id)).toBe("CANCELLED");
  });

  it("hands the shift back to the caller, stops ringing legs and wraps up connected lanes", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(5));
    const heardBefore = h.heard.length;
    expect(await h.coord.cancel({ campaignId: id, caregiverId: "cg_lan" })).toEqual({ ok: true });
    await h.clock.advance(sec(1));
    expect(h.heard.slice(heardBefore).map((e) => e.type)).toContain("campaign.cancelled");
    expect(h.status(id)).toBe("CANCELLED");
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual({ status: "scheduled", assignee_id: "cg_lan" });
    expect(h.wrapUps).toEqual([{ attemptId: h.attemptOf(id, "Minh"), reason: "closed" }]);
    expect(h.coord.board(id).lanes.map((l) => [l.firstName, l.state])).toEqual([["Minh", "cancelled"], ["Grace", "cancelled"], ["Rosa", "cancelled"]]);
    expect(await h.coord.cancel({ campaignId: id, caregiverId: "cg_lan" })).toEqual({ ok: false, error: "too_late" });
    expect(h.clock.pending()).toBe(0);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "CANCELLED", folded: "CANCELLED" });
  });
});

describe("systemStop (Covered stops the calls itself, ruling R23)", () => {
  it("says false for an unknown campaign", async () => {
    const h = harness();
    expect(await h.coord.systemStop({ campaignId: "cmp_nope", reason: "x" })).toBe(false);
  });

  it("stops the calls with its reason: the shift stays as the call-out left it, nobody took the call-out back", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const id = h.callout();
    const before = h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get();
    await h.coord.start(id);
    await h.clock.advance(sec(5));
    expect(await h.coord.systemStop({ campaignId: id, reason: "this Try it run reached its time limit" })).toBe(true);
    await h.clock.advance(sec(1));
    const cancelled = h.events.forCampaign(id).filter((e) => e.type === "campaign.cancelled");
    expect(cancelled).toMatchObject([{ by: "system", reason: "this Try it run reached its time limit" }]);
    expect(h.status(id)).toBe("CANCELLED");
    // Not handed back to Lan: the shift is exactly as the call-out left it.
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toEqual(before);
    const text = h.coord.board(id).timeline.map((t) => t.text);
    expect(text).toContain("Covered stopped the calls: this Try it run reached its time limit.");
    expect(text.join("\n")).not.toContain("took the call-out back");
    // R27: the connected lane is wrapped up as stopped, and those words claim nothing about the shift.
    expect(h.wrapUps).toEqual([{ attemptId: h.attemptOf(id, "Minh"), reason: "stopped" }]);
    for (const spoke of [true, false]) {
      const said = wrapUpLine({ firstName: "Minh", agency: "Northfield Home Care", spoke, reason: h.wrapUps[0]!.reason as "stopped" });
      expect(said).toContain("I'm sorry, I have to stop here. Thanks for picking up, bye!");
      expect(said).not.toMatch(/isn't needed|no longer open/);
    }
    expect(h.coord.board(id).lanes.every((l) => l.endedAt)).toBe(true);
    expect(await h.coord.systemStop({ campaignId: id, reason: "again" })).toBe(false); // the first stop stands
    expect(h.events.forCampaign(id).filter((e) => e.type === "campaign.cancelled")).toHaveLength(1);
    expect(h.clock.pending()).toBe(0);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "CANCELLED", folded: "CANCELLED" });
  });

  it("a yes that reaches the coordinator just after the stop is told the calls stopped, never that the shift isn't needed", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(5));
    const minh = h.attemptOf(id, "Minh");
    expect(await h.coord.systemStop({ campaignId: id, reason: "this Try it run reached its time limit" })).toBe(true);
    // Minh's turn was already on its way to accept_shift when the run hit its limit.
    expect(await h.coord.accept({ attemptId: minh })).toEqual({ kind: "stopped" });
    await h.clock.advance(sec(1));
    expect(h.coord.board(id).timeline.map((t) => t.text).join("\n")).not.toMatch(/isn't needed|no longer open/);
    expect(h.status(id)).toBe("CANCELLED");
  });

  it("a yes after the caller took the call-out back is still told the shift isn't needed", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(5));
    await h.coord.cancel({ campaignId: id, caregiverId: "cg_lan" });
    expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") })).toMatchObject({ kind: "closed", status: "CANCELLED" });
  });

  it("a hold ends with it: nothing stays held or pending approval, and the held caregiver is still called back", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    h.db.prepare("UPDATE campaigns SET held_for = 'cg_minh', held_until = ?, status = 'PENDING_APPROVAL' WHERE id = ?").run("2026-12-10T12:00:00.000Z", id);
    h.db.prepare("UPDATE attempts SET status = 'pending_approval' WHERE campaign_id = ? AND caregiver_id = 'cg_minh'").run(id);
    expect(await h.coord.systemStop({ campaignId: id, reason: "the server restarted" })).toBe(true);
    expect(h.db.prepare("SELECT status, held_for, held_until FROM campaigns WHERE id = ?").get(id)).toEqual({ status: "CANCELLED", held_for: null, held_until: null });
    expect(h.db.prepare("SELECT COUNT(*) AS n FROM attempts WHERE campaign_id = ? AND status = 'pending_approval'").get(id)).toEqual({ n: 0 });
    expect(h.events.forCampaign(id).filter((e) => e.type === "followup.planned")).toMatchObject([{ kind: "hold_released", toId: "cg_minh" }]);
  });

  it("never stops a campaign that is already over", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    await h.coord.cancel({ campaignId: id, caregiverId: "cg_lan" });
    expect(await h.coord.systemStop({ campaignId: id, reason: "late" })).toBe(false);
    expect(h.events.forCampaign(id).filter((e) => e.type === "campaign.cancelled")).toMatchObject([{ by: "caller" }]);
  });
});

describe("a call-out for a shift that has already started (I1)", () => {
  for (const [label, at] of [["an hour into the shift", "2026-12-10T14:00:00Z"], ["at the exact start", "2026-12-10T13:00:00Z"]] as const) {
    it(`${label}: dials nobody, tells Dana and the caller the truth, and ends UNFILLED`, async () => {
      const h = harness({ scripts: { cg_minh: answer() } });
      await h.clock.advanceTo(new Date(at));
      const id = h.callout();
      expect(await h.coord.start(id)).toEqual({ calling: [] });
      await h.clock.advance(sec(60));
      expect(h.dialer.dialed).toEqual([]);
      expect(h.types(id)).not.toContain("campaign.wave_started");
      const b = h.coord.board(id);
      expect(b.escalation).toEqual({ reason: "shift_already_started", at: new Date(at).toISOString() });
      expect(b.callerHears?.text).toBe("Your shift has already started, so I've passed this straight to Dana instead of calling around.");
      expect(b.timeline.map((t) => t.text).slice(-2)).toEqual([
        "Needs you: the call-out came after the shift started, so nobody was called.",
        "The shift started without cover.",
      ]);
      expect(h.status(id)).toBe("UNFILLED");
      expect(h.statusMatchesBoard(id)).toEqual({ stored: "UNFILLED", folded: "UNFILLED" });
    });
  }

  it("at shift start, a campaign that never escalated tells Dana before it goes UNFILLED", async () => {
    // Escalation is due 30 min after the call-out, but the shift starts in 10 min while Minh is still talking.
    const slowEscalation: Rule = { id: "r_waves", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 1, maxWaves: 5, ringTimeoutSeconds: 25, escalateAfterMinutes: 30, urgencyScaling: false } };
    const h = harness({ scripts: { cg_minh: answer() }, rules: [slowEscalation], maxTalkMs: 3_600_000 });
    await h.clock.advanceTo(new Date("2026-12-10T12:50:00Z"));
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advanceTo(new Date("2026-12-10T13:00:00Z"));
    const types = h.types(id);
    expect(types.indexOf("campaign.escalated")).toBeGreaterThan(-1);
    expect(types.indexOf("campaign.escalated")).toBeLessThan(types.indexOf("campaign.unfilled"));
    expect(h.coord.board(id).escalation).toEqual({ reason: "shift_started", at: "2026-12-10T13:00:00.000Z" });
    expect(h.coord.board(id).callerHears?.text).toBe("I've passed this to Dana, who will take it from here.");
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "UNFILLED", folded: "UNFILLED" });
    expect(h.types(id).filter((t) => t === "campaign.escalated")).toHaveLength(1);
  });
});
