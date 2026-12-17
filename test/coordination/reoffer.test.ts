import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog.js";
import type { FakeScript } from "../../src/telephony/fake-dialer.js";
import { answer, harness } from "./harness.js";

// Owner, 2026-12-12: when a hold ends without a booking, Covered offers the shift again to the people who said yes while
// it was held (they were told they weren't needed for now), before it calls anyone new and before it escalates.

const sec = (n: number) => n * 1000;
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };
const oneWave: Rule = { id: "r_wave", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 3, maxWaves: 1, ringTimeoutSeconds: 25, escalateAfterMinutes: 8, urgencyScaling: false } };

/** Wave 1 is Minh, Grace, Rosa. Minh says yes (held for Dana), then Rosa says yes too and hears she isn't needed for now. */
async function heldWithASecondYes(rules: Rule[] = [askFirst]) {
  const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer(), cg_fatima: answer() }, rules });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(sec(4));
  await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
  expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Rosa") })).toEqual({ kind: "lost", winnerFirstName: null });
  await h.clock.advance(sec(1));
  return { h, id };
}

const wave = (h: ReturnType<typeof harness>, id: string, n: number) =>
  h.coord.board(id).lanes.filter((l) => l.wave === n).map((l) => [l.firstName, l.reoffer ?? false]);

describe("re-offer the shift to earlier yeses when a hold ends (owner, 2026-12-12)", () => {
  it("calls the people who said yes during the hold again first, before anyone new", async () => {
    const { h, id } = await heldWithASecondYes();
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    expect(wave(h, id, 2)).toEqual([["Rosa", true]]);
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "DIALING", folded: "DIALING" });
    // The timeline says why Rosa is called twice; by name, never a pronoun for her.
    expect(h.coord.board(id).timeline.map((t) => t.text)).toContain("Calling Rosa again: Rosa said yes while the shift was held.");
  });

  it("the re-offered yes is held and booked like any other", async () => {
    const { h, id } = await heldWithASecondYes();
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    await h.clock.advance(sec(4));
    const again = h.coord.board(id).lanes.find((l) => l.wave === 2)!.attemptId;
    expect(await h.coord.accept({ attemptId: again })).toMatchObject({ kind: "pending_approval" });
    expect(await h.coord.approve({ campaignId: id })).toMatchObject({ kind: "won" });
    expect(h.coord.board(id).receipt).toMatchObject({ firstName: "Rosa", via: "approval" });
  });

  it("re-offers even when the waves are used up, and escalates only once that call is decided", async () => {
    const { h, id } = await heldWithASecondYes([askFirst, oneWave]);
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    expect(wave(h, id, 2)).toEqual([["Rosa", true]]);
    expect(h.coord.board(id).escalation).toBeNull();
    await h.clock.advance(sec(4));
    await h.coord.decline({ attemptId: h.coord.board(id).lanes.find((l) => l.wave === 2)!.attemptId, reason: "made other plans" });
    expect(h.coord.board(id).escalation?.reason).toBe("waves_exhausted");
  });

  it("re-offers each yes once: after the second call, the waves go on to new people", async () => {
    const { h, id } = await heldWithASecondYes();
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    await h.clock.advance(sec(4));
    await h.coord.decline({ attemptId: h.coord.board(id).lanes.find((l) => l.wave === 2)!.attemptId, reason: "made other plans" });
    expect(wave(h, id, 3).map(([name]) => name)).not.toContain("Rosa");
    expect(wave(h, id, 3).length).toBeGreaterThan(0);
    expect(wave(h, id, 3).every(([, reoffer]) => reoffer === false)).toBe(true);
  });

  it("skips an earlier yes who can no longer be booked, and goes on to new people", async () => {
    const { h, id } = await heldWithASecondYes();
    h.db.prepare("UPDATE caregivers SET calls_opt_in = 0 WHERE id = 'cg_rosa'").run();
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    expect(h.coord.board(id).skipped.map((s) => s.firstName)).toContain("Rosa");
    expect(wave(h, id, 2).map(([name]) => name)).not.toContain("Rosa");
  });

  it("waits until the earlier call has ended before ringing the same person again (review 3)", async () => {
    // A long goodbye: the wrap-up line plays and the leg stays up until the dialer says it ended.
    const scripts = { cg_minh: answer(), cg_rosa: answer() };
    const h: ReturnType<typeof harness> = harness({
      scripts, rules: [askFirst],
      onAnswered: (lane) => { if (lane.by === "human") h.coord.attachLane(lane.attemptId, { wrapUp: () => undefined }); },
    });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(4));
    const rosaFirst = h.attemptOf(id, "Rosa");
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    await h.coord.accept({ attemptId: rosaFirst });
    await h.clock.advance(sec(1)); // Grace's ringing leg is cancelled; Rosa's goodbye goes on
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    expect(h.coord.board(id).lanes.find((l) => l.attemptId === rosaFirst)?.endedAt).toBeNull();
    expect(wave(h, id, 2)).toEqual([]); // not while Rosa is still on the line
    await h.dialer.deliver(rosaFirst, { kind: "ended", result: "completed" });
    expect(wave(h, id, 2)).toEqual([["Rosa", true]]);
  });

  it("a re-offer the dialer refused for the call cap is tried again, not used up (review 4)", async () => {
    const scripts: Record<string, FakeScript> = { cg_minh: answer(), cg_rosa: answer(), cg_fatima: answer() };
    const h = harness({ scripts, rules: [askFirst] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(4));
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    await h.coord.accept({ attemptId: h.attemptOf(id, "Rosa") });
    await h.clock.advance(sec(1));
    scripts.cg_rosa = { kind: "dial_error", error: "cap" };
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    await h.coord.idle(id);
    expect(h.db.prepare("SELECT COUNT(*) AS n FROM attempts WHERE campaign_id = ? AND caregiver_id = 'cg_rosa' AND yes_while_held = 1").get(id)).toEqual({ n: 1 });
    expect(h.coord.board(id).lanes.filter((l) => l.firstName === "Rosa" && l.reoffer)).toHaveLength(1); // no retry loop
    // Minh's call (released, still on the line) ends: a slot is free, so Rosa's second call is tried again.
    scripts.cg_rosa = answer();
    await h.dialer.deliver(h.attemptOf(id, "Minh"), { kind: "ended", result: "completed" });
    expect(h.coord.board(id).lanes.filter((l) => l.firstName === "Rosa" && l.reoffer)).toHaveLength(2);
  });

  it("a cap that keeps refusing the re-offer ends in a skip after one retry, never a loop", async () => {
    const scripts: Record<string, FakeScript> = { cg_minh: answer(), cg_rosa: answer(), cg_fatima: answer() };
    const h = harness({ scripts, rules: [askFirst] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(4));
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    await h.coord.accept({ attemptId: h.attemptOf(id, "Rosa") });
    await h.clock.advance(sec(1));
    scripts.cg_rosa = { kind: "dial_error", error: "cap" };
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    await h.dialer.deliver(h.attemptOf(id, "Minh"), { kind: "ended", result: "completed" });
    await h.coord.idle(id);
    const b = h.coord.board(id);
    expect(b.lanes.filter((l) => l.firstName === "Rosa" && l.reoffer)).toHaveLength(2);
    expect(b.skipped).toContainEqual({ caregiverId: "cg_rosa", firstName: "Rosa", reason: "the call couldn't be placed" });
    expect(b.lanes.some((l) => l.firstName === "Fatima")).toBe(true); // the waves went on to new people
  });

  describe("after the deadline passed during the hold (owner, 2026-12-12: yes, re-offer then too)", () => {
    /** The defaults: the deadline (8 min) comes before the approval timeout (10 min), so the hold escalates approval_pending. */
    async function escalatedHold() {
      const r = await heldWithASecondYes();
      await r.h.clock.advance(sec(9 * 60));
      expect(r.h.coord.board(r.id).escalation?.reason).toBe("approval_pending");
      return r;
    }

    it("the scheduler's no still re-offers the earlier yes, and only that: nobody new is called", async () => {
      const { h, id } = await escalatedHold();
      await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
      expect(wave(h, id, 2)).toEqual([["Rosa", true]]);
      await h.clock.advance(sec(4));
      await h.coord.decline({ attemptId: h.coord.board(id).lanes.find((l) => l.wave === 2)!.attemptId, reason: "made other plans" });
      expect(h.coord.board(id).wave).toBe(2); // escalated: no wave of new people after the re-offer
      expect(h.statusMatchesBoard(id)).toEqual({ stored: "ESCALATED", folded: "ESCALATED" });
    });

    it("the re-offered yes is held again and the scheduler can book it", async () => {
      const { h, id } = await escalatedHold();
      await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
      await h.clock.advance(sec(4));
      expect(await h.coord.accept({ attemptId: h.coord.board(id).lanes.find((l) => l.wave === 2)!.attemptId })).toMatchObject({ kind: "pending_approval" });
      expect(await h.coord.approve({ campaignId: id })).toMatchObject({ kind: "won" });
      expect(h.coord.board(id).receipt).toMatchObject({ firstName: "Rosa", via: "approval" });
      expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
    });

    it("any other escalation still stops all calling, re-offers included", async () => {
      const { h, id } = await heldWithASecondYes();
      await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" }); // Rosa is re-offered at once
      await h.clock.advance(sec(4));
      h.db.prepare("UPDATE attempts SET yes_while_held = 1 WHERE campaign_id = ? AND caregiver_id = 'cg_rosa' AND wave = 1").run(id);
      await h.clock.advance(sec(10 * 60)); // the timer escalation
      expect(h.coord.board(id).escalation?.reason).not.toBe("approval_pending");
      const before = h.coord.board(id).lanes.length;
      await h.coord.advance(id);
      expect(h.coord.board(id).lanes.length).toBe(before);
    });
  });

  it("someone who was only told mid-call that the shift was held (never said yes) is not called again", async () => {
    const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer(), cg_fatima: answer() }, rules: [askFirst] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(sec(4));
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") }); // Rosa was talking: she is wrapped up, never said yes
    await h.clock.advance(sec(1));
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    expect(wave(h, id, 2).map(([name]) => name)).not.toContain("Rosa");
    expect(wave(h, id, 2).every(([, reoffer]) => reoffer === false)).toBe(true);
  });
});
