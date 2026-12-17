import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { loadEvalFacts } from "../../src/domain/facts-loader.js";
import { rank } from "../../src/domain/ranking.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import { replaySince, TraceStore } from "../../src/domain/trace-store.js";
import { evaluate } from "../../src/rules/evaluate.js";

/** 06:30 in New York: after quiet hours, so the waves are not empty. */
const NOW = new Date("2026-12-10T11:30:00Z");
const TZ = "America/New_York";
let db: Db;
let rules: RulesRepo;
let traces: TraceStore;

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  rules = new RulesRepo(db);
  traces = new TraceStore(db);
});

function snapshot(campaignId: string, shiftId: string, now = NOW) {
  const facts = loadEvalFacts(db, { sandboxId: "demo", shiftId, calloutCaregiverId: "cg_lan", now, tz: TZ });
  const ruleSet = rules.ruleSet("demo");
  const trace = evaluate({ rules: ruleSet, facts, now, tz: TZ });
  traces.save({ campaignId, sandboxId: "demo", rulesVersion: ruleSet.version, facts, trace, ranking: rank(trace, facts), now });
}

describe("TraceStore", () => {
  it("stores one snapshot per campaign; the first one wins", () => {
    snapshot("cmp_a", "sh_lan_1");
    snapshot("cmp_a", "sh_lan_2", new Date("2026-12-10T12:00:00Z"));
    const t = traces.get("cmp_a");
    expect(t).toMatchObject({ campaignId: "cmp_a", rulesVersion: 1, createdAt: NOW.toISOString() });
    expect(t?.facts.shift.id).toBe("sh_lan_1");
    expect(t?.ranking.candidates.map((c) => c.firstName).slice(0, 3)).toEqual(["Minh", "Grace", "Rosa"]);
    expect(traces.get("cmp_missing")).toBeNull();
  });

  it("replays last night's campaigns under a new rules version without calling anyone", () => {
    snapshot("cmp_a", "sh_lan_1");
    snapshot("cmp_b", "sh_lan_2");
    const eventsBefore = (db.prepare("SELECT COUNT(*) n FROM events").get() as { n: number }).n;
    const v2 = rules.change({
      sandboxId: "demo", author: "dana", note: "allow overtime", now: NOW,
      upsert: [{ id: "r_overtime", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode: "allow" } }],
    });
    const r = replaySince({ traces, rules, sandboxId: "demo", since: new Date("2026-12-10T00:00:00Z"), withVersion: v2, tz: TZ });
expect(r.outcomes.every((o) => o.before.length > 0 && o.after.length > 0)).toBe(true);
    expect(r.outcomes.map((o) => [o.campaignId, o.changed])).toEqual([["cmp_a", true], ["cmp_b", true]]);
    expect(r.summary).toBe("With this change, 2 of 2 call-outs would have gone differently: Tuan would have been called in the first wave instead of Rosa; Tuan would have been called in the first wave instead of Mei.");
    expect((db.prepare("SELECT COUNT(*) n FROM events").get() as { n: number }).n).toBe(eventsBefore);
    expect(rules.currentVersion("demo")).toBe(2);
  });
});
