import { describe, expect, it } from "vitest";
import { rank } from "../../src/domain/ranking.js";
import type { Rule, RuleSet } from "../../src/rules/catalog.js";
import { replayCampaign, replaySummary, type CampaignSnapshot } from "../../src/rules/replay.js";
import { caregiver, facts, NOW, TZ } from "./facts-fixture.js";

const snapshot: CampaignSnapshot = {
  campaignId: "cmp_1", rulesVersion: 1, evaluatedAt: NOW.toISOString(),
  facts: facts([
    caregiver({ id: "cg_minh", lat: 42.66, lng: -73.77, visitsWithClient: 6 }),
    caregiver({ id: "cg_grace", lat: 42.64, lng: -73.74 }),
    caregiver({ id: "cg_rosa", lat: 42.7, lng: -73.8 }),
    caregiver({ id: "cg_tuan", lat: 42.67, lng: -73.76, weeklyHoursScheduled: 38 }),
  ]),
};
const ot = (mode: "allow" | "ask"): Rule => ({ id: "r_ot", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode } });
const v = (version: number, rules: Rule[]): RuleSet => ({ version, rules });
const BEFORE = v(1, [ot("ask")]);

describe("replayCampaign", () => {
  it("changes nothing under the same rules", () => {
    expect(replayCampaign(snapshot, BEFORE, v(2, [ot("ask")]), TZ, rank)).toMatchObject({
      before: ["Minh", "Grace", "Rosa"], after: ["Minh", "Grace", "Rosa"], changed: false, sentence: null,
    });
  });

  it("names who would have been in the first wave instead", () => {
    expect(replayCampaign(snapshot, BEFORE, v(2, [ot("allow")]), TZ, rank)).toMatchObject({
      after: ["Minh", "Tuan", "Grace"], changed: true, sentence: "Tuan would have been called in the first wave instead of Rosa.",
    });
  });

  it("names who would have been called first, with the local time", () => {
    const minhMornings: Rule = { id: "r_m", scope: "caregiver", subjectId: "cg_minh", type: "caregiver_unavailable", params: { kind: "windows", windows: [{ start: "06:00", end: "12:00" }], until: null } };
    expect(replayCampaign(snapshot, BEFORE, v(2, [ot("allow"), minhMornings]), TZ, rank).sentence).toBe("Tuan would have been called first at 5:02.");
  });

  it("says when nobody could have been called, and is deterministic", () => {
    const lang: Rule = { id: "r_l", scope: "client", subjectId: "cl_alvarez", type: "language_required", params: { languages: ["fr"] } };
    const a = replayCampaign(snapshot, BEFORE, v(2, [lang]), TZ, rank);
    expect(a.sentence).toBe("Nobody could have been called for Mrs. Alvarez at 5:02.");
    expect(replayCampaign(structuredClone(snapshot), BEFORE, v(2, [lang]), TZ, rank)).toEqual(a);
  });
});

describe("replaySummary", () => {
  it("counts changed call-outs and quotes each sentence", () => {
    const changed = replayCampaign(snapshot, BEFORE, v(2, [ot("allow")]), TZ, rank);
    const same = replayCampaign({ ...snapshot, campaignId: "cmp_2" }, BEFORE, BEFORE, TZ, rank);
    expect(replaySummary([changed, same, { ...same, campaignId: "cmp_3" }]))
      .toBe("With this change, 1 of 3 call-outs would have gone differently: Tuan would have been called in the first wave instead of Rosa.");
    expect(replaySummary([same])).toBe("With this change, the 1 call-out would have gone the same way.");
    expect(replaySummary([same, { ...same, campaignId: "cmp_3" }])).toBe("With this change, all 2 call-outs would have gone the same way.");
    expect(replaySummary([changed])).toBe("With this change, the 1 call-out would have gone differently: Tuan would have been called in the first wave instead of Rosa.");
    expect(replaySummary([])).toBe("There are no past call-outs to replay.");
  });
});
