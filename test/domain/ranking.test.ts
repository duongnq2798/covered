import { describe, expect, it } from "vitest";
import { driveMinutes, rank } from "../../src/domain/ranking.js";
import type { Rule } from "../../src/rules/catalog.js";
import { evaluate } from "../../src/rules/evaluate.js";
import type { CaregiverFacts } from "../../src/rules/facts.js";
import { caregiver, facts, NOW, TZ } from "../rules/facts-fixture.js";

const ALVAREZ = { lat: 42.655, lng: -73.76 };
const ranked = (cgs: CaregiverFacts[], rules: Rule[] = [], client: Partial<ReturnType<typeof facts>["client"]> = {}) => {
  const f = facts(cgs);
  f.client = { ...f.client, ...client };
  return rank(evaluate({ rules: { version: 4, rules }, facts: f, now: NOW, tz: TZ }), f);
};

describe("driveMinutes", () => {
  it("uses 2 minutes per straight-line km, rounded", () => {
    expect(driveMinutes(ALVAREZ, { lat: 42.66, lng: -73.77 })).toBe(2);
    expect(driveMinutes(ALVAREZ, { lat: 42.7, lng: -73.8 })).toBe(12);
    expect(driveMinutes(ALVAREZ, ALVAREZ)).toBe(0);
  });
});

describe("rank", () => {
  const minh = caregiver({ id: "cg_minh", lat: 42.66, lng: -73.77, visitsWithClient: 6, gender: "male" });
  const grace = caregiver({ id: "cg_grace", lat: 42.64, lng: -73.74, languages: ["es", "en"] });
  const rosa = caregiver({ id: "cg_rosa", lat: 42.7, lng: -73.8, languages: ["en", "es"] });

  it("scores continuity, distance and language, with short reasons for the Board", () => {
    const r = ranked([rosa, grace, minh]);
    expect(r.rulesVersion).toBe(4);
    expect(r.candidates).toEqual([
      { caregiverId: "cg_minh", firstName: "Minh", rank: 1, score: 3.8, reasons: ["worked with Mrs. Alvarez 6×", "2 min away"] },
      { caregiverId: "cg_grace", firstName: "Grace", rank: 2, score: 0.5, reasons: ["5 min away"] },
      { caregiverId: "cg_rosa", firstName: "Rosa", rank: 3, score: -0.2, reasons: ["12 min away"] },
    ]);
  });

  it("names the language only when the client does not speak English", () => {
    const r = ranked([grace, minh], [], { language: "es-US" });
    expect(r.candidates.map((c) => c.caregiverId)).toEqual(["cg_minh", "cg_grace"]);
    expect(r.candidates[1]?.reasons).toEqual(["5 min away", "speaks Spanish"]);
    expect(r.candidates[0]?.score).toBe(2.8);
  });

  it("puts fewer offers this week first among near-equal scores, and says so", () => {
    const a = caregiver({ id: "cg_a", lat: 42.66, lng: -73.77, offersThisWeek: 3 });
    const b = caregiver({ id: "cg_b", lat: 42.661, lng: -73.771, offersThisWeek: 0 });
    const r = ranked([a, b]);
    expect(r.candidates.map((c) => c.caregiverId)).toEqual(["cg_b", "cg_a"]);
    expect(r.candidates[1]?.reasons).toContain("3 offers this week");
  });

  it("never lets fairness beat a clearly better score", () => {
    const close = caregiver({ id: "cg_close", lat: 42.656, lng: -73.761, offersThisWeek: 5 });
    const far = caregiver({ id: "cg_far", lat: 42.75, lng: -73.9, offersThisWeek: 0 });
    expect(ranked([far, close]).candidates.map((c) => c.caregiverId)).toEqual(["cg_close", "cg_far"]);
  });

  it("keeps excluded and needs-approval caregivers out of the candidates, with the rule that decided", () => {
    const tuan = caregiver({ id: "cg_tuan", weeklyHoursScheduled: 38 });
    const amara = caregiver({ id: "cg_amara", allergies: ["dog"] });
    const lan = caregiver({ id: "cg_lan" });
    const rules: Rule[] = [
      { id: "r_ot", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode: "ask" } },
      { id: "r_dog", scope: "client", subjectId: "cl_alvarez", type: "hazard_exclusion", params: { hazards: ["dog"] } },
    ];
    const r = ranked([minh, tuan, amara, lan], rules);
    expect(r.candidates.map((c) => c.caregiverId)).toEqual(["cg_minh"]);
    expect(r.needsApproval).toEqual([{ caregiverId: "cg_tuan", firstName: "Tuan", reasons: ["would reach 42 h"] }]);
    expect(r.excluded).toEqual([
      { caregiverId: "cg_amara", firstName: "Amara", rule: "hazard_exclusion", reason: "can't be around dog" },
      { caregiverId: "cg_lan", firstName: "Lan", rule: "callout_caregiver", reason: "called out of this shift" },
    ]);
  });

  it("does not use reliability: inputs differing only in reliability rank identically", () => {
    // `reliability` is not a CaregiverFacts field; attach it anyway to prove rank() ignores it.
    const withReliability = (id: string, reliability: number) =>
      ({ ...caregiver({ id, lat: 42.66, lng: -73.77, visitsWithClient: 2 }), reliability }) as CaregiverFacts;
    const high = ranked([withReliability("cg_p", 0.99), withReliability("cg_q", 0.1), minh]);
    const low = ranked([withReliability("cg_p", 0.1), withReliability("cg_q", 0.99), minh]);
    expect(low).toEqual(high);
    expect(high.candidates.map((c) => c.caregiverId)).toEqual(["cg_minh", "cg_p", "cg_q"]);
  });
});
