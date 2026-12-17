import { describe, expect, it } from "vitest";
import { runCampaignSim } from "../../src/sim/campaign-sim.js";
import { formatSimRun } from "../../src/sim/sim-report.js";

describe("formatSimRun", () => {
  it("prints the timeline and each call, labelled played by AI", async () => {
    const r = await runCampaignSim({ now: new Date("2026-12-10T10:02:00Z"), goals: { cg_minh: { kind: "accept" } } });
    const text = formatSimRun(r, "America/New_York");
    expect(text.split("\n").slice(0, 4)).toEqual([
      "SIMULATED RUN — no real calls were placed; caregivers played by AI.",
      "Campaign FILLED — Mrs. Alvarez, rules v1",
      "",
      "05:02:00  Lan can't make it to Mrs. Alvarez's 8:00 a.m.–12:00 p.m. shift.",
    ]);
    expect(text).toContain("— Minh (won, played by AI)");
    expect(text).toContain("Covered: You're booked. Thank you so much!");
    expect(text).toContain("Covered: It's at 214 Pine Street.");
    expect(text).toMatch(/Filled by Minh in \d+ s \(auto, simulated\)\.$/);
    r.db.close();
  });
});
