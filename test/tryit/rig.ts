import { vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { makeEngineFactory } from "../../src/app/callout-engine.js";
import { candidateKit } from "../../src/app/kits/candidate-kit.js";
import { LaneHub } from "../../src/app/lane-hub.js";
import type { Config } from "../../src/config.js";
import { CampaignCoordinator } from "../../src/coordination/campaign.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { ScriptLlm, type ScriptStep } from "../../src/llm/script.js";
import { pricesFrom, SpendGovernor } from "../../src/ops/spend.js";
import { voiceFor } from "../../src/relay/voices.js";
import { ScriptedPersona, personaScript, type PersonaGoal } from "../../src/sim/persona.js";
import { leaveVoicemail, SimLane } from "../../src/sim/sim-lane.js";
import { FakeDialer, type FakeScript } from "../../src/telephony/fake-dialer.js";
import { RoutingDialer } from "../../src/telephony/routing-dialer.js";
import { candidateTools } from "../../src/tools/candidate.js";
import { ToolRegistry } from "../../src/tools/registry.js";
import { JudgeLanes } from "../../src/tryit/judge-lanes.js";
import { RunService } from "../../src/tryit/runs.js";
import { RunsRepo, type RunRow } from "../../src/tryit/runs-repo.js";
import { liveTestConfig } from "../support/twilio-driver.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

/** The judge's caregivers, matched by id suffix (a base64url run id can itself contain "_"). Minh is answered by hand. */
const PLAYED: [suffix: string, goal: PersonaGoal][] = [
  ["cg_rosa", { kind: "decline", reason: "I have another shift" }],
  ["cg_grace", { kind: "voicemail" }],
];
const judgeScript = (caregiverId: string): FakeScript => {
  const played = PLAYED.find(([suffix]) => caregiverId.endsWith(suffix));
  return played ? personaScript(played[1]) : { kind: "no_answer" }; // Minh (by hand) and everyone else
};

/**
 * The shared rig for the Try it tests: a clock, a demo-seeded db, the coordinator with judge legs routed to a FakeDialer,
 * the judge's candidate session over a text socket, a spend governor and the run service, wired as production wires them.
 */
export function tryRig(env: Partial<Record<keyof Config, string | number>> = {}, o: { steps?: ScriptStep[]; judgeSteps?: "accept" | "chat" } = {}) {
  const config = liveTestConfig(Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])));
  const clock = new ManualClock(NOW);
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  const repo = new Repo(db);
  const runsRepo = new RunsRepo(db);
  const events = new EventStore(db);
  const spend = new SpendGovernor({ repo, clock, prices: pricesFrom(config), dailyCeilingUsd: config.DAILY_SPEND_CEILING_USD, campaignCapUsd: config.CAMPAIGN_SPEND_CAP_USD });

  const judgeDialer = new FakeDialer({ clock, script: (r) => judgeScript(r.caregiverId) });
  const otherDialer = new FakeDialer({ clock });
  const dialer = new RoutingDialer({ judge: judgeDialer, other: otherDialer, isJudge: (id) => repo.sandboxKind(id) === "judge" });

  const hub = new LaneHub({ dialer: { leaveMessage: async () => {}, hangup: async () => {} }, agency: config.AGENCY_NAME, voice: voiceFor("candidate", config), log });
  const lanesRef: { current: JudgeLanes | null } = { current: null };
  // eslint-disable-next-line prefer-const
  let coord: CampaignCoordinator;
  const registry = new ToolRegistry(candidateTools({ actions: { accept: (i) => coord.accept(i), decline: (i) => coord.decline(i), partial: (i) => coord.partial(i), optOut: (i) => coord.optOut(i) } }));
  const onError = vi.fn();
  coord = new CampaignCoordinator({
    db, events, dialer, clock, tz: config.AGENCY_TZ, sourceFor: () => "sim",
    playedByAi: () => true, onError, startWaitMs: 50,
    onAnswered: (lane) => {
      if (lane.caregiverId.endsWith("cg_minh")) return hub.onAnswered(lane); // the judge, by hand
      if (lane.by === "machine") return leaveVoicemail({ lane, coordinator: coord, agencyName: config.AGENCY_NAME });
      const goal = PLAYED.find(([s]) => lane.caregiverId.endsWith(s))?.[1] ?? { kind: "accept" as const };
      const sim = new SimLane({ lane, persona: new ScriptedPersona(lane.firstName, goal), coordinator: coord, registry, repo, clock, agencyName: config.AGENCY_NAME, tz: config.AGENCY_TZ });
      coord.attachLane(lane.attemptId, sim);
      void sim.run().catch(() => coord.hangUpLane(lane.attemptId));
    },
    onLaneEnded: (attemptId) => { lanesRef.current?.legEnded(attemptId); dialer.forget(attemptId); },
  });
  hub.bindCoordinator(coord);

  const chat = (): ScriptStep[] => Array.from({ length: 60 }, () => ({ text: ["Okay."] }));
  // "accept": the judge's first line makes Covered call accept_shift, then it confirms.
  const steps: ScriptStep[] = o.steps ?? (o.judgeSteps === "accept" ? [{ toolCalls: [{ id: "t1", name: "accept_shift", input: {} }] }, { text: ["You're booked."] }, ...chat()] : chat());
  const createEngine = makeEngineFactory({
    repo, config, llm: new ScriptLlm([]), log, llmFor: () => new ScriptLlm(steps),
    kits: { candidate: candidateKit({ repo, config, coordinator: coord, hub, now: () => clock.now() }) },
    onUsage: (s, u) => { spend.recordLlm({ sandboxId: s.sandboxId, campaignId: s.campaignId, inputTokens: u.inputTokens, outputTokens: u.outputTokens }); },
    onTurnError: (i) => { if (i.attemptId) lanesRef.current?.turnFailed(i.attemptId); },
  });
  const judgeLanes = new JudgeLanes({ repo, dialer: judgeDialer, createEngine, log, now: () => clock.now() });
  lanesRef.current = judgeLanes;

  const runs = new RunService({ db, repo, runs: runsRepo, coordinator: coord, events, clock, spend, lanes: judgeLanes, config, onError });

  /** The judge picks up Minh's ringing call, as the Answer button will. */
  async function answerMinh(run: RunRow): Promise<void> {
    const attemptId = runs.minhAttempt(run);
    if (!attemptId) throw new Error("Minh has no attempt in this run");
    await judgeLanes.answer({ sandboxId: run.sandboxId, attemptId });
    await coord.idle();
  }

  const TERMINAL = ["FILLED", "ESCALATED", "UNFILLED", "CANCELLED", "HANDED_OFF"];
  /** Advances the clock 1 s at a time (awaiting every effect) until every judge campaign is terminal, then hangs up what is still open. */
  async function settle(): Promise<void> {
    const campaigns = () => (db.prepare("SELECT k.id FROM campaigns k JOIN runs r ON r.campaign_id = k.id").all() as { id: string }[]).map((c) => c.id);
    for (let i = 0; i < 100; i++) {
      await clock.advance(1000);
      await coord.idle();
      await new Promise((resolve) => setTimeout(resolve, 5)); // the engine's turns run on real microtasks and timers
      if (campaigns().every((id) => TERMINAL.includes(coord.board(id).status))) break;
    }
    for (const id of campaigns()) {
      for (const l of coord.board(id).lanes) if (!l.endedAt) await judgeLanes.hangUp(l.attemptId);
      await coord.idle(id);
    }
    await clock.advance(1000);
    await coord.idle();
  }

  /** The `calls.id` of Minh's call in this run. */
  function minhCallId(run: RunRow): string {
    const attemptId = runs.minhAttempt(run);
    const row = db.prepare("SELECT id FROM calls WHERE attempt_id = ?").get(attemptId) as { id: string } | undefined;
    if (!row) throw new Error("Minh has no call in this run");
    return row.id;
  }

  return { settle, minhCallId, runs, runsRepo, repo, coord, clock, spend, db, events, config, judgeLanes, judgeDialer, hub, onError, answerMinh };
}
