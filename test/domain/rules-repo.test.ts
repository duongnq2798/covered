import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../../src/domain/db.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import type { Rule } from "../../src/rules/catalog.js";
import { EXAMPLE_RULES } from "../rules/fixtures.js";

const T1 = new Date("2026-12-09T20:00:00Z");
const T2 = new Date("2026-12-10T08:00:00Z");
let rules: RulesRepo;
beforeEach(() => {
  rules = new RulesRepo(openDb(":memory:"));
});

describe("RulesRepo", () => {
  it("starts at version 0 with no rules", () => {
    expect(rules.currentVersion("demo")).toBe(0);
    expect(rules.ruleSet("demo")).toEqual({ version: 0, rules: [] });
  });

  it("commits a full snapshot as a new version and reads it back in order", () => {
    expect(rules.commit({ sandboxId: "demo", rules: EXAMPLE_RULES, author: "seed", note: "initial rules", now: T1 })).toBe(1);
    expect(rules.ruleSet("demo")).toEqual({ version: 1, rules: EXAMPLE_RULES });
    expect(rules.ruleSet("other")).toEqual({ version: 0, rules: [] });
  });

  it("keeps old versions readable after a change, so a campaign can stay pinned", () => {
    rules.commit({ sandboxId: "demo", rules: EXAMPLE_RULES, author: "seed", note: "", now: T1 });
    const stricter: Rule = { id: "r_overtime", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode: "never" } };
    expect(rules.change({ sandboxId: "demo", upsert: [stricter], remove: ["r_quiet"], author: "dana", note: "no overtime this month", now: T2 })).toBe(2);
    expect(rules.ruleSet("demo", 1).rules).toEqual(EXAMPLE_RULES);
    expect(rules.ruleSet("demo", 2).rules.find((r) => r.id === "r_overtime")).toEqual(stricter);
    expect(rules.ruleSet("demo", 2).rules.some((r) => r.id === "r_quiet")).toBe(false);
  });

  it("reverts by writing the old snapshot as a new version, and keeps history with diffs", () => {
    rules.commit({ sandboxId: "demo", rules: EXAMPLE_RULES, author: "seed", note: "initial", now: T1 });
    rules.change({ sandboxId: "demo", remove: ["r_cpr"], author: "dana", note: "CPR check paused", now: T2 });
    expect(rules.revert({ sandboxId: "demo", toVersion: 1, author: "dana", now: T2 })).toBe(3);
    expect(rules.ruleSet("demo").rules).toEqual(EXAMPLE_RULES);
    const h = rules.history("demo");
    expect(h.map((e) => [e.version, e.author, e.note])).toEqual([[3, "dana", "revert to version 1"], [2, "dana", "CPR check paused"], [1, "seed", "initial"]]);
    expect(h[1]?.diff.removed.map((r) => r.id)).toEqual(["r_cpr"]);
    expect(h[0]?.diff.added.map((r) => r.id)).toEqual(["r_cpr"]);
    expect(h[2]?.diff.added).toHaveLength(10);
  });

  it("refuses invalid rules, duplicate ids and unknown versions without writing anything", () => {
    const bad = { ...EXAMPLE_RULES[5]!, scope: "agency", subjectId: null } as unknown as Rule;
    expect(() => rules.commit({ sandboxId: "demo", rules: [bad], author: "x", note: "", now: T1 })).toThrow();
    expect(() => rules.commit({ sandboxId: "demo", rules: [EXAMPLE_RULES[0]!, EXAMPLE_RULES[0]!], author: "x", note: "", now: T1 }))
      .toThrow(/duplicate rule id r_approval/);
    expect(rules.currentVersion("demo")).toBe(0);
    expect(() => rules.ruleSet("demo", 5)).toThrow(/unknown rules version 5/);
    expect(() => rules.revert({ sandboxId: "demo", toVersion: 9, author: "x", now: T1 })).toThrow(/unknown rules version 9/);
  });
});
