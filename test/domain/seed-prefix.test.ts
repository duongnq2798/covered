import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";
import { loadEvalFacts } from "../../src/domain/facts-loader.js";
import { rank } from "../../src/domain/ranking.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import { evaluate } from "../../src/rules/evaluate.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const ID_TABLES = ["caregivers", "clients", "shifts"] as const;
const ids = (db: ReturnType<typeof openDb>, sb: string) =>
  ID_TABLES.flatMap((t) => (db.prepare(`SELECT id FROM ${t} WHERE sandbox_id = ?`).all(sb) as { id: string }[]).map((r) => r.id));

describe("seedSandbox idPrefix (Try it: one copy of the demo agency per run)", () => {
  it("the empty prefix writes today's ids, kind demo", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    expect(ids(db, "demo")).toContain("cg_minh");
    expect(ids(db, "demo")).toContain("sh_lan_1");
    expect(db.prepare("SELECT kind FROM sandboxes WHERE id = 'demo'").get()).toEqual({ kind: "demo" });
  });

  it("two sandboxes share no row id, and every rule subject and contact points inside its own sandbox", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    seedSandbox(db, { sandboxId: "run_a", now: NOW, idPrefix: "a1_", kind: "judge" });
    const a = ids(db, "demo"), b = ids(db, "run_a");
    expect(b.length).toBe(a.length);
    expect(b.filter((x) => a.includes(x))).toEqual([]);
    expect(b.every((x) => x.startsWith("a1_"))).toBe(true);
    expect(db.prepare("SELECT kind FROM sandboxes WHERE id = 'run_a'").get()).toEqual({ kind: "judge" });
    const rules = db.prepare("SELECT subject_id, params FROM rules WHERE sandbox_id = 'run_a'").all() as { subject_id: string | null; params: string }[];
    for (const r of rules) {
      if (r.subject_id) expect(b).toContain(r.subject_id);
      const contact = (JSON.parse(r.params) as { contactId?: string | null }).contactId;
      if (contact) expect(db.prepare("SELECT 1 FROM client_contacts WHERE id = ?").get(contact)).toBeTruthy();
    }
  });

  it("ranks the same people in the same order, with the same reasons", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    seedSandbox(db, { sandboxId: "run_a", now: NOW, idPrefix: "a1_", kind: "judge" });
    const ranked = (sb: string, shift: string, caller: string) => {
      const tz = "America/New_York";
      const facts = loadEvalFacts(db, { sandboxId: sb, shiftId: shift, calloutCaregiverId: caller, now: NOW, tz });
      const trace = evaluate({ rules: new RulesRepo(db).ruleSet(sb), facts, now: NOW, tz });
      return rank(trace, facts).candidates.map((c) => [c.firstName, c.reasons]);
    };
    expect(ranked("run_a", "a1_sh_lan_1", "a1_cg_lan")).toEqual(ranked("demo", "sh_lan_1", "cg_lan"));
  });
});
