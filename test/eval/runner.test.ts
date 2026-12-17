import { describe, expect, it, vi } from "vitest";
import { openDb } from "../../src/domain/db.js";
import { runCampaignSim } from "../../src/sim/campaign-sim.js";
import { formatSuite, invariantFailures, runSuite } from "../../src/eval/runner.js";
import { defineScenario } from "../../src/eval/scenario.js";
import { CAMPAIGN_SCENARIOS } from "../../src/eval/scenarios/campaign.js";
import { ALL_SCENARIOS, selectScenarios } from "../../src/eval/scenarios/index.js";
import { RELAY_SCENARIOS } from "../../src/eval/scenarios/relay.js";
import { NEEDS_MODEL_SCENARIOS } from "../../src/eval/scenarios/needs-model.js";

describe("eval runner (spec §9.2)", () => {
  it("runs every deterministic scenario green in SIM and stores the run in test_runs", async () => {
    const db = openDb(":memory:");
    const s = await runSuite(ALL_SCENARIOS, { db, now: new Date("2026-12-10T10:00:00Z") });
    const failing = s.results.filter((r) => r.status === "fail").map((r) => `${r.id}: ${r.failures.join("; ")}`);
    expect(failing).toEqual([]);
    expect(s.total).toBe(CAMPAIGN_SCENARIOS.length + RELAY_SCENARIOS.length);
    expect(s.total).toBeGreaterThanOrEqual(20);
    expect(s.pass).toBe(s.total);
    expect(s.fail).toBe(0);
    expect(s.notRun).toBe(NEEDS_MODEL_SCENARIOS.length);
    expect(s.uncheckedCommitments).toEqual([7, 8]);
    const row = db.prepare("SELECT model, mode, pass, total, results FROM test_runs WHERE id = ?").get(s.runId) as { model: string; mode: string; pass: number; total: number; results: string };
    expect(row).toMatchObject({ model: "sim-scripted", mode: "sim", pass: s.pass, total: s.total });
    const stored = JSON.parse(row.results);
    expect(stored.results).toHaveLength(ALL_SCENARIOS.length);
    expect(stored).toMatchObject({ pass: s.pass, fail: 0, notRun: NEEDS_MODEL_SCENARIOS.length, uncheckedCommitments: [7, 8] });
  }, 120_000);

  it("has 27 deterministic scenarios, including the deadline escalation, the needs-approval hold and the late call-out", () => {
    expect(CAMPAIGN_SCENARIOS).toHaveLength(27);
    const ids = CAMPAIGN_SCENARIOS.map((s) => s.id);
    expect(ids).toContain("late-callout");
    expect(ids).toContain("escalation-deadline");
    expect(ids).toContain("needs-approval-hold");
    expect(ids).toContain("near-simultaneous-yes");
    expect(ids).not.toContain("simultaneous-yes");
  });

  it("scenario ids are unique", () => {
    expect(new Set(ALL_SCENARIOS.map((s) => s.id)).size).toBe(ALL_SCENARIOS.length);
  });

  it("reports a wrong expectation as a failure with the reason", async () => {
    const wrong = defineScenario({ id: "wrong", title: "expects the wrong caregiver", tags: [], kind: "sim", setup: { goals: { cg_minh: { kind: "accept" } } }, expect: { status: "FILLED", filledBy: "Rosa" } });
    const s = await runSuite([wrong], { db: openDb(":memory:") });
    expect(s.results[0]).toMatchObject({ status: "fail", failures: ["filled by Minh, expected Rosa"] });
    expect(s.pass).toBe(0);
  });

  it("counts passed, failed and not-run separately; a throwing scenario is a failure with its message", async () => {
    const ok = defineScenario({ id: "ok", title: "first yes", tags: [], kind: "sim", setup: { goals: { cg_minh: { kind: "accept" } } }, expect: { status: "FILLED", filledBy: "Minh" } });
    const wrong = defineScenario({ id: "wrong", title: "wrong", tags: [], kind: "sim", setup: { goals: { cg_minh: { kind: "accept" } } }, expect: { status: "ESCALATED" } });
    const boom = defineScenario({ id: "boom", title: "no such shift", tags: [], kind: "sim", setup: { shiftId: "sh_missing", goals: {} }, expect: { status: "ESCALATED" } });
    const model = defineScenario({ id: "needs", title: "needs a model", tags: [], kind: "needs_model", needs: "a real model" });
    const db = openDb(":memory:");
    const s = await runSuite([ok, wrong, boom, model], { db });
    expect(s.results.map((r) => [r.id, r.status])).toEqual([["ok", "pass"], ["wrong", "fail"], ["boom", "fail"], ["needs", "not_run"]]);
    expect(s.results[2]!.failures[0]).toMatch(/^crashed: call-out failed/);
    expect([s.pass, s.fail, s.notRun, s.total]).toEqual([1, 2, 0 + 1, 3]);
    const row = db.prepare("SELECT pass, total, results FROM test_runs WHERE id = ?").get(s.runId) as { pass: number; total: number; results: string };
    expect(row.pass).toBe(1);
    expect(row.total).toBe(3);
    expect(JSON.parse(row.results)).toMatchObject({ pass: 1, fail: 2, notRun: 1 });
    const text = formatSuite(s);
    expect(text).toContain("1 passed, 2 failed, 1 not run");
    expect(text).toContain("needs a real model / relay (Plan 2b)");
    expect(text).toContain("commitment 7 not checked");
    expect(text).not.toMatch(/not run.*passed/);
  });

  it("a lane that throws inside the SIM fails the scenario with the error message", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const throwing = { async *streamTurn(): AsyncIterable<never> { throw new Error("persona boom"); } };
    const s = defineScenario({ id: "lane-boom", title: "a persona model throws", tags: [], kind: "sim", setup: { goals: { cg_minh: { kind: "accept" } }, personaLlm: throwing }, expect: { status: "ESCALATED" } });
    const out = await runSuite([s], { db: openDb(":memory:") });
    quiet.mockRestore();
    expect(out.results[0]!.status).toBe("fail");
    expect(out.results[0]!.failures.join("; ")).toMatch(/lane error: .*persona boom/);
    expect(out.exitCode).toBe(1);
  }, 60_000);

  it("states are asserted on the database, not only on events", async () => {
    const wrong = defineScenario({ id: "optout-db", title: "expects Minh still opted in", tags: [], kind: "sim", setup: { goals: { cg_minh: { kind: "opt_out" } } }, expect: { status: "ESCALATED", callsOptIn: { cg_minh: true }, rules: ["r_cg_minh_no_calls_missing"] } });
    const out = await runSuite([wrong], { db: openDb(":memory:") });
    const f = out.results[0]!.failures;
    expect(f).toContain("caregiver cg_minh has calls_opt_in false, expected true");
    expect(f).toContain("rule r_cg_minh_no_calls_missing does not exist");
  });

  it("booking invariants compare the database with the receipt", async () => {
    const sim = await runCampaignSim({ now: new Date("2026-12-10T10:02:00Z"), goals: { cg_minh: { kind: "accept" } } });
    expect(invariantFailures(sim)).toEqual([]);
    sim.db.prepare("UPDATE campaigns SET filled_by = 'cg_rosa' WHERE id = ?").run(sim.campaignId);
    expect(invariantFailures(sim).join("; ")).toMatch(/campaigns.filled_by is cg_rosa, receipt says cg_minh/);
    sim.db.prepare("UPDATE shifts SET assignee_id = 'cg_rosa' WHERE id = 'sh_lan_1'").run();
    expect(invariantFailures(sim).join("; ")).toMatch(/shifts.assignee_id is cg_rosa, receipt says cg_minh/);
    sim.db.close();
  });

  it("stored status == folded status is an always-on invariant: every commit of a SIM run is checked", async () => {
    const sim = await runCampaignSim({ now: new Date("2026-12-10T10:02:00Z"), goals: { cg_minh: { kind: "accept" } } });
    expect(sim.statusChecks).toBeGreaterThan(5);
    expect(sim.statusMismatches).toEqual([]);
    expect(invariantFailures({ ...sim, statusMismatches: ["campaign c: stored FILLED, folded DIALING after []"] }))
      .toContain("stored status differs from the Board: campaign c: stored FILLED, folded DIALING after []");
    sim.db.close();
  });

  it("a run in which no SIM scenario ran fails and stores nothing", async () => {
    const db = openDb(":memory:");
    const sel = selectScenarios("rulez");
    expect(sel.filter((s) => s.kind === "sim")).toEqual([]);
    expect(sel.filter((s) => s.kind === "needs_model")).toHaveLength(NEEDS_MODEL_SCENARIOS.length); // still listed as NOT RUN
    const out = await runSuite(sel, { db });
    expect([out.total, out.pass, out.fail, out.exitCode]).toEqual([0, 0, 0, 1]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM test_runs").get()).toEqual({ n: 0 });
    expect(formatSuite(out, "rulez")).toContain('no scenarios matched tag "rulez"');
  });

  it("the summary says what was not checked and what the checks run against", async () => {
    const out = await runSuite([], { db: openDb(":memory:") });
    const text = formatSuite(out);
    expect(text).toContain("commitment 7 not checked (needs a real model)");
    expect(text).toContain("commitment 8 not checked (not measurable in SIM");
    expect(text).toMatch(/commitments 1, 2, 3, 4, 5, 6 .*stand-in agent lines, not a model/);
  });
});
