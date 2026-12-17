import type { RuleSet } from "./catalog.js";
import { evaluate } from "./evaluate.js";
import type { EvalFacts } from "./facts.js";
import { resolvePolicies } from "./policies.js";
import { hhmm } from "./time.js";

/** What a campaign started from: enough to re-run its decision under other rules, with no calls (ruling R9). */
export interface CampaignSnapshot {
  campaignId: string;
  rulesVersion: number;
  evaluatedAt: string;
  facts: EvalFacts;
}

/** The ranking used for replay; ranking lives in src/domain but is pure, so it is passed in to keep rules free of domain imports. */
export type RankFn = (trace: ReturnType<typeof evaluate>, facts: EvalFacts) => { candidates: { firstName: string }[] };

export interface ReplayOutcome {
  campaignId: string;
  shiftId: string;
  clientName: string;
  /** First-wave names in call order under the rules the campaign ran with, and under the other rules. */
  before: string[];
  after: string[];
  changed: boolean;
  /** One sentence for the rules page, or null when nothing would have changed. */
  sentence: string | null;
}

function firstWave(rules: RuleSet, s: CampaignSnapshot, tz: string, rankFn: RankFn): string[] {
  const trace = evaluate({ rules, facts: s.facts, now: new Date(s.evaluatedAt), tz });
  const size = resolvePolicies(rules.rules, s.facts.client.id).wave.waveSize;
  return rankFn(trace, s.facts).candidates.slice(0, size).map((c) => c.firstName);
}

const clock = (iso: string, tz: string) => hhmm(new Date(iso), tz).replace(/^0/, "");

/** Deterministic: the same snapshot and rules always give the same outcome; nothing is dialled or written. */
export function replayCampaign(s: CampaignSnapshot, before: RuleSet, after: RuleSet, tz: string, rankFn: RankFn): ReplayOutcome {
  const b = firstWave(before, s, tz, rankFn);
  const a = firstWave(after, s, tz, rankFn);
  const changed = JSON.stringify(a) !== JSON.stringify(b);
  let sentence: string | null = null;
  if (changed) {
    if (a.length === 0) sentence = `Nobody could have been called for ${s.facts.client.displayName} at ${clock(s.evaluatedAt, tz)}.`;
    else if (a[0] !== b[0]) sentence = `${a[0]} would have been called first at ${clock(s.evaluatedAt, tz)}.`;
    else {
      const added = a.filter((n) => !b.includes(n));
      const dropped = b.filter((n) => !a.includes(n));
      sentence = added.length
        ? `${added.join(" and ")} would have been called in the first wave${dropped.length ? ` instead of ${dropped.join(" and ")}` : ""}.`
        : `The first wave would have been called in a different order: ${a.join(", ")}.`;
    }
  }
  return { campaignId: s.campaignId, shiftId: s.facts.shift.id, clientName: s.facts.client.displayName, before: b, after: a, changed, sentence };
}

/** "With this change, 1 of 3 call-outs would have gone differently: Tuan would have been called first at 5:03." */
export function replaySummary(outcomes: ReplayOutcome[]): string {
  const n = outcomes.length;
  if (n === 0) return "There are no past call-outs to replay.";
  const changed = outcomes.filter((o) => o.changed);
  const same = n === 1 ? "the 1 call-out would have gone the same way" : `all ${n} call-outs would have gone the same way`;
  if (changed.length === 0) return `With this change, ${same}.`;
  const lead = n === 1 ? "the 1 call-out would have gone differently" : `${changed.length} of ${n} call-outs would have gone differently`;
  return `With this change, ${lead}: ${changed.map((o) => o.sentence!.replace(/\.$/, "")).join("; ")}.`;
}
