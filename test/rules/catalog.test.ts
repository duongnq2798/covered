import { describe, expect, it } from "vitest";
import { ALLOWED_SCOPES, RULE_TYPES, RuleSchema, describeRule, joinList, parseRule } from "../../src/rules/catalog.js";
import { EXAMPLE_RULES, nameOf } from "./fixtures.js";

describe("catalog", () => {
  it("has exactly the ten spec rule types, each with allowed scopes", () => {
    expect(RULE_TYPES).toEqual([
      "approval_mode", "wave_policy", "quiet_hours", "overtime_policy", "credential_required",
      "caregiver_gender", "language_required", "hazard_exclusion", "family_notification", "caregiver_unavailable",
    ]);
    expect(Object.keys(ALLOWED_SCOPES).sort()).toEqual([...RULE_TYPES].sort());
  });

  it("accepts one valid rule of every type", () => {
    for (const r of EXAMPLE_RULES) expect(parseRule(r)).toEqual(r);
    expect(new Set(EXAMPLE_RULES.map((r) => r.type)).size).toBe(10);
  });

  it("accepts the opt-out form of caregiver_unavailable", () => {
    expect(parseRule({ id: "r_x", scope: "caregiver", subjectId: "cg_rosa", type: "caregiver_unavailable", params: { kind: "no_calls" } }).type)
      .toBe("caregiver_unavailable");
  });

  const bad: [string, unknown][] = [
    ["a scope the type does not allow", { id: "r_x", scope: "agency", subjectId: null, type: "caregiver_gender", params: { allowed: ["male"] } }],
    ["quiet hours on a client", { id: "r_x", scope: "client", subjectId: "cl_a", type: "quiet_hours", params: { window: { start: "21:00", end: "06:00" }, urgentWithinHours: 4 } }],
    ["an agency rule with a subject", { id: "r_x", scope: "agency", subjectId: "cl_a", type: "credential_required", params: { credentials: ["CPR"] } }],
    ["a client rule without a subject", { id: "r_x", scope: "client", subjectId: null, type: "hazard_exclusion", params: { hazards: ["dog"] } }],
    ["an unknown type", { id: "r_x", scope: "agency", subjectId: null, type: "pay_rate", params: {} }],
    ["an extra parameter", { id: "r_x", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode: "ask", pay: 2 } }],
    ["a malformed time", { id: "r_x", scope: "agency", subjectId: null, type: "quiet_hours", params: { window: { start: "9pm", end: "06:00" }, urgentWithinHours: 4 } }],
    ["an empty window", { id: "r_x", scope: "agency", subjectId: null, type: "quiet_hours", params: { window: { start: "06:00", end: "06:00" }, urgentWithinHours: 4 } }],
    ["an unknown gender", { id: "r_x", scope: "client", subjectId: "cl_a", type: "caregiver_gender", params: { allowed: ["robot"] } }],
    ["a language that is not an ISO 639-1 code", { id: "r_x", scope: "client", subjectId: "cl_a", type: "language_required", params: { languages: ["Spanish"] } }],
    ["an id with spaces", { id: "r x", scope: "agency", subjectId: null, type: "credential_required", params: { credentials: ["CPR"] } }],
  ];
  it.each(bad)("rejects %s", (_name, raw) => {
    expect(RuleSchema.safeParse(raw).success).toBe(false);
  });
});

describe("describeRule", () => {
  const sentence = (id: string) => describeRule(EXAMPLE_RULES.find((r) => r.id === id)!, nameOf);

  it("renders every example as one plain sentence", () => {
    expect(sentence("r_approval")).toBe("Book the first eligible caregiver who says yes, without asking the scheduler.");
    expect(sentence("r_waves")).toBe("Call 3 caregivers at a time, up to 2 rounds, ringing for 25 seconds; hand over to the scheduler after 8 minutes (sooner when the shift starts soon).");
    expect(sentence("r_quiet")).toBe("Don't call caregivers between 21:00 and 06:00 unless the shift starts within 4 hours.");
    expect(sentence("r_overtime")).toBe("Ask the scheduler before offering a shift that takes someone past 40 hours a week.");
    expect(sentence("r_cpr")).toBe("Every caregiver needs a valid CPR.");
    expect(sentence("r_okafor_gender")).toBe("Only send male caregivers to Mr. Okafor.");
    expect(sentence("r_chen_lang")).toBe("Mrs. Chen's caregivers must speak Chinese.");
    expect(sentence("r_alvarez_dog")).toBe("Don't send caregivers who list dog as an allergy or limit to Mrs. Alvarez.");
    expect(sentence("r_alvarez_family")).toBe("Tell Mrs. Alvarez's family who is coming instead.");
    expect(sentence("r_rosa_mornings")).toBe("Don't offer Rosa shifts between 06:00 and 12:00 until 2027-03-01.");
  });

  it("covers the other parameter branches", () => {
    expect(describeRule({ id: "r_a", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 15, onTimeout: "book" } }))
      .toBe("Ask the scheduler before booking; after 15 minutes without an answer, book anyway.");
    expect(describeRule({ id: "r_o", scope: "caregiver", subjectId: "cg_rosa", type: "caregiver_unavailable", params: { kind: "no_calls" } }, nameOf))
      .toBe("Don't call Rosa about open shifts.");
    expect(describeRule({ id: "r_f", scope: "agency", subjectId: null, type: "family_notification", params: { enabled: false, contactId: null } }))
      .toBe("Don't call families about replacements.");
    expect(describeRule({ id: "r_q", scope: "caregiver", subjectId: "cg_rosa", type: "quiet_hours", params: { window: { start: "20:00", end: "08:00" }, urgentWithinHours: 0 } }, nameOf))
      .toBe("Don't call Rosa between 20:00 and 08:00.");
    expect(joinList(["female", "nonbinary"], "or")).toBe("female or nonbinary");
    expect(joinList(["CPR", "HHA", "TB test"])).toBe("CPR, HHA and TB test");
  });
});
