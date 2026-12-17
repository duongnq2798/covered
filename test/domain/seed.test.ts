import { describe, expect, it } from "vitest";
import { roundUpToHour, SEED_CAREGIVERS, seedSandbox } from "../../db/seed.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { loadEvalFacts } from "../../src/domain/facts-loader.js";
import { rank } from "../../src/domain/ranking.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import { evaluate } from "../../src/rules/evaluate.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const count = (db: Db, sql: string) => (db.prepare(sql).get() as { n: number }).n;
const seeded = (callerPhone?: string) => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW, callerPhone });
  return db;
};

describe("seedSandbox", () => {
  it("creates a believable agency: 25 caregivers plus Dana, 12 clients, contacts, credentials and 24 shifts", () => {
    const db = seeded();
    expect(count(db, "SELECT COUNT(*) n FROM caregivers WHERE sandbox_id='demo' AND kind='caregiver'")).toBe(25);
    expect(count(db, "SELECT COUNT(*) n FROM caregivers WHERE sandbox_id='demo' AND kind='scheduler'")).toBe(1);
    expect(count(db, "SELECT COUNT(*) n FROM clients WHERE sandbox_id='demo'")).toBe(12);
    expect(count(db, "SELECT COUNT(*) n FROM client_contacts")).toBe(4);
    expect(count(db, "SELECT COUNT(*) n FROM credentials")).toBe(29);
    expect(count(db, "SELECT COUNT(*) n FROM shifts WHERE sandbox_id='demo'")).toBe(24);
    const lan1 = db.prepare("SELECT start_at, end_at, assignee_id, status FROM shifts WHERE id='sh_lan_1'").get() as Record<string, string>;
    expect(lan1).toEqual({ start_at: "2026-12-10T13:00:00.000Z", end_at: "2026-12-10T17:00:00.000Z", assignee_id: "cg_lan", status: "scheduled" });
  });

  it("uses only synthetic phone numbers, unique per sandbox", () => {
    const db = seeded();
    const phones = (db.prepare("SELECT phone FROM caregivers UNION ALL SELECT phone FROM client_contacts").all() as { phone: string }[]).map((r) => r.phone);
    for (const p of phones) expect(p).toMatch(/^\+1555010\d{4}$/);
    expect(new Set(phones).size).toBe(phones.length);
    expect(SEED_CAREGIVERS).toHaveLength(25);
  });

  it("binds the caller phone to Lan when provided", () => {
    const db = seeded("+84900000000");
    expect((db.prepare("SELECT id FROM caregivers WHERE phone='+84900000000'").get() as { id: string }).id).toBe("cg_lan");
  });

  it("writes rules version 1", () => {
    const rules = new RulesRepo(seeded()).ruleSet("demo");
    expect(rules.version).toBe(1);
    expect(rules.rules.map((r) => r.type)).toEqual(expect.arrayContaining(["approval_mode", "wave_policy", "quiet_hours", "overtime_policy", "credential_required", "hazard_exclusion", "family_notification", "language_required", "caregiver_gender"]));
  });

  it("is idempotent, including rules, events and campaign data", () => {
    const db = seeded();
    db.prepare("INSERT INTO events (sandbox_id, campaign_id, type, payload, at) VALUES ('demo', 'c', 'x', '{}', 'now')").run();
    db.prepare("INSERT INTO offers_ledger (caregiver_id, week, count) VALUES ('cg_minh', '2026-W50', 3)").run();
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    expect(count(db, "SELECT COUNT(*) n FROM shifts")).toBe(24);
    expect(count(db, "SELECT COUNT(*) n FROM rule_versions")).toBe(1);
    expect(count(db, "SELECT COUNT(*) n FROM events")).toBe(0);
    expect(count(db, "SELECT COUNT(*) n FROM offers_ledger")).toBe(0);
  });

  it("rounds up to the next whole hour", () => {
    expect(roundUpToHour(new Date("2026-12-10T12:02:00Z")).toISOString()).toBe("2026-12-10T13:00:00.000Z");
    expect(roundUpToHour(new Date("2026-12-10T12:00:00Z")).toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });
});

describe("the demo story (05:02 New York, Lan calls out of Mrs. Alvarez's 08:00 shift)", () => {
  it("ranks Minh, Grace and Rosa first, asks about Tuan, and excludes eight caregivers for eight visible reasons", () => {
    const db = seeded();
    const rules = new RulesRepo(db).ruleSet("demo");
    const facts = loadEvalFacts(db, { sandboxId: "demo", shiftId: "sh_lan_1", calloutCaregiverId: "cg_lan", now: NOW, tz: "America/New_York" });
    const r = rank(evaluate({ rules, facts, now: NOW, tz: "America/New_York" }), facts);
    expect(r.candidates.slice(0, 6).map((c) => c.firstName)).toEqual(["Minh", "Grace", "Rosa", "Fatima", "Nadia", "Ivan"]);
    expect(r.candidates[0]?.reasons).toEqual(["worked with Mrs. Alvarez 6×", "2 min away"]);
    expect(r.needsApproval).toEqual([{ caregiverId: "cg_tuan", firstName: "Tuan", reasons: ["would reach 42 h"] }]);
    expect(r.excluded.map((e) => [e.firstName, e.rule, e.reason])).toEqual([
      ["Amara", "hazard_exclusion", "can't be around dog"],
      ["Beatriz", "credential_required", "CPR expired 2026-11-30"],
      ["Chloe", "overlapping_shift", "already booked 08:00–12:00"],
      ["Daniel", "inactive", "inactive"],
      ["Hana", "no_calls_opt_in", "not opted in to calls"],
      ["Lan", "callout_caregiver", "called out of this shift"],
      ["Linh", "quiet_hours", "quiet hours until 08:00"],
      ["Uma", "hazard_exclusion", "can't be around dog"],
    ]);
  });
});
