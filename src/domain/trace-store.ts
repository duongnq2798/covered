import type { DecisionTrace } from "../rules/evaluate.js";
import type { EvalFacts } from "../rules/facts.js";
import { replayCampaign, replaySummary, type ReplayOutcome } from "../rules/replay.js";
import type { Db } from "./db.js";
import { rank, type Ranking } from "./ranking.js";
import type { RulesRepo } from "./rules-repo.js";

export interface StoredTrace {
  campaignId: string;
  sandboxId: string;
  rulesVersion: number;
  facts: EvalFacts;
  trace: DecisionTrace;
  ranking: Ranking;
  createdAt: string;
}

type Row = Record<string, unknown>;
const toStored = (r: Row): StoredTrace => ({
  campaignId: String(r.campaign_id), sandboxId: String(r.sandbox_id), rulesVersion: Number(r.rules_version),
  facts: JSON.parse(String(r.facts)) as EvalFacts, trace: JSON.parse(String(r.trace)) as DecisionTrace,
  ranking: JSON.parse(String(r.ranking)) as Ranking, createdAt: String(r.created_at),
});

/** One decision snapshot per campaign (ruling R9): what it knew, how it decided, under which rules version. */
export class TraceStore {
  constructor(private readonly db: Db) {}

  /** Idempotent: the first snapshot of a campaign is the one it ran on. */
  save(t: Omit<StoredTrace, "createdAt"> & { now: Date }): void {
    this.db.prepare(`INSERT OR IGNORE INTO decision_traces (campaign_id, sandbox_id, rules_version, facts, trace, ranking, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(t.campaignId, t.sandboxId, t.rulesVersion, JSON.stringify(t.facts), JSON.stringify(t.trace),
      JSON.stringify(t.ranking), t.now.toISOString());
  }

  get(campaignId: string): StoredTrace | null {
    const r = this.db.prepare("SELECT * FROM decision_traces WHERE campaign_id = ?").get(campaignId) as Row | undefined;
    return r ? toStored(r) : null;
  }

  since(sandboxId: string, from: Date): StoredTrace[] {
    const rows = this.db.prepare("SELECT * FROM decision_traces WHERE sandbox_id = ? AND created_at >= ? ORDER BY created_at, campaign_id")
      .all(sandboxId, from.toISOString()) as Row[];
    return rows.map(toStored);
  }
}

/** "Replay last night under these rules" (spec §3.3): each past campaign re-decided under another rules version, no calls. */
export function replaySince(i: { traces: TraceStore; rules: RulesRepo; sandboxId: string; since: Date; withVersion: number; tz: string }): {
  outcomes: ReplayOutcome[];
  summary: string;
} {
  const after = i.rules.ruleSet(i.sandboxId, i.withVersion);
  const outcomes = i.traces.since(i.sandboxId, i.since).map((t) =>
    replayCampaign(
      { campaignId: t.campaignId, rulesVersion: t.rulesVersion, evaluatedAt: t.trace.evaluatedAt, facts: t.facts },
      i.rules.ruleSet(i.sandboxId, t.rulesVersion), after, i.tz, rank,
    ));
  return { outcomes, summary: replaySummary(outcomes) };
}
