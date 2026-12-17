import { describe, expect, it } from "vitest";
import { parseRule } from "../../src/rules/catalog.js";
import { optOutRule, proposalFromDecline } from "../../src/rules/proposals.js";

describe("proposals (pure)", () => {
  it("turns an availability change into a valid caregiver rule and a plain sentence", () => {
    const p = proposalFromDecline({ id: "r_grace_1", caregiverId: "cg_grace", firstName: "Grace", change: { windows: [{ start: "06:00", end: "12:00" }], until: "2027-03-01" } });
    expect(parseRule(p.rule)).toEqual(p.rule);
    expect(p.rule).toMatchObject({ scope: "caregiver", subjectId: "cg_grace", type: "caregiver_unavailable" });
    expect(p.sentence).toBe("Don't offer Grace shifts between 06:00 and 12:00 until 2027-03-01.");
  });

  it("turns an opt-out into a no_calls rule with a stable id", () => {
    const o = optOutRule({ caregiverId: "cg_rosa", firstName: "Rosa" });
    expect(o.rule).toEqual({ id: "r_cg_rosa_no_calls", scope: "caregiver", subjectId: "cg_rosa", type: "caregiver_unavailable", params: { kind: "no_calls" } });
    expect(o.sentence).toBe("Don't call Rosa about open shifts.");
  });
});
