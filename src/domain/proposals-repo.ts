import { randomUUID } from "node:crypto";
import { parseRule, type Rule } from "../rules/catalog.js";
import { inTransaction, type Db } from "./db.js";
import { RulesRepo } from "./rules-repo.js";

export type ProposalSource = "decline" | "opt_out" | "intake";
export type ProposalStatus = "proposed" | "confirmed" | "dismissed" | "applied";

export interface Proposal {
  id: string;
  sandboxId: string;
  source: ProposalSource;
  caregiverId: string | null;
  campaignId: string | null;
  rule: Rule;
  sentence: string;
  status: ProposalStatus;
  createdAt: string;
  appliedVersion: number | null;
}

type Row = Record<string, unknown>;
const toProposal = (r: Row): Proposal => ({
  id: String(r.id), sandboxId: String(r.sandbox_id), source: r.source as ProposalSource,
  caregiverId: (r.caregiver_id as string | null) ?? null, campaignId: (r.campaign_id as string | null) ?? null,
  rule: parseRule(JSON.parse(String(r.payload))), sentence: String(r.sentence), status: r.status as ProposalStatus,
  createdAt: String(r.created_at), appliedVersion: r.applied_version === null ? null : Number(r.applied_version),
});

/** Proposed rules (spec §5.6). Only `confirm` (the scheduler) turns a proposal into a new rules version. */
export class ProposalsRepo {
  constructor(private readonly db: Db) {}

  create(i: { sandboxId: string; source: ProposalSource; rule: Rule; sentence: string; caregiverId: string | null; campaignId: string | null; now: Date }): string {
    const id = `pr_${randomUUID()}`;
    this.db.prepare(`INSERT INTO proposed_rules (id, sandbox_id, source, caregiver_id, campaign_id, payload, sentence, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'proposed', ?)`).run(id, i.sandboxId, i.source, i.caregiverId, i.campaignId, JSON.stringify(parseRule(i.rule)), i.sentence, i.now.toISOString());
    return id;
  }

  /** Records a rule that already took effect (opt-out), so the report can show it. */
  recordApplied(i: { sandboxId: string; source: ProposalSource; rule: Rule; sentence: string; caregiverId: string | null; campaignId: string | null; version: number; now: Date }): string {
    const id = this.create(i);
    this.db.prepare("UPDATE proposed_rules SET status = 'applied', decided_at = ?, decided_by = 'caregiver', applied_version = ? WHERE id = ?")
      .run(i.now.toISOString(), i.version, id);
    return id;
  }

  get(id: string): Proposal | null {
    const r = this.db.prepare("SELECT * FROM proposed_rules WHERE id = ?").get(id) as Row | undefined;
    return r ? toProposal(r) : null;
  }

  list(sandboxId: string, status?: ProposalStatus): Proposal[] {
    const rows = (status
      ? this.db.prepare("SELECT * FROM proposed_rules WHERE sandbox_id = ? AND status = ? ORDER BY created_at, rowid").all(sandboxId, status)
      : this.db.prepare("SELECT * FROM proposed_rules WHERE sandbox_id = ? ORDER BY created_at, rowid").all(sandboxId)) as Row[];
    return rows.map(toProposal);
  }

  /** The scheduler confirms: a new rules version with this rule. Returns the version. */
  confirm(i: { id: string; author: string; now: Date }): number {
    return inTransaction(this.db, () => {
      const p = this.get(i.id);
      if (!p || p.status !== "proposed") throw new Error(`proposal ${i.id} is not open`);
      const version = new RulesRepo(this.db).change({ sandboxId: p.sandboxId, upsert: [p.rule], author: i.author, note: p.sentence, now: i.now });
      this.db.prepare("UPDATE proposed_rules SET status = 'confirmed', decided_at = ?, decided_by = ?, applied_version = ? WHERE id = ?")
        .run(i.now.toISOString(), i.author, version, i.id);
      return version;
    });
  }

  dismiss(i: { id: string; author: string; now: Date }): void {
    this.db.prepare("UPDATE proposed_rules SET status = 'dismissed', decided_at = ?, decided_by = ? WHERE id = ? AND status = 'proposed'")
      .run(i.now.toISOString(), i.author, i.id);
  }
}
