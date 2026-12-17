import { seedSandbox } from "../../db/seed.js";
import { CampaignCoordinator, type CoordinatorDeps } from "../coordination/campaign.js";
import { ManualClock } from "../coordination/clock.js";
import { EventStore } from "../coordination/events.js";
import { watchStoredStatus } from "../coordination/status-invariant.js";
import { openDb, type Db } from "../domain/db.js";
import { Repo } from "../domain/repo.js";
import { RulesRepo } from "../domain/rules-repo.js";
import type { ReasonCategory } from "../domain/types.js";
import type { LlmAdapter } from "../llm/types.js";
import type { Rule } from "../rules/catalog.js";
import { foldEvents, LIVE_LANE_STATES, type BoardState } from "../shared/board-reducer.js";
import type { CampaignEvent } from "../shared/events.js";
import { FakeDialer } from "../telephony/fake-dialer.js";
import { candidateTools } from "../tools/candidate.js";
import { ToolRegistry } from "../tools/registry.js";
import { LlmPersona, personaScript, ScriptedPersona, type Persona, type PersonaGoal } from "./persona.js";
import { leaveVoicemail, SimLane } from "./sim-lane.js";

export interface SimOptions {
  now: Date;
  /** When the seeded agency's roster was generated (shift times are relative to it). Default: `now`. */
  seededAt?: Date;
  tz?: string;
  agencyName?: string;
  sandboxId?: string;
  shiftId?: string;
  calloutCaregiverId?: string;
  reason?: ReasonCategory;
  followupPreference?: "stay" | "callback";
  /** Rules to add on top of the seed (a new version) before the call-out. */
  rules?: Rule[];
  /** Persona goal per caregiver id; anyone not listed does not answer. */
  goals: Record<string, PersonaGoal>;
  /** How long each caregiver's phone rings before they pick up (ms). Default 4 s. */
  ringMs?: Record<string, number>;
  /** When set, personas speak through this model (words only; goals stay scripted). */
  personaLlm?: LlmAdapter;
  /** Stop after this much simulated time. Default: until the campaign ends and every call has hung up, or shift start + 1 min. */
  maxMinutes?: number;
  turnMs?: number;
  /** The caller takes the shift back this long after the call-out ("I feel better"). */
  cancelAtMs?: number;
  /** Changes to the database at a simulated time after the call-out (e.g. a caregiver's hours move while a call is ringing). */
  dbChangesAt?: { afterMs: number; run: (db: Db) => void }[];
  /** Passed to the coordinator: a refusal escalates instead of dialing (spec §2.7). */
  spendGate?: CoordinatorDeps["spendGate"];
  db?: Db;
}

export interface SimTranscriptLine { attemptId: string; firstName: string; speaker: "agent" | "person"; text: string; at: string }

export interface SimResult {
  db: Db;
  campaignId: string;
  board: BoardState;
  events: CampaignEvent[];
  /** Every turn of every lane, in order (the Board keeps only the last three per lane). */
  transcript: SimTranscriptLine[];
  /** Board states as a live subscriber built them, one per event: must equal folding the stored events (live = replay). */
  liveBoard: BoardState;
  /** Errors thrown inside a SIM conversation. The run still settles, but an eval counts any of these as a failure. */
  laneErrors: string[];
  /** Commits after which the stored campaign status differed from the folded Board status (spec §6.2); must be empty. */
  statusMismatches: string[];
  /** How many commits the status invariant checked. */
  statusChecks: number;
}

/** Adds rules on top of the seed as a new rule-set version (the eval relay rig uses it too). */
export function addRules(db: Db, sandboxId: string, rules: Rule[], now: Date): void {
  new RulesRepo(db).change({ sandboxId, upsert: rules, author: "sim", note: "scenario rules", now });
}

/** Runs one whole call-out campaign in SIM: seeded agency, manual clock, fake dialer, AI-played caregivers. No network. */
export async function runCampaignSim(o: SimOptions): Promise<SimResult> {
  const tz = o.tz ?? "America/New_York";
  const agencyName = o.agencyName ?? "Northfield Home Care";
  const sandboxId = o.sandboxId ?? "demo";
  const db = o.db ?? openDb(":memory:");
  if (!o.db) seedSandbox(db, { sandboxId, now: o.seededAt ?? o.now });
  if (o.rules?.length) addRules(db, sandboxId, o.rules, o.now);
  const repo = new Repo(db);
  const clock = new ManualClock(o.now);
  const events = new EventStore(db);
  // Always on: after every commit of the run, stored status must equal the fold (spec §6.2).
  const statusWatch = watchStoredStatus(events, db);
  const goalOf = (caregiverId: string): PersonaGoal => o.goals[caregiverId] ?? { kind: "no_answer" };
  const dialer = new FakeDialer({ clock, script: (r) => personaScript(goalOf(r.caregiverId), o.ringMs?.[r.caregiverId]) });
  // Real-time work in flight (persona model calls). The simulated clock must not advance while any is pending,
  // or a slow model would let ring timeouts expire before anyone speaks.
  const pending = new Set<Promise<unknown>>();
  const track = <T,>(work: Promise<T>): Promise<T> => {
    const p = work.finally(() => pending.delete(p));
    pending.add(p);
    return p;
  };
  const transcript: SimTranscriptLine[] = [];
  let live = foldEvents([]);
  events.subscribe((e) => {
    live = foldEvents([e], live);
    if (e.type === "attempt.turn") {
      const lane = live.lanes.find((l) => l.attemptId === e.attemptId);
      transcript.push({ attemptId: e.attemptId, firstName: lane?.firstName ?? "?", speaker: e.speaker, text: e.text, at: e.at });
    }
  });

  // eslint-disable-next-line prefer-const
  let coordinator: CampaignCoordinator;
  const registry = new ToolRegistry(candidateTools({ actions: { accept: (i) => coordinator.accept(i), decline: (i) => coordinator.decline(i), partial: (i) => coordinator.partial(i), optOut: (i) => coordinator.optOut(i) } }));
  /** A SIM conversation that fails is reported, and its call is ended so the run still settles. */
  const laneErrors: string[] = [];
  const failLane = (attemptId: string, err: unknown) => {
    console.error(`sim lane ${attemptId} failed`, err);
    laneErrors.push(`${attemptId}: ${err instanceof Error ? err.message : String(err)}`);
    return coordinator.hangUpLane(attemptId).catch((e: unknown) => {
      console.error(`sim lane ${attemptId} hang-up failed`, e);
      laneErrors.push(`${attemptId} hang-up: ${e instanceof Error ? e.message : String(e)}`);
    });
  };
  coordinator = new CampaignCoordinator({
    db, events, dialer, clock, tz, spendGate: o.spendGate,
    playedByAi: () => true,
    onAnswered: (lane) => {
      if (lane.by === "machine") return leaveVoicemail({ lane, coordinator, agencyName });
      const goal = goalOf(lane.caregiverId);
      const persona: Persona = o.personaLlm ? new LlmPersona(lane.firstName, goal, o.personaLlm) : new ScriptedPersona(lane.firstName, goal);
      const sim = new SimLane({ lane, persona, coordinator, registry, repo, clock, agencyName, tz, turnMs: o.turnMs, track });
      coordinator.attachLane(lane.attemptId, sim);
      // Runs on the simulated clock; never awaited inside a dialer callback.
      void sim.run().catch((err: unknown) => failLane(lane.attemptId, err));
    },
  });

  const r = repo.createCallout({ sandboxId, shiftId: o.shiftId ?? "sh_lan_1", caregiverId: o.calloutCaregiverId ?? "cg_lan", reason: o.reason ?? "sick", note: null, now: o.now });
  if (!r.ok) throw new Error(`call-out failed: ${r.error}`);
  const campaignId = r.campaign.id;
  if (o.followupPreference) repo.setFollowupPreference(campaignId, o.calloutCaregiverId ?? "cg_lan", o.followupPreference);
  await coordinator.start(campaignId);
  if (o.cancelAtMs !== undefined) {
    const caller = o.calloutCaregiverId ?? "cg_lan";
    clock.setTimer(new Date(o.now.getTime() + o.cancelAtMs), () => coordinator.cancel({ campaignId, caregiverId: caller }).then(() => undefined));
  }

  for (const c of o.dbChangesAt ?? []) clock.setTimer(new Date(o.now.getTime() + c.afterMs), () => c.run(db));

  const shiftStart = Date.parse(foldEvents(events.forCampaign(campaignId)).shift!.startAt);
  const limit = o.maxMinutes !== undefined ? o.now.getTime() + o.maxMinutes * 60_000 : shiftStart + 60_000;
  const settled = () => {
    const b = foldEvents(events.forCampaign(campaignId));
    const ended = ["FILLED", "UNFILLED", "CANCELLED", "HANDED_OFF", "ESCALATED", "PARTIAL_PENDING"].includes(b.status);
    return ended && b.lanes.every((l) => l.endedAt || !LIVE_LANE_STATES.includes(l.state)) && dialer.live().length === 0;
  };
  /**
   * Waits for the coordinator's detached effects (dials, hang-ups, wrap-ups) and for in-flight persona calls (and the lane
   * code that resumes after them), so the simulated clock never moves while work of the current instant is still running.
   */
  const quiesce = async () => {
    await coordinator.idle();
    while (pending.size) {
      await Promise.allSettled([...pending]);
      await new Promise<void>((resolve) => setImmediate(resolve));
      await coordinator.idle();
    }
  };
  while (clock.now().getTime() < limit && !settled()) {
    await quiesce();
    await clock.advance(1000);
  }
  await quiesce();
  coordinator.stop();
  statusWatch.stop();

  const stored = events.forCampaign(campaignId);
  return {
    db, campaignId, board: foldEvents(stored), events: stored, transcript, liveBoard: live, laneErrors,
    statusMismatches: statusWatch.mismatches, statusChecks: statusWatch.checks(),
  };
}
