import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog.js";
import { answer, harness } from "./harness.js";

const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };

async function held(holdRecheckMs?: number) {
  const h = harness({ scripts: { cg_minh: answer() }, rules: [askFirst], holdRecheckMs });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") })).toMatchObject({ kind: "pending_approval" });
  expect(h.coord.board(id).pending?.firstName).toBe("Minh");
  return { h, id };
}

describe("held caregivers are re-checked (R4)", () => {
  it("releases a held caregiver who became ineligible when the re-check interval elapses, with no other event", async () => {
    // Let every other lane's ring and backstop timers run out first, so only the re-check timer can still fire.
    const { h, id } = await held(100_000);
    await h.clock.advance(60_000);
    expect(h.coord.board(id).pending?.firstName).toBe("Minh");
    h.db.prepare("UPDATE caregivers SET active = 0 WHERE id = 'cg_minh'").run();
    await h.clock.advance(30_000);
    expect(h.coord.board(id).pending?.firstName).toBe("Minh"); // 30 s into a 100 s interval: not yet
    await h.clock.advance(60_000);
    expect(h.coord.board(id).pending).toBeNull();
    expect(h.types(id)).toContain("campaign.hold_released");
  });

  it("rulesChanged re-checks every held campaign of the sandbox at once", async () => {
    const { h, id } = await held();
    h.db.prepare("UPDATE caregivers SET active = 0 WHERE id = 'cg_minh'").run();
    await h.coord.rulesChanged("demo");
    expect(h.coord.board(id).pending).toBeNull();
  });

  it("keeps an eligible hold through the re-check", async () => {
    const { h, id } = await held();
    await h.clock.advance(61_000);
    expect(h.coord.board(id).pending?.firstName).toBe("Minh");
  });
});
