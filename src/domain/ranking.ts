import { languageName } from "../rules/catalog.js";
import { primaryLanguage, type DecisionTrace } from "../rules/evaluate.js";
import type { EvalFacts } from "../rules/facts.js";

// Pure: no I/O. Reliability is deliberately not an input (spec §5.3 ruling: it would cut hours invisibly).
export const SCORE = { continuity: 3, perDriveMinute: -0.1, languageMatch: 1, nearEqualWidth: 0.5 } as const;

export interface RankedCandidate {
  caregiverId: string;
  firstName: string;
  rank: number;
  score: number;
  reasons: string[];
}
export interface ExcludedCandidate {
  caregiverId: string;
  firstName: string;
  /** The rule type (or fixed constraint) of the first failing check. */
  rule: string;
  reason: string;
}
export interface ApprovalCandidate {
  caregiverId: string;
  firstName: string;
  reasons: string[];
}
export interface Ranking {
  rulesVersion: number;
  candidates: RankedCandidate[];
  needsApproval: ApprovalCandidate[];
  excluded: ExcludedCandidate[];
}

const rad = (d: number) => (d * Math.PI) / 180;

/** Drive-time proxy: straight-line km × 2 minutes (v1 §6), rounded to whole minutes. */
export function driveMinutes(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h));
  return Math.round(km * 2);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function rank(trace: DecisionTrace, facts: EvalFacts): Ranking {
  const byId = new Map(facts.caregivers.map((c) => [c.id, c]));
  const clientLang = primaryLanguage(facts.client.language);
  const scored: (RankedCandidate & { offers: number })[] = [];
  const needsApproval: ApprovalCandidate[] = [];
  const excluded: ExcludedCandidate[] = [];

  for (const t of trace.caregivers) {
    if (t.eligibility === "excluded") {
      const first = t.outcomes.find((o) => o.result === "fail")!;
      excluded.push({ caregiverId: t.caregiverId, firstName: t.firstName, rule: first.type, reason: first.reason ?? first.type });
      continue;
    }
    if (t.eligibility === "needs_approval") {
      needsApproval.push({ caregiverId: t.caregiverId, firstName: t.firstName, reasons: t.reasons });
      continue;
    }
    const cg = byId.get(t.caregiverId);
    if (!cg) continue;
    const minutes = driveMinutes(cg, facts.client);
    const speaks = cg.languages.includes(clientLang);
    const score = round2(
      (cg.visitsWithClient > 0 ? SCORE.continuity : 0) + SCORE.perDriveMinute * minutes + (speaks ? SCORE.languageMatch : 0),
    );
    const reasons: string[] = [];
    if (cg.visitsWithClient > 0) reasons.push(`worked with ${facts.client.displayName} ${cg.visitsWithClient}×`);
    reasons.push(`${minutes} min away`);
    if (speaks && clientLang !== "en") reasons.push(`speaks ${languageName(clientLang)}`);
    if (cg.offersThisWeek > 0) reasons.push(`${cg.offersThisWeek} offer${cg.offersThisWeek === 1 ? "" : "s"} this week`);
    scored.push({ caregiverId: cg.id, firstName: cg.firstName, rank: 0, score, reasons, offers: cg.offersThisWeek });
  }

  // Near-equal scores share a bucket; inside a bucket, fewer offers this week go first (fairness rotation).
  const bucket = (s: number) => Math.round(s / SCORE.nearEqualWidth);
  scored.sort((a, b) =>
    bucket(b.score) - bucket(a.score) || a.offers - b.offers || b.score - a.score ||
    a.firstName.localeCompare(b.firstName) || a.caregiverId.localeCompare(b.caregiverId));

  return {
    rulesVersion: trace.rulesVersion,
    candidates: scored.map(({ offers: _offers, ...c }, i) => ({ ...c, rank: i + 1 })),
    needsApproval,
    excluded,
  };
}
