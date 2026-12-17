import { describe, expect, it } from "vitest";
import { watchStoredStatus } from "../../src/coordination/status-invariant.js";
import { harness } from "./harness.js";

describe("watchStoredStatus (spec §6.2: stored status == folded status after every commit)", () => {
  it("checks every outermost commit of a campaign and finds nothing wrong in a normal run", async () => {
    const h = harness({ scripts: { cg_minh: { kind: "answer", by: "human", ringMs: 2000 } } });
    const w = watchStoredStatus(h.events, h.db);
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(3000);
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    await h.clock.advance(1000);
    expect(w.mismatches).toEqual([]);
    expect(w.checks()).toBeGreaterThan(3);
    w.stop();
  });

  it("reports a commit whose stored status disagrees with the fold, once, after the outermost commit only", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    const w = watchStoredStatus(h.events, h.db);
    const before = w.checks();
    h.events.commit((emit) => {
      // A nested commit sees the half-done state; it must not be checked on its own.
      h.events.commit((inner) => { inner({ sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "callout.update", text: "x" }); });
      h.db.prepare("UPDATE campaigns SET status = 'FILLED' WHERE id = ?").run(id);
      emit({ sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "callout.update", text: "y" });
    });
    expect(w.checks() - before).toBe(1);
    expect(w.mismatches).toHaveLength(1);
    expect(w.mismatches[0]).toMatch(/stored FILLED, folded DIALING/);
    w.stop();
    h.events.commit((emit) => { emit({ sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "callout.update", text: "z" }); });
    expect(w.mismatches).toHaveLength(1);
  });
});
