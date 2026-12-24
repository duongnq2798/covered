import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { SpendGovernor } from "../../src/ops/spend.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const prices = { twilioPerMinUsd: 0.084, twilioInPerMinUsd: 0.0785, amdPerCallUsd: 0.0075, llmInPerMTokUsd: 4, llmOutPerMTokUsd: 20 };

function gov(ceiling = 5, cap = 1) {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  const repo = new Repo(db);
  return { repo, g: new SpendGovernor({ repo, clock: new ManualClock(NOW), prices, dailyCeilingUsd: ceiling, campaignCapUsd: cap }) };
}

describe("SpendGovernor", () => {
  it("bills Twilio per started minute plus AMD on answered calls, and tokens per million", () => {
    const { g } = gov();
    expect(g.recordCall({ sandboxId: "demo", campaignId: "c1", durationSec: 61, answered: true })).toBeCloseTo(2 * 0.084 + 0.0075);
    expect(g.recordCall({ sandboxId: "demo", campaignId: "c1", durationSec: 0, answered: false })).toBe(0);
    expect(g.recordCall({ sandboxId: "demo", campaignId: null, durationSec: 61, answered: false, inbound: true })).toBeCloseTo(2 * 0.0785);
    expect(g.recordLlm({ sandboxId: "demo", campaignId: "c1", inputTokens: 10_000, outputTokens: 1_000 })).toBeCloseTo(0.04 + 0.02);
    expect(g.today()).toMatchObject({ day: "2026-12-10", ceilingUsd: 5 });
    expect(g.today().totalUsd).toBeCloseTo(0.1755 + 0.157 + 0.06);
  });
  it("refuses a wave that would pass the daily ceiling or the campaign cap", () => {
    const { g } = gov(0.5, 0.3);
    expect(g.admitWave({ campaignId: "c1", legs: 3 })).toEqual({ ok: true }); // 3 × 0.0915 = 0.2745
    g.recordCall({ sandboxId: "demo", campaignId: "c1", durationSec: 60, answered: true }); // 0.0915
    expect(g.admitWave({ campaignId: "c1", legs: 3 })).toEqual({ ok: false, reason: "campaign_cap" });
    g.recordCall({ sandboxId: "demo", campaignId: "c2", durationSec: 240, answered: true }); // 0.3435
    expect(g.admitWave({ campaignId: "c3", legs: 1 })).toEqual({ ok: false, reason: "daily_ceiling" });
  });
});
