import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { ProposalsRepo } from "../../src/domain/proposals-repo.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import { optOutRule, proposalFromDecline } from "../../src/rules/proposals.js";

const NOW = new Date("2026-12-10T10:02:00Z");
let db: Db;
let repo: ProposalsRepo;
const grace = proposalFromDecline({ id: "r_grace_1", caregiverId: "cg_grace", firstName: "Grace", change: { windows: [{ start: "06:00", end: "12:00" }], until: null } });

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  repo = new ProposalsRepo(db);
});

describe("ProposalsRepo", () => {
  it("only the scheduler's confirmation turns a proposal into a new rules version", () => {
    const id = repo.create({ sandboxId: "demo", source: "decline", rule: grace.rule, sentence: grace.sentence, caregiverId: "cg_grace", campaignId: null, now: NOW });
    expect(repo.get(id)).toMatchObject({ status: "proposed", source: "decline", appliedVersion: null, sentence: grace.sentence });
    expect(new RulesRepo(db).currentVersion("demo")).toBe(1);
    expect(repo.confirm({ id, author: "dana", now: NOW })).toBe(2);
    expect(repo.get(id)).toMatchObject({ status: "confirmed", appliedVersion: 2 });
    expect(new RulesRepo(db).ruleSet("demo").rules.map((r) => r.id)).toContain("r_grace_1");
    expect(() => repo.confirm({ id, author: "dana", now: NOW })).toThrow("is not open");
  });

  it("dismisses, lists by status, and records rules that already took effect", () => {
    const a = repo.create({ sandboxId: "demo", source: "decline", rule: grace.rule, sentence: grace.sentence, caregiverId: "cg_grace", campaignId: null, now: NOW });
    repo.dismiss({ id: a, author: "dana", now: NOW });
    const o = optOutRule({ caregiverId: "cg_rosa", firstName: "Rosa" });
    repo.recordApplied({ sandboxId: "demo", source: "opt_out", rule: o.rule, sentence: o.sentence, caregiverId: "cg_rosa", campaignId: null, version: 2, now: NOW });
    expect(repo.list("demo").map((p) => [p.source, p.status])).toEqual([["decline", "dismissed"], ["opt_out", "applied"]]);
    expect(repo.list("demo", "proposed")).toEqual([]);
  });

  it("rejects an invalid rule payload", () => {
    expect(() => repo.create({ sandboxId: "demo", source: "intake", rule: { ...grace.rule, scope: "agency" } as never, sentence: "x", caregiverId: null, campaignId: null, now: NOW })).toThrow();
  });
});
