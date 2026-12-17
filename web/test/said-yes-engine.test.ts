// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog";
import { answer, harness } from "../../test/coordination/harness";
import { escalationLines, saidYesNotBooked } from "../src/board/words";

// Final review I2: "said yes earlier" comes from lane state only. These holds are released by the real engine, with the
// release reasons it really writes, and the Board must not name the released person.
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };

async function minhHeld() {
  const h = harness({ scripts: { cg_minh: answer() }, rules: [askFirst] });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") })).toMatchObject({ kind: "pending_approval" });
  expect(saidYesNotBooked(h.coord.board(id))).toEqual(["Minh"]); // a hold that still stands is a yes
  return { h, id };
}
const minhLane = (h: Awaited<ReturnType<typeof minhHeld>>["h"], id: string) => h.coord.board(id).lanes.find((l) => l.firstName === "Minh")!;

describe("a released hold is never a yes that still stands (I2)", () => {
  it("a rule that now excludes Minh releases the hold: Minh is not named", async () => {
    const { h, id } = await minhHeld();
    // The agency's CPR rule (seeded) now excludes Minh: Minh's CPR card is gone. The campaign's pinned rules still apply.
    h.db.prepare("DELETE FROM credentials WHERE caregiver_id = 'cg_minh'").run();
    await h.coord.rulesChanged("demo");
    const lane = minhLane(h, id);
    expect(lane.state).toBe("released");
    expect(lane.reason).toMatch(/CPR/); // the engine's own rule text, which the old deny-list never matched
    const b = h.coord.board(id);
    expect(saidYesNotBooked(b)).toEqual([]);
    expect(escalationLines(b, "waves_exhausted").sentence).not.toContain("Minh");
  });

  it("the scheduler's 'no' releases the hold: Minh is not named", async () => {
    const { h, id } = await minhHeld();
    await h.coord.reject({ campaignId: id, reason: "Dana said no" });
    const lane = minhLane(h, id);
    expect([lane.state, lane.reason]).toEqual(["released", "Dana said no"]);
    const b = h.coord.board(id);
    expect(saidYesNotBooked(b)).toEqual([]);
    expect(escalationLines(b, "waves_exhausted").sentence).not.toContain("Minh");
  });
});
