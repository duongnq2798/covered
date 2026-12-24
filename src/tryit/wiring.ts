import type { Db } from "../domain/db.js";
import type { Repo } from "../domain/repo.js";
import type { Config } from "../config.js";
import { makeEngineFactory } from "../app/callout-engine.js";
import { candidateKit } from "../app/kits/candidate-kit.js";
import { LaneHub } from "../app/lane-hub.js";
import type { UsageSink } from "../app/role-kits.js";
import type { AnsweredLane, CampaignCoordinator } from "../coordination/campaign.js";
import type { Clock } from "../coordination/clock.js";
import { spokenTime } from "../coordination/lines.js";
import type { LlmAdapter } from "../llm/types.js";
import type { Role } from "../domain/types.js";
import type { Logger } from "../observability/log.js";
import { voiceFor } from "../relay/voices.js";
import { personaScript, ScriptedPersona, type PersonaGoal } from "../sim/persona.js";
import { leaveVoicemail, SimLane } from "../sim/sim-lane.js";
import { FakeDialer, type FakeScript } from "../telephony/fake-dialer.js";
import type { RoutingDialer } from "../telephony/routing-dialer.js";
import { candidateTools } from "../tools/candidate.js";
import { ToolRegistry } from "../tools/registry.js";
import { maskPhonesInText } from "../web/redact.js";
import { RunsRepo } from "./runs-repo.js";
import { JudgeLanes } from "./judge-lanes.js";

/**
 * A judge run's caregivers, matched by id suffix (a base64url run id can itself contain "_"). Minh is the judge, by hand; in a
 * call-in run the judge is Lan, and Minh is played too. Rosa can do the first half of the shift, so whoever plays Minh can take
 * all of it or share it with Rosa; the played Minh can only do the last hour until Covered asks for the hours Rosa leaves open.
 */
const JUDGE_MINH = "cg_minh";
const JUDGE_ROSA = "cg_rosa";
const JUDGE_GRACE = "cg_grace";
const HOUR = 3_600_000;
/** The played Minh picks up after Rosa has said which hours they can do. */
const CALL_IN_MINH_RING_MS = 8000;

export interface TryitWiringDeps {
  db: Db; repo: Repo; config: Config; clock: Clock; log: Logger;
  onError: (err: unknown, where: string) => void;
  /** The process's one coordinator, known once it is built (the wiring is made first: the coordinator's options need it). */
  coordinator: () => CampaignCoordinator;
}

/**
 * The judge side of Try it (spec 2026-12-12 §3.2, §3.4), shared by the server process (live.ts) and the e2e server: which
 * sandbox is a judge's, the judge's own fake phone, who answers there, and the judge's candidate session over a text socket.
 */
export function createTryitWiring(d: TryitWiringDeps) {
  const { db, repo, config, clock, log, onError } = d;
  const now = () => clock.now();
  const runsRepo = new RunsRepo(db);
  /** Minh's attempt of a phone run: the one judge leg on the carrier (spec 2026-12-13 §3.2). */
  const isPhoneLeg = (attemptId: string): boolean => runsRepo.isPhoneLeg(attemptId);
  /**
   * The CallSid of a phone leg: the attempt's own, stored right after Twilio's create returns, so a leg still ringing (no
   * calls row until Twilio fetches the TwiML) is known too; else the calls row's.
   */
  const phoneLegSid = (attemptId: string): string | null =>
    (db.prepare("SELECT call_sid FROM attempts WHERE id = ? AND call_sid IS NOT NULL").get(attemptId) as { call_sid: string } | undefined)?.call_sid
    ?? (db.prepare("SELECT call_sid FROM calls WHERE attempt_id = ? AND call_sid IS NOT NULL ORDER BY started_at LIMIT 1").get(attemptId) as { call_sid: string } | undefined)?.call_sid ?? null;
  /** A judge sandbox whose run is still live: only its legs may be served a call (an ended run's leg is hung up). */
  const judgeRunLive = (sandboxId: string): boolean => {
    const run = runsRepo.findBySandbox(sandboxId);
    return run !== null && run.endedAt === null;
  };
  const isJudge = (sandboxId: string) => repo.sandboxKind(sandboxId) === "judge";
  /** A call-in run's sandbox: the judge called in as Lan (2026-12-18), so every caregiver Covered calls is played by AI. */
  const isCallIn = (sandboxId: string): boolean => runsRepo.findBySandbox(sandboxId)?.mode === "call_in";
  /** A judge sandbox's turn is stored masked (spec 2026-12-13 §1: the number is in no event); every other sandbox's as said. */
  const turnText = (sandboxId: string, text: string): string => (isJudge(sandboxId) ? maskPhonesInText(text) : text);
  const attemptSandbox = (attemptId: string): string | null =>
    (db.prepare("SELECT k.sandbox_id FROM attempts a JOIN campaigns k ON k.id = a.campaign_id WHERE a.id = ?").get(attemptId) as { sandbox_id: string } | undefined)?.sandbox_id ?? null;
  const caregiverSandbox = (caregiverId: string) =>
    (db.prepare("SELECT sandbox_id FROM caregivers WHERE id = ?").get(caregiverId) as { sandbox_id: string } | undefined)?.sandbox_id ?? null;
  /** The shift a judge run is about, for the hours its caregivers offer. */
  const judgeShift = (sandboxId: string): { start: number; end: number } | null => {
    const r = db.prepare("SELECT s.start_at AS startAt, s.end_at AS endAt FROM campaigns k JOIN shifts s ON s.id = k.shift_id WHERE k.sandbox_id = ? ORDER BY k.created_at DESC LIMIT 1")
      .get(sandboxId) as { startAt: string; endAt: string } | undefined;
    return r ? { start: Date.parse(r.startAt), end: Date.parse(r.endAt) } : null;
  };
  const partGoal = (from: number, to: number, flexible: boolean): PersonaGoal => {
    const [startAt, endAt] = [new Date(from).toISOString(), new Date(to).toISOString()];
    return { kind: "partial", startAt, endAt, say: `${spokenTime(startAt, config.AGENCY_TZ)} to ${spokenTime(endAt, config.AGENCY_TZ)}`, flexible };
  };
  /** A judge run's scripted caregivers: Rosa offers the first half, Grace's voicemail picks up, and in a call-in run Minh shares the shift. */
  const judgeGoal = (caregiverId: string): PersonaGoal | null => {
    if (caregiverId.endsWith(JUDGE_GRACE)) return { kind: "voicemail" };
    const sb = caregiverSandbox(caregiverId);
    const shift = sb === null ? null : judgeShift(sb);
    if (!shift) return null;
    const half = shift.start + Math.max(1, Math.floor((shift.end - shift.start) / HOUR / 2)) * HOUR;
    if (caregiverId.endsWith(JUDGE_ROSA)) return half < shift.end ? partGoal(shift.start, half, false) : { kind: "decline", reason: "I can't do mornings now" };
    if (!caregiverId.endsWith(JUDGE_MINH) || !isCallIn(sb!)) return null;
    return shift.end - HOUR > half ? partGoal(shift.end - HOUR, shift.end, true) : { kind: "accept" };
  };
  /** The judge's phone: Minh rings until the judge answers by hand (unless played); the others as scripted; nobody else answers. */
  const judgeScript = (caregiverId: string): FakeScript => {
    const goal = judgeGoal(caregiverId);
    return goal ? personaScript(goal, caregiverId.endsWith(JUDGE_MINH) ? CALL_IN_MINH_RING_MS : undefined) : { kind: "no_answer" };
  };
  /** In a judge run Minh is the judge typing (or talking); everyone else there is played by AI, and in a call-in run Minh too. Null outside judge runs. */
  const judgePlayedByAi = (caregiverId: string): boolean | null => {
    const sb = caregiverSandbox(caregiverId);
    return sb !== null && isJudge(sb) ? !caregiverId.endsWith(JUDGE_MINH) || isCallIn(sb) : null;
  };
  const judgeFake = new FakeDialer({ clock, script: (r) => judgeScript(r.caregiverId) });
  // The judge's candidate session has no carrier: a machine never answers Minh, so nothing is ever left as a message.
  const judgeHub = new LaneHub({ dialer: { leaveMessage: async () => {}, hangup: async () => {} }, agency: config.AGENCY_NAME, voice: voiceFor("candidate", config), log });
  const lanesRef: { current: JudgeLanes | null } = { current: null };
  // The candidate tools for the AI-played caregivers of a judge run (and the fake mode's personas).
  const registry = new ToolRegistry(candidateTools({ tz: config.AGENCY_TZ, actions: {
    accept: (i) => d.coordinator().accept(i), decline: (i) => d.coordinator().decline(i), partial: (i) => d.coordinator().partial(i), optOut: (i) => d.coordinator().optOut(i),
  } }));
  /** A scripted persona plays the answered lane (or its voicemail picks up), on the clock and never awaited in a dialer callback. */
  const playLane = (lane: AnsweredLane, goal: PersonaGoal): void | Promise<void> => {
    const c = d.coordinator();
    if (lane.by === "machine") return leaveVoicemail({ lane, coordinator: c, agencyName: config.AGENCY_NAME });
    const sim = new SimLane({ lane, persona: new ScriptedPersona(lane.firstName, goal), coordinator: c, registry, repo, clock, agencyName: config.AGENCY_NAME, tz: config.AGENCY_TZ });
    c.attachLane(lane.attemptId, sim);
    // A lane that fails is reported and its call ended.
    void sim.run().catch((err: unknown) => {
      onError(err, "sim lane");
      return c.hangUpLane(lane.attemptId).catch((e: unknown) => onError(e, "sim lane hang-up"));
    });
  };
  const judgeAnswered = (lane: AnsweredLane): void | Promise<void> => {
    const goal = judgeGoal(lane.caregiverId);
    if (!goal && lane.caregiverId.endsWith(JUDGE_MINH)) return judgeHub.onAnswered(lane); // the judge answers by hand (JudgeLanes)
    if (!goal) return d.coordinator().hangUpLane(lane.attemptId); // nobody else in a judge run picks up; never left on a live leg
    return playLane(lane, goal);
  };
  /** A judge leg ended without its text session (talk limit, hang-up): close the session; the router forgets every leg. */
  const laneEnded = (router: RoutingDialer, attemptId: string): void => {
    const sb = attemptSandbox(attemptId);
    if (sb !== null && isJudge(sb) && !isPhoneLeg(attemptId)) { // a phone leg has no text session
      lanesRef.current?.legEnded(attemptId);
      judgeHub.forget(attemptId);
    }
    router.forget(attemptId);
  };
  /** The judge's session: the same candidate session a phone call gets, over a text socket. Call once the coordinator exists. */
  const buildLanes = (o: { llm: LlmAdapter; llmFor: (role: Role) => LlmAdapter; onUsage: UsageSink }): JudgeLanes => {
    const coordinator = d.coordinator();
    judgeHub.bindCoordinator(coordinator);
    const createEngine = makeEngineFactory({
      repo, config, llm: o.llm, log, llmFor: o.llmFor, onUsage: o.onUsage,
      kits: { candidate: candidateKit({ repo, config, coordinator, hub: judgeHub, now }) },
      // Only the judge's lanes end on a failed turn; the phone engine (server.ts) leaves this unset.
      onTurnError: (i) => { if (i.attemptId) lanesRef.current?.turnFailed(i.attemptId); },
    });
    const lanes = new JudgeLanes({ repo, dialer: judgeFake, createEngine, log, now });
    lanesRef.current = lanes;
    return lanes;
  };
  return { isJudge, isCallIn, turnText, isPhoneLeg, phoneLegSid, judgeRunLive, attemptSandbox, judgePlayedByAi, judgeFake, judgeAnswered, playLane, laneEnded, buildLanes, registry };
}
export type TryitWiring = ReturnType<typeof createTryitWiring>;
