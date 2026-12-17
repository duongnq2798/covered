// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog";
import { answer, harness } from "../../test/coordination/harness";
import { People, peopleHeading } from "../src/board/people";
import { escalationLines, saidYesNotBooked } from "../src/board/words";

// Owner, 2026-12-12: a yes stood down during a hold is offered the shift again when the hold ends unbooked. The Board shows
// that second call as its own row, says why, and lets the latest call decide whether that person "said yes".
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };
const oneWave: Rule = { id: "r_wave", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 3, maxWaves: 1, ringTimeoutSeconds: 25, escalateAfterMinutes: 8, urgencyScaling: false } };

async function reoffered(rules: Rule[] = [askFirst]) {
  const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, rules });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
  await h.coord.accept({ attemptId: h.attemptOf(id, "Rosa") });
  await h.clock.advance(1000);
  await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
  await h.clock.advance(4000);
  return { h, id, again: h.coord.board(id).lanes.find((l) => l.reoffer)! };
}

describe("a yes skipped at re-offer time (review minor)", () => {
  it("is no longer listed as 'said yes' next to 'Didn't call Rosa'", async () => {
    const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, rules: [askFirst, oneWave] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4000);
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    await h.coord.accept({ attemptId: h.attemptOf(id, "Rosa") });
    await h.clock.advance(1000);
    h.db.prepare("UPDATE caregivers SET calls_opt_in = 0 WHERE id = 'cg_rosa'").run();
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    const b = h.coord.board(id);
    expect(b.skipped.map((s) => s.firstName)).toContain("Rosa");
    expect(saidYesNotBooked(b)).toEqual([]);
  });
});

describe("the re-offer on the Board", () => {
  it("Rosa's second call is its own row, and says she is asked again because she said yes earlier", async () => {
    const { h, id, again } = await reoffered();
    const html = renderToStaticMarkup(<People board={h.coord.board(id)} source="sim" snapping={false} />);
    const rows = html.split("<li ").slice(1);
    const row = rows.find((r) => r.includes(`data-key="${again.attemptId}"`))!;
    expect(row).toContain(">Rosa<");
    expect(row).toContain("Said yes earlier; asked again");
    expect(rows.filter((r) => r.includes(">Rosa<"))).toHaveLength(2);
  });

  it("while the second call is open Rosa still counts as a yes; once she declines it, she no longer does", async () => {
    const { h, id, again } = await reoffered([askFirst, oneWave]);
    expect(saidYesNotBooked(h.coord.board(id))).toEqual(["Rosa"]);
    await h.coord.decline({ attemptId: again.attemptId, reason: "made other plans" });
    const b = h.coord.board(id);
    expect(b.escalation?.reason).toBe("waves_exhausted");
    expect(saidYesNotBooked(b)).toEqual([]);
    expect(escalationLines(b, "waves_exhausted").sentence).not.toContain("Rosa");
  });
});

// Owner, 2026-12-12: the re-offer also runs after an approval_pending escalation. The Board must then say what is true:
// an approval waits only while something is held.
describe("escalated because an approval waited, then the hold ended", () => {
  async function escalatedThenRejected(o: { secondYes: boolean }) {
    const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, rules: [askFirst] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4000);
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    if (o.secondYes) await h.coord.accept({ attemptId: h.attemptOf(id, "Rosa") });
    await h.clock.advance(9 * 60_000);
    expect(h.coord.board(id).escalation?.reason).toBe("approval_pending");
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    return { h, id };
  }

  it("while Rosa is called again: says so, in the present tense, never that an approval is waiting", async () => {
    const { h, id } = await escalatedThenRejected({ secondYes: true });
    const b = h.coord.board(id);
    expect(escalationLines(b, "approval_pending")).toEqual({
      headline: "Calling Rosa again: Rosa said yes earlier",
      sentence: "Covered is calling Rosa again: Rosa said yes earlier.",
    });
    expect(peopleHeading(b)).toBe("Who we're calling");
  });

  it("once Rosa says yes again and is held: an approval is waiting again", async () => {
    const { h, id } = await escalatedThenRejected({ secondYes: true });
    await h.clock.advance(4000);
    await h.coord.accept({ attemptId: h.coord.board(id).lanes.find((l) => l.reoffer)!.attemptId });
    expect(escalationLines(h.coord.board(id), "approval_pending").sentence).toBe("An approval is waiting for you.");
  });

  it("once Rosa declines the second call: nobody is booked, and nothing waits", async () => {
    const { h, id } = await escalatedThenRejected({ secondYes: true });
    await h.clock.advance(4000);
    await h.coord.decline({ attemptId: h.coord.board(id).lanes.find((l) => l.reoffer)!.attemptId, reason: "made other plans" });
    const b = h.coord.board(id);
    expect(escalationLines(b, "approval_pending")).toEqual({ headline: "Needs you: nobody is booked", sentence: "Nobody is booked." });
    expect(peopleHeading(b)).toBe("Who Covered called");
  });

  it("with nobody to call back: nobody is booked (not 'an approval is waiting')", async () => {
    const { h, id } = await escalatedThenRejected({ secondYes: false });
    expect(escalationLines(h.coord.board(id), "approval_pending")).toEqual({ headline: "Needs you: nobody is booked", sentence: "Nobody is booked." });
  });
});
