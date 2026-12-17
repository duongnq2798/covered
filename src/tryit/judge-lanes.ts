import type { ConversationEngine } from "../conversation/engine.js";
import type { Repo } from "../domain/repo.js";
import { RelaySession, type EngineFactory, type MiniLog, type SessionTiming } from "../relay/session.js";
import type { FakeDialer } from "../telephony/fake-dialer.js";
import { TextSocket } from "./text-socket.js";

export type AnswerResult = { ok: true } | { ok: false; reason: "not_ringing" | "already_answered" };
export type SayResult = { ok: true } | { ok: false; reason: "not_open" };

/** Text has no speech to wait for; a typist gets longer than a speaker before the silence prompt. */
export const TEXT_TIMING: Partial<SessionTiming> = { silenceMs: 45_000, msPerChar: 0, maxEndDelayMs: 1500, maxCloseMs: 1500 };

export interface JudgeLanesDeps { repo: Repo; dialer: FakeDialer; createEngine: EngineFactory; log: MiniLog; now: () => Date; timing?: Partial<SessionTiming> }

interface OpenLane {
  socket: TextSocket;
  /** True once the session holds its engine: before then RelaySession drops a prompt, so say() queues it here. */
  bound: boolean;
  queued: string[];
  /** The session's own end path (what end_call uses) and its engine, both known once the factory runs. */
  requestEnd: ((reason: string) => void) | null;
  engine: ConversationEngine | null;
  /** A turn failed: the lane is ending, so nothing more is taken from the judge. */
  failed: boolean;
}

/** The calls row's end reason when a turn failed: the existing word for a call that failed (Twilio's CallStatus). */
const TURN_FAILED_REASON = "failed";

/**
 * The judge's side of Minh's call (spec §3.2): the same candidate session a phone call gets, over a TextSocket.
 * Words typed while Covered is still replying go to the session at once: the engine runs them as the next turn, in order.
 */
export class JudgeLanes {
  private readonly open = new Map<string, OpenLane>();
  private readonly answered = new Set<string>();

  constructor(private readonly d: JudgeLanesDeps) {}

  isOpen(attemptId: string): boolean { return this.open.has(attemptId); }

  async answer(i: { sandboxId: string; attemptId: string }): Promise<AnswerResult> {
    if (this.answered.has(i.attemptId)) return { ok: false, reason: "already_answered" };
    const a = this.d.repo.attemptForCall(i.sandboxId, i.attemptId);
    if (!a) return { ok: false, reason: "not_ringing" };
    this.answered.add(i.attemptId); // before the await: a double click must not open two sessions
    if (!(await this.d.dialer.pickUp(i.attemptId, "human"))) {
      this.answered.delete(i.attemptId);
      return { ok: false, reason: "not_ringing" };
    }
    const callSid = `TRY${i.attemptId}`;
    const callId = this.d.repo.createCall({ sandboxId: i.sandboxId, callSid, role: "candidate", direction: "outbound", personId: a.caregiverId, from: null, to: null, attemptId: i.attemptId, now: this.d.now() });
    const socket = new TextSocket({
      onEnd: () => {
        this.open.delete(i.attemptId);
        void this.d.dialer.hangup(i.attemptId).catch((err: unknown) => this.d.log.error({ err, attemptId: i.attemptId }, "judge hang-up failed"));
      },
    });
    const lane: OpenLane = { socket, bound: false, queued: [], requestEnd: null, engine: null, failed: false };
    this.open.set(i.attemptId, lane);
    const createEngine: EngineFactory = async (setup, speaker, requestEnd, control) => {
      lane.requestEnd = requestEnd;
      const engine = await this.d.createEngine(setup, speaker, requestEnd, control);
      if (engine) {
        lane.engine = engine;
        // RelaySession binds the engine in the continuation of this await; a macrotask later it is bound for certain.
        setImmediate(() => this.flush(lane));
      }
      return engine;
    };
    new RelaySession({
      socket, createEngine, log: this.d.log, timing: { ...TEXT_TIMING, ...this.d.timing },
      // As a phone session's close does (server.ts): the call row ends, first reason wins.
      onClosed: (reason) => { this.d.repo.endCall(callId, reason, this.d.now()); },
    });
    socket.receive({ type: "setup", sessionId: `TX${i.attemptId}`, callSid, customParameters: { callId, role: "candidate", attemptId: i.attemptId } });
    return { ok: true };
  }

  say(attemptId: string, text: string): SayResult {
    const lane = this.open.get(attemptId);
    if (!lane || lane.socket.closed || lane.failed) return { ok: false, reason: "not_open" };
    if (lane.bound) lane.socket.receive({ type: "prompt", voicePrompt: text, last: true });
    else lane.queued.push(text);
    return { ok: true };
  }

  async hangUp(attemptId: string): Promise<void> {
    this.open.get(attemptId)?.socket.close();
  }

  /**
   * Claude did not answer (spec §4.1): the engine has said its fallback line; end the lane through the session's normal
   * end path, so the end frame goes once that turn is recorded and the call row ends "failed". Turns already waiting in
   * the engine never reach the model. Wired from the judge engine factory's onTurnError.
   */
  turnFailed(attemptId: string): void {
    const lane = this.open.get(attemptId);
    if (!lane || lane.failed) return;
    lane.failed = true;
    lane.queued = [];
    if (!lane.requestEnd) {
      lane.socket.close();
      return;
    }
    lane.requestEnd(TURN_FAILED_REASON);
    lane.engine?.dispose();
  }

  /**
   * The coordinator ended this leg without the session (talk limit, hangUpLane): on a phone, Twilio would close the
   * socket. Closes the text session if one is open (its hang-up of an ended leg is a no-op) and forgets the attempt.
   * Wired from the coordinator's onLaneEnded for judge sandboxes.
   */
  legEnded(attemptId: string): void {
    this.answered.delete(attemptId);
    this.open.get(attemptId)?.socket.close();
  }

  private flush(lane: OpenLane): void {
    lane.bound = true;
    if (lane.failed) return;
    for (const text of lane.queued.splice(0)) lane.socket.receive({ type: "prompt", voicePrompt: text, last: true });
  }
}
