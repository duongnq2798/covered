import { describe, expect, it } from "vitest";
import { rank } from "../../src/domain/ranking.js";
import { RuleSchema, type Rule } from "../../src/rules/catalog.js";
import { evaluate } from "../../src/rules/evaluate.js";
import type { CaregiverFacts } from "../../src/rules/facts.js";
import { caregiver, facts, NOW, TZ } from "../rules/facts-fixture.js";
import { mulberry32, pick } from "../support/prng.js";

const IDS = ["cg_a", "cg_b", "cg_c", "cg_d", "cg_e", "cg_f", "cg_g", "cg_h", "cg_i", "cg_lan"];

function randomCaregiver(rnd: () => number, id: string): CaregiverFacts {
  return caregiver({
    id,
    active: rnd() > 0.1,
    callsOptIn: rnd() > 0.1,
    gender: pick(rnd, ["female", "male", "nonbinary", "unspecified"] as const),
    languages: rnd() > 0.5 ? ["en"] : pick(rnd, [["en", "es"], ["es"], ["en", "zh"], ["vi"]]),
    allergies: rnd() > 0.7 ? [pick(rnd, ["dog", "cat", "smoke"])] : [],
    skills: rnd() > 0.1 ? ["personal_care"] : [],
    lat: 42.6 + rnd() * 0.2,
    lng: -73.9 + rnd() * 0.2,
    weeklyHoursScheduled: Math.floor(rnd() * 45),
    credentials: rnd() > 0.2 ? [{ name: "CPR", validUntil: pick(rnd, ["2026-12-01", "2027-06-30"]) }] : [],
    busy: rnd() > 0.85 ? [{ shiftId: "sh_x", startAt: "2026-12-10T15:00:00.000Z", endAt: "2026-12-10T18:00:00.000Z" }] : [],
    visitsWithClient: rnd() > 0.7 ? Math.ceil(rnd() * 8) : 0,
    offersThisWeek: Math.floor(rnd() * 4),
  });
}

function randomRules(rnd: () => number): Rule[] {
  const gens: (() => unknown)[] = [
    () => ({ id: "r_quiet", scope: "agency", subjectId: null, type: "quiet_hours", params: { window: { start: "21:00", end: "06:00" }, urgentWithinHours: pick(rnd, [0, 2, 4]) } }),
    () => ({ id: "r_ot", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode: pick(rnd, ["allow", "ask", "never"]) } }),
    () => ({ id: "r_cpr", scope: "agency", subjectId: null, type: "credential_required", params: { credentials: ["CPR"] } }),
    () => ({ id: "r_gender", scope: "client", subjectId: "cl_alvarez", type: "caregiver_gender", params: { allowed: [pick(rnd, ["female", "male", "nonbinary"])] } }),
    () => ({ id: "r_lang", scope: "client", subjectId: "cl_alvarez", type: "language_required", params: { languages: [pick(rnd, ["en", "es"])] } }),
    () => ({ id: "r_dog", scope: "client", subjectId: "cl_alvarez", type: "hazard_exclusion", params: { hazards: [pick(rnd, ["dog", "cat"])] } }),
    () => ({ id: "r_unavail", scope: "caregiver", subjectId: pick(rnd, IDS), type: "caregiver_unavailable", params: { kind: "windows", windows: [{ start: "06:00", end: "12:00" }], until: null } }),
    () => ({ id: "r_optout", scope: "caregiver", subjectId: pick(rnd, IDS), type: "caregiver_unavailable", params: { kind: "no_calls" } }),
    () => ({ id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 5, onTimeout: "book" } }),
  ];
  return gens.filter(() => rnd() > 0.5).map((g) => RuleSchema.parse(g()));
}

describe("property: no excluded caregiver is ever ranked as a candidate", () => {
  it("holds over 300 random rule sets and rosters", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rnd = mulberry32(seed);
      const f = facts(IDS.map((id) => randomCaregiver(rnd, id)));
      const trace = evaluate({ rules: { version: seed, rules: randomRules(rnd) }, facts: f, now: NOW, tz: TZ });
      const r = rank(trace, f);
      const byId = new Map(trace.caregivers.map((c) => [c.caregiverId, c]));
      for (const c of r.candidates) {
        expect(byId.get(c.caregiverId)?.eligibility, `seed ${seed}: ${c.caregiverId}`).toBe("eligible");
        expect(byId.get(c.caregiverId)?.outcomes.some((o) => o.result !== "pass"), `seed ${seed}`).toBe(false);
      }
      for (const e of r.excluded) expect(byId.get(e.caregiverId)?.eligibility, `seed ${seed}`).toBe("excluded");
      for (const a of r.needsApproval) expect(byId.get(a.caregiverId)?.eligibility, `seed ${seed}`).toBe("needs_approval");
      const all = [...r.candidates, ...r.excluded, ...r.needsApproval].map((x) => x.caregiverId).sort();
      expect(all, `seed ${seed}: every caregiver appears exactly once`).toEqual([...IDS].sort());
      expect(r.candidates.map((c) => c.rank)).toEqual(r.candidates.map((_, i) => i + 1));
      expect(r.candidates.some((c) => c.caregiverId === "cg_lan"), `seed ${seed}: the call-out caregiver`).toBe(false);
    }
  });
});
