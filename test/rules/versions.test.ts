import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog.js";
import { applyChange, diffRules } from "../../src/rules/versions.js";
import { EXAMPLE_RULES } from "./fixtures.js";

const ot = (mode: "allow" | "ask" | "never"): Rule =>
  ({ id: "r_overtime", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode } });

describe("applyChange", () => {
  it("replaces in place, appends new ids and removes by id", () => {
    const next = applyChange(EXAMPLE_RULES, {
      upsert: [ot("never"), { id: "r_new", scope: "agency", subjectId: null, type: "credential_required", params: { credentials: ["HHA"] } }],
      remove: ["r_cpr"],
    });
    expect(next.map((r) => r.id)).toEqual([
      "r_approval", "r_waves", "r_quiet", "r_overtime", "r_okafor_gender", "r_chen_lang", "r_alvarez_dog", "r_alvarez_family", "r_rosa_mornings", "r_new",
    ]);
    expect(next.find((r) => r.id === "r_overtime")).toEqual(ot("never"));
    expect(EXAMPLE_RULES.find((r) => r.id === "r_overtime")).toEqual(ot("ask"));
  });
});

describe("diffRules", () => {
  it("lists added, removed and changed rules", () => {
    const after = applyChange(EXAMPLE_RULES, { upsert: [ot("never")], remove: ["r_quiet"] });
    const d = diffRules(EXAMPLE_RULES, [...after, { ...EXAMPLE_RULES[0]!, id: "r_extra" } as Rule]);
    expect(d.added.map((r) => r.id)).toEqual(["r_extra"]);
    expect(d.removed.map((r) => r.id)).toEqual(["r_quiet"]);
    expect(d.changed).toEqual([{ before: ot("ask"), after: ot("never") }]);
    expect(diffRules(EXAMPLE_RULES, EXAMPLE_RULES)).toEqual({ added: [], removed: [], changed: [] });
  });
});
