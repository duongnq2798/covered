import { parseRule, type Rule, type RuleSet } from "../rules/catalog.js";
import { applyChange, diffRules, type RuleDiff } from "../rules/versions.js";
import { inTransaction, type Db } from "./db.js";

export interface RuleHistoryEntry {
  version: number;
  createdAt: string;
  author: string;
  note: string;
  diff: RuleDiff;
}

type Row = Record<string, unknown>;

/** Rule versions per sandbox. Each version is a full snapshot (ruling R3); old versions never change. */
export class RulesRepo {
  constructor(private readonly db: Db) {}

  currentVersion(sandboxId: string): number {
    const r = this.db.prepare("SELECT MAX(version) v FROM rule_versions WHERE sandbox_id = ?").get(sandboxId) as { v: number | null };
    return r.v ?? 0;
  }

  ruleSet(sandboxId: string, version?: number): RuleSet {
    const v = version ?? this.currentVersion(sandboxId);
    if (v === 0) return { version: 0, rules: [] };
    const exists = this.db.prepare("SELECT 1 FROM rule_versions WHERE sandbox_id = ? AND version = ?").get(sandboxId, v);
    if (!exists) throw new Error(`unknown rules version ${v}`);
    const rows = this.db.prepare("SELECT * FROM rules WHERE sandbox_id = ? AND version = ? ORDER BY rowid").all(sandboxId, v) as Row[];
    return {
      version: v,
      rules: rows.map((r) => parseRule({
        id: r.id, scope: r.scope, subjectId: r.subject_id ?? null, type: r.type, params: JSON.parse(String(r.params)),
      })),
    };
  }

  commit(i: { sandboxId: string; rules: Rule[]; author: string; note: string; now: Date }): number {
    const parsed = i.rules.map((r) => parseRule(r));
    const seen = new Set<string>();
    for (const r of parsed) {
      if (seen.has(r.id)) throw new Error(`duplicate rule id ${r.id}`);
      seen.add(r.id);
    }
    return inTransaction(this.db, () => {
      const version = this.currentVersion(i.sandboxId) + 1;
      const at = i.now.toISOString();
      this.db.prepare("INSERT INTO rule_versions (sandbox_id, version, created_at, author, note) VALUES (?, ?, ?, ?, ?)")
        .run(i.sandboxId, version, at, i.author, i.note);
      const insert = this.db.prepare(`INSERT INTO rules (id, sandbox_id, version, scope, subject_id, type, params, created_by, created_at, reason)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const r of parsed) {
        insert.run(r.id, i.sandboxId, version, r.scope, r.subjectId, r.type, JSON.stringify(r.params), i.author, at, i.note);
      }
      return version;
    });
  }

  change(i: { sandboxId: string; upsert?: Rule[]; remove?: string[]; author: string; note: string; now: Date }): number {
    return inTransaction(this.db, () => {
      const current = this.ruleSet(i.sandboxId).rules;
      return this.commit({ sandboxId: i.sandboxId, rules: applyChange(current, i), author: i.author, note: i.note, now: i.now });
    });
  }

  revert(i: { sandboxId: string; toVersion: number; author: string; now: Date }): number {
    return inTransaction(this.db, () => {
      const old = this.ruleSet(i.sandboxId, i.toVersion).rules;
      return this.commit({ sandboxId: i.sandboxId, rules: old, author: i.author, note: `revert to version ${i.toVersion}`, now: i.now });
    });
  }

  /** Newest first, each with its diff against the previous version. */
  history(sandboxId: string): RuleHistoryEntry[] {
    const rows = this.db.prepare("SELECT * FROM rule_versions WHERE sandbox_id = ? ORDER BY version DESC").all(sandboxId) as Row[];
    return rows.map((r) => {
      const version = Number(r.version);
      return {
        version, createdAt: String(r.created_at), author: String(r.author), note: String(r.note),
        diff: diffRules(this.ruleSet(sandboxId, version - 1).rules, this.ruleSet(sandboxId, version).rules),
      };
    });
  }
}
