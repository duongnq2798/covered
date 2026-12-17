import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  boardAt, escalationCountdownMs, foldEvents, foldPrefixes, initialBoardState, laneElapsedMs, reduceBoard, timeOpenMs,
} from "../../src/shared/board-reducer.js";
import { EVENT_TYPES, LOST_RACE_REASON, SYSTEM_CANCEL_SHIFT_ENDED, type CampaignEvent } from "../../src/shared/events.js";
import { demoStory, SHIFT, story } from "./story.js";

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

describe("the demo story folded into a Board", () => {
  const s = demoStory();
  const board = foldEvents(s.events);

  it("shows the shift hero, the ranking with reasons, exclusions and the receipt", () => {
    expect(board).toMatchObject({
      campaignId: "cmp_1", sandboxId: "demo", status: "FILLED", mode: "auto", rulesVersion: 1, tz: "America/New_York",
      shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" },
      openedAt: s.at(0), escalateAt: s.at(480), closedAt: s.at(17), wave: 1, lastEventId: s.events.length, asOf: s.at(40),
    });
    expect(board.candidates.map((c) => [c.firstName, c.reasons])).toEqual([
      ["Minh", ["worked with Mrs. Alvarez 6×", "2 min away"]], ["Grace", ["5 min away"]], ["Rosa", ["12 min away"]],
    ]);
    expect(board.excluded).toEqual([{ caregiverId: "cg_amara", firstName: "Amara", rule: "hazard_exclusion", reason: "can't be around dog" }]);
    expect(board.receipt).toEqual({ bookingId: "bk_1", caregiverId: "cg_minh", firstName: "Minh", attemptId: "att_1", bookedAt: s.at(17), via: "auto", timeToFillMs: 17_000 });
    expect(board.callerHears).toEqual({ text: "Minh is covering Mrs. Alvarez at 8. You're all set.", at: s.at(18) });
    expect(board.followups).toHaveLength(1);
  });

  it("draws one lane per call with state, timing, last turns, tool chips and the played-by-AI label", () => {
    expect(board.lanes.map((l) => [l.firstName, l.state, l.playedByAi, l.answeredAt, l.endedAt])).toEqual([
      ["Minh", "won", true, s.at(9), s.at(40)],
      ["Grace", "cancelled", true, null, s.at(18)],
      ["Rosa", "lost_race", true, s.at(10), s.at(27)],
    ]);
    expect(board.lanes[0]!.turns.map((t) => t.speaker)).toEqual(["agent", "person"]);
    expect(board.lanes[0]!.tools).toEqual([{ name: "accept_shift", ok: true, ms: 41, summary: "booked", at: s.at(17) }]);
    expect(laneElapsedMs(board.lanes[0]!, new Date(s.at(100)))).toBe(38_000);
  });

  it("tells the story as plain timeline sentences in local time", () => {
    expect(board.timeline.map((t) => t.text)).toEqual([
      "Lan can't make it to Mrs. Alvarez's 8:00 a.m.–12:00 p.m. shift.",
      "Checked who can go: 3 can, 1 can't under your rules, 1 needs your OK.",
      "Calling Minh, Grace and Rosa at once.",
      "Minh picked up.",
      "Rosa picked up.",
      "Minh said yes.",
      "Booked Minh for Mrs. Alvarez.",
      "Will let Sofia know: “Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m.”",
      "Rosa said yes, but Minh took it first. Thanked Rosa.",
    ]);
    expect(board.timeline[0]).toEqual({ eventId: 1, at: s.at(0), text: "Lan can't make it to Mrs. Alvarez's 8:00 a.m.–12:00 p.m. shift." });
  });

  it("measures time open, stopping when the shift is filled", () => {
    expect(timeOpenMs(board, new Date(s.at(600)))).toBe(17_000);
    expect(timeOpenMs(initialBoardState(), new Date())).toBe(0);
    expect(escalationCountdownMs(board, new Date(s.at(60)))).toBeNull();
  });
});

describe("foldPrefixes", () => {
  it("equals a fold of every prefix, for id order and for any other order", () => {
    const events = demoStory().events;
    const shuffled = [...events].reverse();
    for (const list of [events, shuffled, [...events.slice(5), ...events.slice(0, 5)]]) {
      expect(foldPrefixes(list)).toEqual(list.map((_, i) => foldEvents(list.slice(0, i + 1))));
    }
    expect(foldPrefixes([])).toEqual([]);
  });
});

describe("reduceBoard", () => {
  it("is pure: never mutates the state or the event it is given", () => {
    const events = deepFreeze(demoStory().events);
    let state = deepFreeze(initialBoardState());
    for (const e of events) state = deepFreeze(reduceBoard(state, e));
    expect(state.status).toBe("FILLED");
  });

  it("ignores duplicate ids, sorts out-of-order input, and ignores other campaigns' events", () => {
    const s = demoStory();
    const once = foldEvents(s.events);
    expect(foldEvents([...s.events, ...s.events])).toEqual(once);
    expect(foldEvents([...s.events].reverse())).toEqual(once);
    const stray = { ...s.events[2]!, id: 999, campaignId: "cmp_other" } as CampaignEvent;
    expect(reduceBoard(once, stray)).toBe(once);
  });

  it("keeps only the last three turns of a lane", () => {
    const s = demoStory();
    for (let i = 0; i < 4; i++) s.add(41 + i, { type: "attempt.turn", attemptId: "att_1", speaker: "person", text: `t${i}`, interrupted: i === 3 });
    const lane = foldEvents(s.events).lanes[0]!;
    expect(lane.turns.map((t) => [t.text, t.interrupted])).toEqual([["t1", false], ["t2", false], ["t3", true]]);
  });

  describe("the person's decisive line", () => {
    function lane(script: (s: ReturnType<typeof story>) => void) {
      const s = story();
      s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: s.at(480), tz: "America/New_York" });
      s.add(1, { type: "attempt.dialing", attemptId: "a1", caregiverId: "cg_minh", firstName: "Minh", wave: 1, rank: 1, playedByAi: true, ringTimeoutAt: s.at(27) });
      s.add(5, { type: "attempt.answered", attemptId: "a1", by: "human" });
      script(s);
      const state = foldEvents(s.events);
      let step = initialBoardState();
      for (const e of s.events) step = reduceBoard(step, e);
      expect(step.lanes).toStrictEqual(state.lanes);
      return { lane: state.lanes[0]!, s };
    }
    const turn = (s: ReturnType<typeof story>, t: number, speaker: "agent" | "person", text: string) =>
      s.add(t, { type: "attempt.turn", attemptId: "a1", speaker, text, interrupted: false });

    it("keeps the last person line said while the call was live, with its time, past the last-three window", () => {
      const { lane: l, s } = lane((s) => {
        turn(s, 6, "person", "Hmm, which client?");
        turn(s, 7, "agent", "Mrs. Alvarez at 8.");
        turn(s, 8, "person", "Yes, I can take it.");
        s.add(9, { type: "attempt.outcome", attemptId: "a1", outcome: "accepted", reason: null });
        turn(s, 10, "agent", "Booked."); turn(s, 11, "person", "Thanks!"); turn(s, 12, "agent", "Bye."); turn(s, 13, "person", "Bye.");
      });
      expect(l.state).toBe("won");
      expect(l.decisiveLine).toBe("Yes, I can take it.");
      expect(l.decisiveAt).toBe(s.at(8));
      expect(l.turns).toHaveLength(3);
    });

    it("is not changed by a person turn after the lane is won", () => {
      const { lane: l } = lane((s) => {
        turn(s, 6, "person", "Yes.");
        s.add(7, { type: "attempt.outcome", attemptId: "a1", outcome: "accepted", reason: null });
        turn(s, 8, "person", "Thanks, bye!");
      });
      expect(l.decisiveLine).toBe("Yes.");
    });

    it("is absent on a lane with only agent turns", () => {
      const { lane: l } = lane((s) => turn(s, 6, "agent", "Hi."));
      expect(l.decisiveLine).toBeUndefined();
      expect(l.decisiveAt).toBeUndefined();
      expect("decisiveLine" in l).toBe(false);
    });

    it("never quotes a voicemail greeting as the person's words", () => {
      const { lane: l } = lane((s) => {
        s.add(6, { type: "attempt.answered", attemptId: "a1", by: "machine" });
        turn(s, 7, "person", "Hi, you've reached Grace, leave a message");
      });
      expect(l.state).toBe("machine");
      expect(l.decisiveLine).toBeUndefined();
      expect("decisiveLine" in l).toBe(false);
    });

    it("keeps the line before a decline", () => {
      const { lane: l } = lane((s) => {
        turn(s, 6, "person", "Sorry, I can't do mornings now.");
        s.add(7, { type: "attempt.outcome", attemptId: "a1", outcome: "declined", reason: "can't do mornings now" });
      });
      expect(l.state).toBe("declined");
      expect(l.decisiveLine).toBe("Sorry, I can't do mornings now.");
    });
  });

  it("follows an ask-first hold: held, released and resumed, held again, approved", () => {
    const s = story();
    s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "family" }, rulesVersion: 2, mode: "ask_first", escalateAt: s.at(480), tz: "America/New_York" });
    s.add(1, { type: "campaign.ranked", candidates: [], excluded: [], needsApproval: [] });
    s.add(2, { type: "campaign.wave_started", wave: 1, caregiverIds: ["cg_minh", "cg_tuan"] });
    s.add(2, { type: "attempt.dialing", attemptId: "a1", caregiverId: "cg_minh", firstName: "Minh", wave: 1, rank: 1, playedByAi: false, ringTimeoutAt: s.at(27) });
    s.add(2, { type: "attempt.dialing", attemptId: "a2", caregiverId: "cg_tuan", firstName: "Tuan", wave: 1, rank: 2, playedByAi: true, ringTimeoutAt: s.at(27) });
    s.add(5, { type: "attempt.answered", attemptId: "a1", by: "human" });
    s.add(9, { type: "attempt.outcome", attemptId: "a1", outcome: "pending_approval", reason: null });
    s.add(9, { type: "campaign.pending_approval", attemptId: "a1", caregiverId: "cg_minh", firstName: "Minh", holdUntil: s.at(609), onTimeout: "keep_waiting" });
    let b = foldEvents(s.events);
    expect([b.status, b.pending?.firstName, b.lanes[0]!.state]).toEqual(["PENDING_APPROVAL", "Minh", "held"]);
    expect(b.timeline.at(-1)!.text).toBe("Holding the shift for Minh until 5:12 a.m. Waiting for you to confirm.");

    s.add(60, { type: "campaign.hold_released", caregiverId: "cg_minh", firstName: "Minh", reason: "the scheduler said no" });
    b = foldEvents(s.events);
    expect([b.status, b.pending, b.lanes[0]!.state, b.lanes[0]!.reason]).toEqual(["DIALING", null, "released", "the scheduler said no"]);

    s.add(70, { type: "attempt.answered", attemptId: "a2", by: "human" });
    s.add(75, { type: "attempt.outcome", attemptId: "a2", outcome: "pending_approval", reason: null });
    s.add(75, { type: "campaign.pending_approval", attemptId: "a2", caregiverId: "cg_tuan", firstName: "Tuan", holdUntil: s.at(675), onTimeout: "book" });
    s.add(90, { type: "shift.filled", caregiverId: "cg_tuan", firstName: "Tuan", attemptId: "a2", bookingId: "bk_9", via: "approval" });
    b = foldEvents(s.events);
    expect([b.status, b.pending, b.lanes[1]!.state, b.receipt?.via, b.receipt?.timeToFillMs]).toEqual(["FILLED", null, "won", "approval", 90_000]);
    expect(b.timeline.at(-1)!.text).toBe("You confirmed Tuan; booked for Mrs. Alvarez.");
  });

  it("changes nothing but lastEventId and asOf when created or ranked arrive after the campaign ended", () => {
    const s = demoStory();
    const filled = foldEvents(s.events);
    s.add(60, { type: "campaign.ranked", candidates: [], excluded: [], needsApproval: [] });
    s.add(61, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_x", firstName: "Xu", reason: "family" }, rulesVersion: 9, mode: "ask_first", escalateAt: s.at(900), tz: "UTC" });
    const b = foldEvents(s.events);
    expect(b).toEqual({ ...filled, lastEventId: s.events.length, asOf: s.at(61) });
    expect([b.status, b.mode, b.rulesVersion, b.openedAt]).toEqual(["FILLED", "auto", 1, s.at(0)]);
  });

  it("keeps ESCALATED through later waves and terminal statuses forever", () => {
    const s = story();
    s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: s.at(120), tz: "America/New_York" });
    s.add(1, { type: "campaign.ranked", candidates: [], excluded: [], needsApproval: [] });
    expect(escalationCountdownMs(foldEvents(s.events), new Date(s.at(100)))).toBe(20_000);
    s.add(120, { type: "campaign.escalated", reason: "timer" });
    s.add(121, { type: "campaign.wave_started", wave: 2, caregiverIds: [] });
    let b = foldEvents(s.events);
    expect([b.status, b.wave, b.escalation]).toEqual(["ESCALATED", 2, { reason: "timer", at: s.at(120) }]);
    s.add(130, { type: "campaign.cancelled", by: "caller" });
    s.add(131, { type: "campaign.escalated", reason: "waves_exhausted" });
    b = foldEvents(s.events);
    expect([b.status, b.closedAt, b.escalation?.reason, b.lastEventId]).toEqual(["CANCELLED", s.at(130), "timer", 6]);
    expect(b.timeline.map((t) => t.text).slice(-3)).toEqual([
      "Needs you: nobody said yes in time.",
      "Nobody left to call.",
      "Lan took the call-out back; the shift stays Lan's.",
    ]);
  });

  it("maps how a call ended onto the lane, once", () => {
    const s = story();
    s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: s.at(480), tz: "America/New_York" });
    const ids = ["n", "b", "f", "r", "v", "h"];
    ids.forEach((id) => s.add(1, { type: "attempt.dialing", attemptId: id, caregiverId: `cg_${id}`, firstName: id.toUpperCase(), wave: 1, rank: 1, playedByAi: false, ringTimeoutAt: s.at(26) }));
    s.add(3, { type: "attempt.answered", attemptId: "v", by: "machine" });
    s.add(3, { type: "attempt.answered", attemptId: "h", by: "human" });
    s.add(30, { type: "attempt.ended", attemptId: "n", result: "no_answer" });
    s.add(30, { type: "attempt.ended", attemptId: "b", result: "busy" });
    s.add(30, { type: "attempt.ended", attemptId: "f", result: "failed" });
    s.add(30, { type: "attempt.ended", attemptId: "r", result: "no_response" });
    s.add(30, { type: "attempt.ended", attemptId: "v", result: "completed" });
    s.add(30, { type: "attempt.ended", attemptId: "h", result: "completed" });
    s.add(31, { type: "attempt.ended", attemptId: "n", result: "completed" });
    const b = foldEvents(s.events);
    expect(b.lanes.map((l) => l.state)).toEqual(["no_answer", "busy", "failed", "no_response", "voicemail", "hung_up"]);
    s.add(40, { type: "attempt.dialing", attemptId: "w", caregiverId: "cg_w", firstName: "W", wave: 1, rank: 1, playedByAi: false, ringTimeoutAt: s.at(65) });
    s.add(41, { type: "attempt.answered", attemptId: "w", by: "human" });
    s.add(42, { type: "attempt.outcome", attemptId: "w", outcome: "lost_race", reason: "filled while we talked" });
    s.add(43, { type: "attempt.dialing", attemptId: "c", caregiverId: "cg_c", firstName: "C", wave: 1, rank: 1, playedByAi: false, ringTimeoutAt: s.at(68) });
    s.add(44, { type: "attempt.answered", attemptId: "c", by: "human" });
    s.add(45, { type: "campaign.cancelled", by: "caller" });
    s.add(46, { type: "attempt.ended", attemptId: "c", result: "completed" });
    const after = foldEvents(s.events);
    expect(after.lanes.slice(-2).map((l) => l.state)).toEqual(["lost_race", "cancelled"]);
    expect(after.timeline.map((t) => t.text)).toContain("Told W the shift is taken (filled while we talked).");
    expect(b.timeline.filter((t) => t.at === s.at(30)).map((t) => t.text)).toEqual([
      "N didn't answer.", "B's line was busy.", "The call to F didn't go through.", "No answer from R.",
      "Left a message for V.", "H hung up before deciding.",
    ]);
  });

  it("handles every event type", () => {
    expect(new Set(EVENT_TYPES).size).toBe(25);
    const s = demoStory();
    s.add(50, { type: "offer.partial", attemptId: "att_3", offerId: "po_1", caregiverId: "cg_rosa", firstName: "Rosa", startAt: "2026-12-10T14:00:00.000Z", endAt: "2026-12-10T17:00:00.000Z" });
    s.add(51, { type: "campaign.partial_pending", offerIds: ["po_1"] });
    s.add(52, { type: "attempt.skipped", caregiverId: "cg_x", firstName: "Xu", reason: "quiet hours until 06:00" });
    s.add(53, { type: "caregiver.opted_out", caregiverId: "cg_rosa", firstName: "Rosa" });
    s.add(54, { type: "rule.proposed", proposalId: "pr_1", caregiverId: "cg_grace", firstName: "Grace", sentence: "Grace is unavailable 06:00–12:00 until further notice." });
    s.add(55, { type: "campaign.unfilled", reason: "shift_started" });
    s.add(56, { type: "campaign.handed_off", to: "Dana" });
    s.add(57, { type: "followup.planned", kind: "callback", to: "Lan", line: "Minh is covering, so you're all set." });
    const b = foldEvents(s.events);
    expect(b.status).toBe("FILLED");
    const open = foldEvents(s.events.filter((e) => e.type !== "shift.filled"));
    expect(open.status).toBe("UNFILLED");
    expect(b.partialOffers.map((o) => o.offerId)).toEqual(["po_1"]);
    expect(b.skipped).toEqual([{ caregiverId: "cg_x", firstName: "Xu", reason: "quiet hours until 06:00" }]);
    expect(b.optedOut).toEqual(["cg_rosa"]);
    expect(b.proposals.map((p) => p.proposalId)).toEqual(["pr_1"]);
    expect(b.timeline.map((t) => t.text).slice(-4)).toEqual([
      "Rosa can do 9:00 a.m.–12:00 p.m.",
      "Didn't call Xu: quiet hours until 06:00.",
      "Suggested a rule after Grace's call: Grace is unavailable 06:00–12:00 until further notice. It is not in use.", // nothing on the Board turns it on (review I3)
      "Will call Lan back: “Minh is covering, so you're all set.”",
    ]);
    expect(open.timeline.map((t) => t.text)).toEqual(expect.arrayContaining([
      "Only parts of the shift are offered. You decide how to split it.", "The shift started without cover.",
    ]));
    expect(open.timeline.map((t) => t.text)).not.toContain("Handed to Dana.");
  });
});

describe("what the engine told a caregiver who lost the race (review I1)", () => {
  const opened = () => {
    const s = story();
    s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "ask_first", escalateAt: s.at(480), tz: "America/New_York" });
    s.add(1, { type: "attempt.dialing", attemptId: "i", caregiverId: "cg_ivan", firstName: "Ivan", wave: 1, rank: 2, playedByAi: false, ringTimeoutAt: s.at(26) });
    return s;
  };

  it("while the shift is only held, the rail says someone else said yes, never that it is taken", () => {
    const s = opened();
    s.add(5, { type: "attempt.outcome", attemptId: "i", outcome: "lost_race", reason: LOST_RACE_REASON.held });
    const text = foldEvents(s.events).timeline.at(-1)!.text;
    expect(text).toBe("Told Ivan someone else just said yes, so Ivan isn't needed for now.");
    expect(text).not.toMatch(/taken|took/);
  });

  it("when the call-out was withdrawn, the rail says the shift isn't needed anymore", () => {
    const s = opened();
    s.add(5, { type: "attempt.outcome", attemptId: "i", outcome: "lost_race", reason: LOST_RACE_REASON.withdrawn });
    expect(foldEvents(s.events).timeline.at(-1)!.text).toBe("Told Ivan the shift isn't needed anymore.");
  });

  it("once it is really filled, the rail says it is taken", () => {
    const s = opened();
    s.add(5, { type: "attempt.outcome", attemptId: "i", outcome: "lost_race", reason: LOST_RACE_REASON.filledWhileTalking });
    expect(foldEvents(s.events).timeline.at(-1)!.text).toBe("Told Ivan the shift is taken (filled while we talked).");
  });
});

describe("a suggested rule on the rail (review I3)", () => {
  it("says who it came after and that it is not in use, one full stop each, and never asks to confirm it", () => {
    const s = story();
    s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: s.at(480), tz: "America/New_York" });
    s.add(5, { type: "rule.proposed", proposalId: "p1", caregiverId: "cg_rosa", firstName: "Rosa", sentence: "Don't offer Rosa mornings" });
    const text = foldEvents(s.events).timeline.at(-1)!.text;
    expect(text).toBe("Suggested a rule after Rosa's call: Don't offer Rosa mornings. It is not in use.");
    expect(text).not.toMatch(/confirm/);
  });
});

describe("a cancel keeps who ended it and why (review I2)", () => {
  const cancelled = (body: { by?: "caller" | "scheduler" | "system"; reason?: string }) => {
    const s = story();
    s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: s.at(480), tz: "America/New_York" });
    s.add(9, { type: "campaign.cancelled", ...body });
    return { s, b: foldEvents(s.events) };
  };

  it("starts with no cancel", () => {
    expect(initialBoardState().cancel).toBeNull();
  });

  it("carries the event's by and reason", () => {
    const { s, b } = cancelled({ by: "system", reason: SYSTEM_CANCEL_SHIFT_ENDED });
    expect(b.cancel).toEqual({ by: "system", reason: SYSTEM_CANCEL_SHIFT_ENDED, at: s.at(9) });
    expect(cancelled({ by: "scheduler" }).b.cancel).toMatchObject({ by: "scheduler", reason: null });
  });

  it("never reads a cancel without by as the caller: who stopped it is unknown, and the line claims nothing", () => {
    const { b } = cancelled({});
    expect(b.cancel).toMatchObject({ by: null, reason: null });
    expect(b.timeline.at(-1)!.text).toBe("This call-out was stopped.");
  });
});

describe("scheduler.flag", () => {
  it("lands on a finished board without changing its status or the caller's ticker", () => {
    const s = demoStory();
    const before = foldEvents(s.events);
    expect(before.status).toBe("FILLED");
    expect(before.flags).toEqual([]);
    s.add(60, { type: "scheduler.flag", attemptId: "att_1", caregiverId: "cg_minh", text: "Minh says they can't make the shift they were booked for; Dana needs to follow up." });
    const events = deepFreeze(s.events);
    let state = deepFreeze(initialBoardState());
    for (const e of events) state = deepFreeze(reduceBoard(state, e));
    expect(state.status).toBe("FILLED");
    expect(state.callerHears).toEqual(before.callerHears);
    expect(state.flags).toEqual([{ at: s.at(60), text: "Minh says they can't make the shift they were booked for; Dana needs to follow up." }]);
    expect(state.timeline.at(-1)).toMatchObject({ at: s.at(60), text: "Minh says they can't make the shift they were booked for; Dana needs to follow up." });
    expect(state.lastEventId).toBe(s.events.length);
  });
});

describe("boardAt (replay)", () => {
  it("shows the Board as it was at a moment, from the same events", () => {
    const s = demoStory();
    const mid = boardAt(s.events, s.at(12));
    expect(mid.status).toBe("DIALING");
    expect(mid.lanes.map((l) => l.state)).toEqual(["talking", "dialing", "talking"]);
    expect(mid.receipt).toBeNull();
    expect(mid.asOf).toBe(s.at(11));
    expect(boardAt(s.events, s.at(1000))).toEqual(foldEvents(s.events));
  });
});

describe("timeline sentences speak plain words (Plan 2b ruling B1)", () => {
  const demoRun = JSON.parse(readFileSync(new URL("../../web/src/runs/demo-run.json", import.meta.url), "utf8")) as { events: CampaignEvent[] };

  it("tells the demo run as an owner would", () => {
    const texts = foldEvents(demoRun.events).timeline.map((t) => t.text);
    expect(texts[0]).toBe("Lan can't make it to Mrs. Alvarez's 8:00 a.m.–12:00 p.m. shift.");
    expect(texts).toContain("Checked who can go: 16 can, 8 can't under your rules, 1 needs your OK.");
    expect(texts).toContain("Calling Minh, Grace and Rosa at once.");
    expect(texts).toContain("Rosa couldn't make it: I can't do mornings now.");
    expect(texts).toContain("Left a message for Grace.");
    expect(texts).toContain("Booked Minh for Mrs. Alvarez.");
    for (const t of texts) expect(t).not.toMatch(/\b(?:wave|lane|escalated)\b/i);
  });

  it("never puts a caregiver id in a sentence when a name is missing", () => {
    const [created, ranked, wave] = demoRun.events;
    const anon = { ...wave!, caregiverIds: ["cg_unknown"] } as CampaignEvent;
    const texts = foldEvents([created!, ranked!, anon]).timeline.map((t) => t.text);
    expect(texts.at(-1)).toBe("Calling someone.");
  });

  it("never wraps an engine summary in quotation marks (the reason is not the caregiver's own words)", () => {
    const texts = foldEvents(demoRun.events).timeline.map((t) => t.text);
    for (const t of texts.filter((x) => x.includes("I can't do mornings now"))) expect(t).not.toMatch(/[“”]/);
  });

  it("says 'at once' only when two or more are called together", () => {
    const [created, ranked, wave] = demoRun.events;
    const one = { ...wave!, caregiverIds: (wave as { caregiverIds: string[] }).caregiverIds.slice(0, 1) } as CampaignEvent;
    expect(foldEvents([created!, ranked!, one]).timeline.at(-1)!.text).toBe("Calling Minh.");
    expect(foldEvents([created!, ranked!, wave!]).timeline.at(-1)!.text).toBe("Calling Minh, Grace and Rosa at once.");
  });
});

describe("a voicemail that gets no message (Try it phone mode, final review C1)", () => {
  function phoneMachine(result: "completed" | "no_response") {
    const s = story();
    s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: s.at(480), tz: "America/New_York" });
    s.add(1, { type: "attempt.dialing", attemptId: "m", caregiverId: "cg_minh", firstName: "Minh", wave: 1, rank: 1, playedByAi: false, ringTimeoutAt: s.at(26) });
    s.add(2, { type: "attempt.ringing", attemptId: "m" });
    s.add(5, { type: "attempt.answered", attemptId: "m", by: "machine", noMessage: true });
    const live = foldEvents(s.events);
    s.add(7, { type: "attempt.ended", attemptId: "m", result });
    return { live, ended: foldEvents(s.events), s };
  }

  it("is never shown as leaving or having left a message, and ends as not answered", () => {
    const { live, ended } = phoneMachine("completed");
    const l = live.lanes[0]!;
    expect(l.state).not.toBe("machine");
    expect(l.answeredAt).toBeNull();
    expect(l.noMessage).toBe(true);
    expect(ended.lanes[0]!.state).toBe("no_answer");
    expect(ended.lanes[0]!.answeredAt).toBeNull();
    const said = ended.timeline.map((t) => t.text);
    expect(said).toContain("Minh's voicemail picked up; Covered left no message.");
    expect(said.join("\n")).not.toMatch(/Left a message|picked up\.$/m);
  });

  it("a backstop end is not answered either", () => {
    expect(phoneMachine("no_response").ended.lanes[0]!.state).toBe("no_response");
  });

  it("an ordinary machine verdict still leaves a message, word for word as before", () => {
    const s = story();
    s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: s.at(480), tz: "America/New_York" });
    s.add(1, { type: "attempt.dialing", attemptId: "g", caregiverId: "cg_grace", firstName: "Grace", wave: 1, rank: 1, playedByAi: false, ringTimeoutAt: s.at(26) });
    s.add(5, { type: "attempt.answered", attemptId: "g", by: "machine" });
    const live = foldEvents(s.events);
    s.add(7, { type: "attempt.ended", attemptId: "g", result: "completed" });
    const b = foldEvents(s.events);
    expect([live.lanes[0]!.state, live.lanes[0]!.answeredAt]).toEqual(["machine", s.at(5)]);
    expect("noMessage" in live.lanes[0]!).toBe(false);
    expect(b.lanes[0]!.state).toBe("voicemail");
    expect(b.timeline.map((t) => t.text).slice(-2)).toEqual(["Grace's voicemail picked up.", "Left a message for Grace."]);
  });
});
