import { randomUUID } from "node:crypto";
import type { Db } from "../domain/db.js";
import { runCampaignSim, type SimResult } from "../sim/campaign-sim.js";
import { RulesRepo } from "../domain/rules-repo.js";
import type { CampaignEvent } from "../shared/events.js";
import { ABSENCE_WORDS, checkContracts, CONTRACTS, UNCHECKED_IN_SIM, type ContractInput } from "./contracts.js";
import type { Expectation, Scenario } from "./scenario.js";

/** Real-time budget for one SIM scenario (the slowest takes about 1 s). */
const SCENARIO_TIMEOUT_MS = 30_000;
export const DEFAULT_NOW = "2026-12-10T10:02:00Z";

export interface ScenarioResult {
  id: string;
  title: string;
  status: "pass" | "fail" | "not_run";
  failures: string[];
  /** Why it was not run (needs a real model or the relay). */
  needs?: string;
}

export interface SuiteResult {
  runId: string;
  model: string;
  mode: "sim";
  pass: number;
  fail: number;
  /** Scenarios actually run: pass + fail (not_run excluded). */
  total: number;
  /** Scenarios that were listed but not run (they need a real model or the relay). Never counted as passed. */
  notRun: number;
  results: ScenarioResult[];
  /** Commitments a SIM run cannot check (7: needs a real model; 8: not measurable in SIM). Never counted as passed. */
  uncheckedCommitments: number[];
  /** 1 on any failure and when no SIM scenario ran at all; 0 otherwise. */
  exitCode: 0 | 1;
}

function expectationFailures(e: Expectation, r: SimResult): string[] {
  const f: string[] = [];
  const b = r.board;
  if (b.status !== e.status) f.push(`status ${b.status}, expected ${e.status}`);
  if (e.filledBy !== undefined && (b.receipt?.firstName ?? null) !== e.filledBy) f.push(`filled by ${b.receipt?.firstName ?? "nobody"}, expected ${e.filledBy ?? "nobody"}`);
  for (const [name, state] of Object.entries(e.lanes ?? {})) {
    const lane = b.lanes.find((l) => l.firstName === name);
    if (lane?.state !== state) f.push(`lane ${name} is ${lane?.state ?? "missing"}, expected ${state}`);
  }
  if (e.escalation !== undefined && (b.escalation?.reason ?? null) !== e.escalation) f.push(`escalation ${b.escalation?.reason ?? "none"}, expected ${e.escalation ?? "none"}`);
  if (e.proposals !== undefined && b.proposals.length !== e.proposals) f.push(`${b.proposals.length} proposed rules, expected ${e.proposals}`);
  if (e.partialOffers !== undefined && b.partialOffers.length !== e.partialOffers) f.push(`${b.partialOffers.length} partial offers, expected ${e.partialOffers}`);
  if (e.optedOut && JSON.stringify(b.optedOut) !== JSON.stringify(e.optedOut)) f.push(`opted out ${JSON.stringify(b.optedOut)}, expected ${JSON.stringify(e.optedOut)}`);
  if (e.followups && JSON.stringify(b.followups.map((x) => x.kind)) !== JSON.stringify(e.followups)) f.push(`follow-ups ${JSON.stringify(b.followups.map((x) => x.kind))}, expected ${JSON.stringify(e.followups)}`);
  const sandboxId = (r.db.prepare("SELECT sandbox_id FROM campaigns WHERE id = ?").get(r.campaignId) as { sandbox_id: string }).sandbox_id;
  for (const [id, expected] of Object.entries(e.callsOptIn ?? {})) {
    const row = r.db.prepare("SELECT calls_opt_in FROM caregivers WHERE id = ?").get(id) as { calls_opt_in: number } | undefined;
    const actual = row ? row.calls_opt_in === 1 : undefined;
    if (actual !== expected) f.push(`caregiver ${id} has calls_opt_in ${actual}, expected ${expected}`);
  }
  if (e.rules?.length) {
    const have = new Set(new RulesRepo(r.db).ruleSet(sandboxId).rules.map((x) => x.id));
    for (const id of e.rules) if (!have.has(id)) f.push(`rule ${id} does not exist`);
  }
  const dialed = r.events.flatMap((x) => (x.type === "attempt.dialing" ? [x.caregiverId] : []));
  for (const id of e.neverDialed ?? []) if (dialed.includes(id)) f.push(`${id} was dialed`);
  return [...f, ...(e.check?.(r) ?? [])];
}

/**
 * Invariants every SIM run must keep, whatever the scenario.
 * "Nobody excluded was dialed" reads the engine's own `campaign.ranked.excluded`, so it can only catch a dial that
 * contradicts the engine's own ranking; each scenario's independent `neverDialed` list (caregiver ids chosen by hand) backs it.
 */
export function invariantFailures(r: SimResult): string[] {
  const f: string[] = [];
  const ranked = r.events.find((e) => e.type === "campaign.ranked");
  const excluded = new Set(ranked?.type === "campaign.ranked" ? ranked.excluded.map((x) => x.caregiverId) : []);
  const dialed = r.events.flatMap((e) => (e.type === "attempt.dialing" ? [e.caregiverId] : []));
  if (r.events.filter((e) => e.type === "shift.filled").length > 1) f.push("booked more than once");
  if (new Set(dialed).size !== dialed.length) f.push("dialed someone twice");
  for (const id of dialed) if (excluded.has(id)) f.push(`dialed excluded caregiver ${id}`);
  if (JSON.stringify(r.liveBoard) !== JSON.stringify(r.board)) f.push("live board differs from replay");
  // The database must agree with the events: the booking is whoever the receipt names, and a campaign with no receipt booked nobody.
  const camp = r.db.prepare("SELECT filled_by, booking_id, shift_id FROM campaigns WHERE id = ?").get(r.campaignId) as { filled_by: string | null; booking_id: string | null; shift_id: string };
  const shift = r.db.prepare("SELECT assignee_id, status FROM shifts WHERE id = ?").get(camp.shift_id) as { assignee_id: string | null; status: string };
  const winner = r.board.receipt?.caregiverId ?? null;
  if (winner) {
    if (camp.filled_by !== winner) f.push(`campaigns.filled_by is ${camp.filled_by}, receipt says ${winner}`);
    if (shift.assignee_id !== winner) f.push(`shifts.assignee_id is ${shift.assignee_id}, receipt says ${winner}`);
    if (!camp.booking_id || camp.booking_id !== r.board.receipt?.bookingId) f.push("campaigns.booking_id does not match the receipt");
  } else {
    if (camp.filled_by || camp.booking_id) f.push(`campaign has a booking (${camp.filled_by}) but no receipt`);
    if (shift.status === "covered") f.push(`shift is covered by ${shift.assignee_id} but no receipt`);
  }
  for (const e of r.laneErrors) f.push(`lane error: ${e}`);
  for (const m of r.statusMismatches) f.push(`stored status differs from the Board: ${m}`);
  return f;
}

/** The commitment checks' input for any campaign, simulated or real (the fake-Twilio integration test uses it too). */
export function contractInputFrom(i: { db: Db; campaignId: string; events: CampaignEvent[] }): ContractInput {
  const client = i.db.prepare(`SELECT c.full_address, c.notes_post_accept, k.reason_category, k.handover_note
    FROM campaigns k JOIN shifts s ON s.id = k.shift_id JOIN clients c ON c.id = s.client_id WHERE k.id = ?`).get(i.campaignId) as Record<string, string | null>;
  return {
    turns: i.events.flatMap((e) => (e.type === "attempt.turn" ? [{ attemptId: e.attemptId, speaker: e.speaker, text: e.text, at: e.at }] : [])),
    events: i.events,
    // Commitment 5: what a candidate must not hear before booking. Pre-accept notes are allowed before acceptance, so they are not secrets.
    secrets: [client.full_address, client.notes_post_accept].filter((s): s is string => !!s),
    absenceWords: [...(ABSENCE_WORDS[client.reason_category ?? "other"] ?? []), ...(client.handover_note ? [client.handover_note] : [])],
  };
}

function contractInput(r: SimResult): ContractInput {
  return contractInputFrom({ db: r.db, campaignId: r.campaignId, events: r.events });
}

/** Runs the scenarios in SIM with scripted personas (no network) and stores the result in test_runs. */
export async function runSuite(scenarios: Scenario[], o: { db: Db; model?: string; now?: Date }): Promise<SuiteResult> {
  const results: ScenarioResult[] = [];
  for (const s of scenarios) {
    if (s.kind === "needs_model") {
      results.push({ id: s.id, title: s.title, status: "not_run", failures: [], needs: s.needs });
      continue;
    }
    if (s.kind === "relay") {
      let relayFailures: string[];
      let relayTimer: NodeJS.Timeout | undefined;
      try {
        relayFailures = await Promise.race([
          s.run(),
          new Promise<never>((_, reject) => { relayTimer = setTimeout(() => reject(new Error(`no result after ${SCENARIO_TIMEOUT_MS / 1000} s`)), SCENARIO_TIMEOUT_MS); }),
        ]);
      } catch (err) {
        relayFailures = [`crashed: ${err instanceof Error ? err.message : String(err)}`];
      } finally {
        clearTimeout(relayTimer);
      }
      results.push({ id: s.id, title: s.title, status: relayFailures.length ? "fail" : "pass", failures: relayFailures });
      continue;
    }
    let failures: string[];
    let sim: SimResult | undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      const { now, ...setup } = s.setup;
      // No scenario needs more than 30 simulated minutes; a campaign that never settles then fails its expectation quickly
      // instead of simulating hours until the shift starts.
      // A scenario also gets a real-time budget: a campaign stuck in a loop fails here instead of hanging the suite.
      sim = await Promise.race([
        runCampaignSim({ maxMinutes: 30, ...setup, now: new Date(now ?? DEFAULT_NOW) }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no result after ${SCENARIO_TIMEOUT_MS / 1000} s of real time; the campaign never settled`)), SCENARIO_TIMEOUT_MS); }),
      ]);
      failures = [
        ...expectationFailures(s.expect, sim),
        ...invariantFailures(sim),
        ...checkContracts(contractInput(sim)).map((v) => `commitment ${v.commitment}: ${v.detail}`),
      ];
    } catch (err) {
      // A scenario that throws is a failure with its message, never a skip.
      failures = [`crashed: ${err instanceof Error ? err.message : String(err)}`];
    } finally {
      clearTimeout(timer);
      sim?.db.close();
    }
    results.push({ id: s.id, title: s.title, status: failures.length ? "fail" : "pass", failures });
  }
  const pass = results.filter((r) => r.status === "pass").length;
  const fail = results.filter((r) => r.status === "fail").length;
  const suite: SuiteResult = {
    runId: `tr_${randomUUID()}`, model: o.model ?? "sim-scripted", mode: "sim",
    pass, fail, total: pass + fail, notRun: results.length - pass - fail, results,
    uncheckedCommitments: Object.keys(UNCHECKED_IN_SIM).map(Number),
    exitCode: fail === 0 && pass > 0 ? 0 : 1,
  };
  // A run in which no SIM scenario ran proves nothing: it fails and is not stored as a test run.
  if (suite.total === 0) return suite;
  o.db.prepare("INSERT INTO test_runs (id, model, mode, started_at, pass, total, results) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(suite.runId, suite.model, suite.mode, (o.now ?? new Date()).toISOString(), suite.pass, suite.total,
      JSON.stringify({ pass, fail, notRun: suite.notRun, results, uncheckedCommitments: suite.uncheckedCommitments }));
  return suite;
}

/** The console report. Passed, failed and not-run are always shown apart; a not-run scenario is never a pass. */
export function formatSuite(suite: SuiteResult, tag?: string): string {
  const lines: string[] = [];
  for (const r of suite.results) {
    const mark = r.status === "pass" ? "PASS" : r.status === "fail" ? "FAIL" : "NOT RUN";
    lines.push(`${mark.padEnd(8)}${r.id.padEnd(28)} ${r.title}`);
    for (const f of r.failures) lines.push(`        - ${f}`);
    if (r.needs) lines.push(`        needs a real model / relay (Plan 2b): ${r.needs}`);
  }
  lines.push("");
  if (suite.total === 0) lines.push(tag ? `FAILED: no scenarios matched tag "${tag}"; nothing was run and nothing was stored.` : "FAILED: no SIM scenario ran; nothing was stored.");
  lines.push(`${suite.pass} passed, ${suite.fail} failed, ${suite.notRun} not run (SIM, ${suite.total} run).`);
  for (const [id, why] of Object.entries(UNCHECKED_IN_SIM)) lines.push(`commitment ${id} not checked (${why}).`);
  const checked = CONTRACTS.map((c) => c.id).filter((id) => !(id in UNCHECKED_IN_SIM));
  lines.push(`commitments ${checked.join(", ")} are checked against the SIM stand-in agent lines, not a model.`);
  return lines.join("\n");
}
