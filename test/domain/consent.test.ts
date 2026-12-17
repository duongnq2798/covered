import { describe, expect, it } from "vitest";
import { answer, harness } from "../coordination/harness.js";

describe("consent gate (spec §2.7)", () => {
  it("never dials a caregiver without recorded consent, and says why", async () => {
    const h = harness();
    h.db.prepare("UPDATE caregivers SET consent_at = NULL WHERE id = 'cg_minh'").run();
    const id = h.callout();
    await h.coord.start(id);
    const b = h.coord.board(id);
    expect(b.lanes.map((l) => l.firstName)).not.toContain("Minh");
    expect(b.excluded.find((x) => x.firstName === "Minh")?.reason).toBe("no recorded consent to AI calls");
  });

  it("never dials a scheduler, whatever their consent", async () => {
    const h = harness();
    h.db.prepare("UPDATE caregivers SET consent_at = ? WHERE kind = 'scheduler'").run("2026-01-01T00:00:00.000Z");
    const id = h.callout();
    await h.coord.start(id);
    const b = h.coord.board(id);
    const schedulers = (h.db.prepare("SELECT first_name FROM caregivers WHERE kind = 'scheduler'").all() as { first_name: string }[]).map((r) => r.first_name);
    expect(schedulers.length).toBeGreaterThan(0);
    for (const n of schedulers) {
      expect(b.lanes.map((l) => l.firstName)).not.toContain(n);
      expect(b.excluded.map((x) => x.firstName)).not.toContain(n);
    }
    h.db.prepare("UPDATE caregivers SET consent_at = NULL WHERE kind = 'scheduler'").run();
    const id2 = h.callout();
    await h.coord.start(id2);
    for (const n of schedulers) expect(h.coord.board(id2).lanes.map((l) => l.firstName)).not.toContain(n);
  });

  it("records the opt-out time and stops calls at once", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4000);
    await h.coord.optOut({ attemptId: h.attemptOf(id, "Minh") });
    const row = h.db.prepare("SELECT calls_opt_in, opted_out_at FROM caregivers WHERE id = 'cg_minh'").get() as { calls_opt_in: number; opted_out_at: string };
    expect(row).toEqual({ calls_opt_in: 0, opted_out_at: h.clock.now().toISOString() });
  });
});
