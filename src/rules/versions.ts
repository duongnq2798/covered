import type { Rule } from "./catalog.js";

export interface RuleDiff {
  added: Rule[];
  removed: Rule[];
  changed: { before: Rule; after: Rule }[];
}

export function applyChange(rules: Rule[], change: { upsert?: Rule[]; remove?: string[] }): Rule[] {
  const remove = new Set(change.remove ?? []);
  const next = rules.filter((r) => !remove.has(r.id)).map((r) => structuredClone(r));
  for (const u of change.upsert ?? []) {
    const i = next.findIndex((r) => r.id === u.id);
    if (i >= 0) next[i] = structuredClone(u);
    else next.push(structuredClone(u));
  }
  return next;
}

export function diffRules(before: Rule[], after: Rule[]): RuleDiff {
  const old = new Map(before.map((r) => [r.id, r]));
  const now = new Map(after.map((r) => [r.id, r]));
  return {
    added: after.filter((r) => !old.has(r.id)),
    removed: before.filter((r) => !now.has(r.id)),
    changed: after
      .filter((r) => old.has(r.id) && JSON.stringify(old.get(r.id)) !== JSON.stringify(r))
      .map((r) => ({ before: old.get(r.id)!, after: r })),
  };
}
