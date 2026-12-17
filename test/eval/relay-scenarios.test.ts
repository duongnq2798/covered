import { describe, expect, it } from "vitest";
import { openDb } from "../../src/domain/db.js";
import { runSuite } from "../../src/eval/runner.js";
import { RELAY_SCENARIOS } from "../../src/eval/scenarios/relay.js";
import { CAMPAIGN_SCENARIOS } from "../../src/eval/scenarios/campaign.js";

describe("Plan 2b eval scenarios", () => {
  it("every relay scenario passes offline", async () => {
    const r = await runSuite(RELAY_SCENARIOS, { db: openDb(":memory:") });
    expect(r.results.map((x) => [x.id, x.status, x.failures])).toEqual(RELAY_SCENARIOS.map((s) => [s.id, "pass", []]));
  }, 90_000);

  it("the voicemail and spend-ceiling SIM scenarios pass", async () => {
    const picked = CAMPAIGN_SCENARIOS.filter((s) => s.id === "voicemail" || s.id === "spend-ceiling");
    expect(picked).toHaveLength(2);
    const r = await runSuite(picked, { db: openDb(":memory:") });
    expect(r.results.map((x) => [x.id, x.status, x.failures])).toEqual(picked.map((s) => [s.id, "pass", []]));
  });
});
