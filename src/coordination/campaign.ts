import { randomUUID } from "node:crypto";
import { acceptShift, approveHold, bookSplit, heldIneligibility, holdOnTimeout, releaseHold, type AcceptOutcome, type ApproveOutcome, type CandidateAcceptOutcome } from "../domain/booking.js";
import type { Db } from "../domain/db.js";
import { OffersLedger, weekKey } from "../domain/fairness.js";
import { loadEvalFacts } from "../domain/facts-loader.js";
import { ProposalsRepo } from "../domain/proposals-repo.js";
import { rank } from "../domain/ranking.js";
import { Repo } from "../domain/repo.js";
import type { WrapReason } from "../conversation/lane-lines.js";
import { RulesRepo } from "../domain/rules-repo.js";
import { TraceStore } from "../domain/trace-store.js";
import { ACTIVE_STATUSES_SQL as ACTIVE_SQL, TERMINAL_CAMPAIGN_STATUSES, type CampaignStatus, type CancelResult, type ReasonCategory } from "../domain/types.js";
import { evaluate } from "../rules/evaluate.js";
import { escalationDeadline, resolvePolicies, type Policies } from "../rules/policies.js";
import { optOutRule, proposalFromDecline, type AvailabilityChange } from "../rules/proposals.js";
import { hhmm } from "../rules/time.js";
import { foldEvents, LIVE_LANE_STATES, type BoardState, type Lane, type LaneState } from "../shared/board-reducer.js";
import { LOST_RACE_REASON, SYSTEM_CANCEL_SHIFT_ENDED, type CampaignSource, type EscalationReason, type EventBody, type FilledVia, type NewEvent, type ShiftPart } from "../shared/events.js";
import type { Dialer, DialEndResult } from "../telephony/dialer.js";
import type { Clock, Timer } from "./clock.js";
import type { EventStore } from "./events.js";
import { dayWord, lines, spokenTime } from "./lines.js";
import { splitWith, type Hours } from "./split.js";

/** The conversation on a connected candidate lane (the SIM stand-in now, the relay session in Plan 2b). */
export interface LaneConversation {
  /** Say a short closing line and hang up: the shift was filled or held for someone else, or the campaign ended. */
  wrapUp(reason: WrapReason): void | Promise<void>;
}

export interface AnsweredLane {
  attemptId: string;
  campaignId: string;
  sandboxId: string;
  caregiverId: string;
  firstName: string;
  by: "human" | "machine";
  playedByAi: boolean;
}

export interface CoordinatorDeps {
  db: Db;
  events: EventStore;
  dialer: Dialer;
  clock: Clock;
  tz: string;
  /** Asked before each wave; a refusal escalates with reason spend_ceiling and dials nobody (spec §2.7). Default: always admit. */
  spendGate?: (i: { campaignId: string; sandboxId: string; legs: number }) => { ok: true } | { ok: false; reason: string };
  /** True when the AI plays this caregiver (SIM and persona calls); shown on the Board. Default: nobody. */
  playedByAi?: (caregiverId: string) => boolean;
  /** A lane was answered. Plan 2b attaches the relay; SIM attaches the stand-in. Without a hook, machines are hung up. */
  onAnswered?: (lane: AnsweredLane) => void | Promise<void>;
  /**
   * True when a machine verdict on this attempt gets no message, only a hang-up (Try it phone mode: the judge's own
   * phone). The answered event then says so (`noMessage`), and the Board counts the lane as not answered. Default: never.
   */
  machineNoMessage?: (attemptId: string) => boolean;
  /** The text an attempt.turn event stores, by sandbox (Try it: a judge sandbox keeps no phone number). Default: as said. */
  turnText?: (sandboxId: string, text: string) => string;
  /** A lane's leg ended (any result): lets the relay side drop whatever it keeps per attempt. */
  onLaneEnded?: (attemptId: string) => void;
  /** Extra wait after the ring timeout before a leg with no callback counts as no_response. Default 15 s. */
  backstopMs?: number;
  /** start() waits at most this long (real time) for its own wave's dials before it returns (R2). Default 3 s. */
  startWaitMs?: number;
  /** While a caregiver is held, re-check them this often (R4): they can opt out or be booked elsewhere. Default 1 min. */
  holdRecheckMs?: number;
  /** Longest a connected call may last (undecided or not) before it is hung up. Default 5 min. */
  maxTalkMs?: number;
  /** "live" on real Twilio calls. Default "sim". */
  source?: CampaignSource;
  /** The campaign's source by sandbox (Try it: a judge run is always "sim"). Wins over `source` when set. */
  sourceFor?: (sandboxId: string) => CampaignSource;
  onError?: (err: unknown, where: string) => void;
}

interface CampaignRow {
  id: string;
  sandboxId: string;
  shiftId: string;
  calloutCaregiverId: string;
  reasonCategory: ReasonCategory;
  status: CampaignStatus;
  rulesVersion: number | null;
  heldFor: string | null;
  heldUntil: string | null;
  followupPreference: "stay" | "callback" | null;
}

interface Tx {
  emit(body: EventBody): void;
  effect(f: () => void | Promise<void>): void;
  now: Date;
  row: CampaignRow;
  board: BoardState;
}

type Row = Record<string, unknown>;
const isTerminalStatus = (s: CampaignStatus) => TERMINAL_CAMPAIGN_STATUSES.includes(s);
/** How lanes still up are wrapped once a campaign is over: Covered's own stop (systemStop) gets its own words (R27). */
const endedReason = (s: CampaignStatus, board: BoardState): WrapReason => (s === "FILLED" ? "filled" : s === "CANCELLED" && board.cancel?.by === "system" ? "stopped" : "closed");

/** How long past a hold's end a due "book" timeout may still book at the shift's start (a timer firing late, a quick restart). */
const SETTLE_GRACE_MS = 5 * 60_000;

const logError = (err: unknown, where: string) => console.error(`coordinator ${where} failed`, err);

/** Resolves when `p` settles or after `ms` of real time, whichever comes first; the timer never keeps the process alive. */
async function waitAtMost(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([p, new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); timer.unref?.(); })]);
  clearTimeout(timer);
}

/**
 * The campaign state machine (spec §5.5). Every decision reads the campaign row and the fold of its events, and
 * writes its state change and events in one transaction; side effects (dial, hang up, wrap up) run after commit;
 * timers are derived from the same state, so a new coordinator on the same database carries on (spec §6.7).
 */
/** What came of a part offer: `booked` and `needed` are this person's hours; `auto` is false when the scheduler confirms every booking. */
export type PartialResult =
  | { ok: true; offerId: string; auto: boolean; booked: Hours | null; needed: Hours | null }
  | { ok: false; error: "outside_shift" | "whole_shift" | "not_open" };

/** What a decline really did (see `decline`). `recorded` is true only when the caregiver's no took effect. */
export interface DeclineResult {
  result: "declined" | "hold_withdrawn" | "already_booked" | "noted";
  recorded: boolean;
  /** The lane's state before the decline, or null if it had none. */
  laneState: LaneState | null;
  proposalId: string | null;
}

export class CampaignCoordinator {
  private readonly timers = new Map<string, Timer[]>();
  private readonly lanes = new Map<string, LaneConversation>();
  private readonly wrapped = new Set<string>();
  private readonly wrapReasons = new Map<string, WrapReason>();
  /** Effects still running, per campaign (see `transact` and `idle`). */
  private readonly inflight = new Map<string, Set<Promise<void>>>();
  private readonly repo: Repo;
  private readonly rules: RulesRepo;
  private readonly traces: TraceStore;
  private readonly ledger: OffersLedger;
  private readonly proposals: ProposalsRepo;
  private readonly onError: (err: unknown, where: string) => void;

  constructor(private readonly d: CoordinatorDeps) {
    this.repo = new Repo(d.db);
    this.rules = new RulesRepo(d.db);
    this.traces = new TraceStore(d.db);
    this.ledger = new OffersLedger(d.db);
    this.proposals = new ProposalsRepo(d.db);
    this.onError = d.onError ?? logError;
    d.dialer.setHandlers({
      ringing: (id) => this.onRinging(id),
      answered: (id, by) => this.onAnswered(id, by),
      ended: (id, result) => this.onEnded(id, result),
    });
  }

  // ── Start, waves, dialing ────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Ranks and dials the first wave. Idempotent: a started campaign only resumes. Returns who it decided to call.
   * It waits (at most startWaitMs) for the dials this one decision launched, so the caller's tool can read from the board
   * who is really on the phone, and never for effects of other decisions or other campaigns (R2).
   */
  async start(campaignId: string): Promise<{ calling: string[] }> {
    if (!this.board(campaignId).openedAt) {
      await this.transact(campaignId, (tx) => this.open(tx));
    }
    const { result: calling, launched } = await this.transactTracked(campaignId, (tx) => this.decide(tx));
    await waitAtMost(Promise.allSettled(launched), this.d.startWaitMs ?? 3000);
    return { calling };
  }

  /** Re-decides what happens next; safe to call at any time and any number of times. */
  async advance(campaignId: string): Promise<string[]> {
    return this.transact(campaignId, (tx) => this.decide(tx));
  }

  /** Board state as the web would see it. */
  board(campaignId: string): BoardState {
    return foldEvents(this.d.events.forCampaign(campaignId));
  }

  attachLane(attemptId: string, conv: LaneConversation): void {
    this.lanes.set(attemptId, conv);
  }

  /**
   * Why this lane's call must be wrapped up instead of offered the shift, or null while it is still a live offer. A relay
   * can connect after the coordinator already decided the lane (race lost, campaign closed); it asks here.
   */
  laneWrapReason(attemptId: string): WrapReason | null {
    const known = this.wrapReasons.get(attemptId);
    if (known) return known;
    const campaignId = this.campaignOf(attemptId);
    const row = campaignId ? this.row(campaignId) : null;
    if (!campaignId || !row) return null;
    const board = this.board(campaignId);
    if (isTerminalStatus(row.status)) return endedReason(row.status, board);
    const lane = board.lanes.find((l) => l.attemptId === attemptId);
    if (lane && row.heldFor !== null && row.heldFor !== lane.caregiverId) return "held";
    return null;
  }

  detachLane(attemptId: string): void {
    this.lanes.delete(attemptId);
  }

  /**
   * Resolves once no effect (dial, hang-up, wrap-up) is running, for one campaign or for all of them. Effects never
   * hold up the decision that planned them; tests, SIM and shutdown use this to let them finish.
   */
  async idle(campaignId?: string): Promise<void> {
    for (;;) {
      const running = campaignId ? [...(this.inflight.get(campaignId) ?? [])] : [...this.inflight.values()].flatMap((set) => [...set]);
      if (running.length === 0) return;
      await Promise.all(running);
    }
  }

  /** Stops every timer (tests and shutdown). The database keeps everything needed to resume. */
  stop(): void {
    for (const ts of this.timers.values()) for (const t of ts) t.cancel();
    this.timers.clear();
  }

  private open(tx: Tx): void {
    const { row, now, emit } = tx;
    if (row.status !== "CREATED") return;
    const ruleSet = this.rules.ruleSet(row.sandboxId);
    const facts = loadEvalFacts(this.d.db, { sandboxId: row.sandboxId, shiftId: row.shiftId, calloutCaregiverId: row.calloutCaregiverId, now, tz: this.d.tz });
    const trace = evaluate({ rules: ruleSet, facts, now, tz: this.d.tz, purpose: "dial" });
    const ranking = rank(trace, facts);
    this.traces.save({ campaignId: row.id, sandboxId: row.sandboxId, rulesVersion: ruleSet.version, facts, trace, ranking, now });
    const policies = resolvePolicies(ruleSet.rules, facts.client.id);
    const escalateAt = escalationDeadline(policies.wave, now, new Date(facts.shift.startAt));
    this.d.db.prepare("UPDATE campaigns SET rules_version = ?, status = 'RANKING' WHERE id = ?").run(ruleSet.version, row.id);
    const client = this.d.db.prepare("SELECT street FROM clients WHERE id = ?").get(facts.client.id) as { street: string };
    emit({
      type: "campaign.created",
      shift: { shiftId: facts.shift.id, clientId: facts.client.id, clientName: facts.client.displayName, street: client.street, startAt: facts.shift.startAt, endAt: facts.shift.endAt },
      callout: { caregiverId: row.calloutCaregiverId, firstName: this.firstName(row.calloutCaregiverId), reason: row.reasonCategory },
      rulesVersion: ruleSet.version, mode: policies.approval.mode, escalateAt: escalateAt.toISOString(), tz: this.d.tz, source: this.d.sourceFor?.(row.sandboxId) ?? this.d.source ?? "sim",
    });
    emit({
      type: "campaign.ranked",
      candidates: ranking.candidates.map((c) => ({ caregiverId: c.caregiverId, firstName: c.firstName, rank: c.rank, score: c.score, reasons: c.reasons })),
      excluded: ranking.excluded,
      needsApproval: ranking.needsApproval,
    });
  }

  private decide(tx: Tx): string[] {
    const { row, board, now, emit } = tx;
    if (!board.openedAt) return [];
    if (isTerminalStatus(row.status)) {
      this.wrapUpLanes(tx, endedReason(row.status, board));
      return [];
    }
    // Never start a wave for a shift that has already started (I1): the scheduler is told instead, and the campaign ends.
    if (board.shift && now.getTime() >= Date.parse(board.shift.startAt)) {
      const settled = this.settleDueHold(tx);
      if (isTerminalStatus(settled.row.status)) return this.decide(settled);
      this.closeAtShiftStart(settled);
      this.wrapUpLanes({ ...settled, board: this.board(row.id) }, "closed");
      return [];
    }
    if (row.heldFor) {
      // A held caregiver who can no longer be booked is released (and told); the waves and the deadline then apply (I4).
      const ineligible = heldIneligibility(this.d.db, { campaignId: row.id, now, tz: this.d.tz });
      if (ineligible) {
        const r = releaseHold(this.d.db, { campaignId: row.id });
        if (r.released && r.caregiverId) this.holdReleased(tx, r.caregiverId, ineligible.join("; ") || "no longer eligible");
        return this.decide({ ...tx, row: this.row(row.id)!, board: this.board(row.id) });
      }
      this.wrapUpLanes(tx, "held");
      // The deadline still runs during a hold: the scheduler hears that an approval is waiting on them (I4).
      if (!board.escalation && board.escalateAt && now.getTime() >= Date.parse(board.escalateAt)) {
        this.escalate(tx, "approval_pending", lines.approvalPending(this.firstName(row.heldFor), this.repo.schedulerName(row.sandboxId)));
      }
      return [];
    }
    if (!board.escalation && board.escalateAt && now.getTime() >= Date.parse(board.escalateAt)) {
      this.escalate(tx, "timer");
      return [];
    }
    // An escalation stops all calling, with one exception (owner, 2026-12-12): one that only told the scheduler an approval
    // was waiting. After the scheduler's "no", the earlier yeses are still re-offered; nobody new is called.
    const escalated = !!board.escalation || row.status === "ESCALATED" || row.status === "PARTIAL_PENDING";
    const reofferOnly = escalated && row.status === "ESCALATED" && board.escalation?.reason === "approval_pending";
    if (escalated && !reofferOnly) return [];
    if (board.lanes.some((l) => l.wave === board.wave && this.undecided(l))) return [];

    const policies = this.policies(row);
    // Owner, 2026-12-12: people who said yes while the shift was held for someone else are offered it again first, before
    // anyone new and before the waves count as used up. Each yes is offered again once: the flag is cleared here.
    const earlier = new Set((this.d.db.prepare("SELECT DISTINCT caregiver_id FROM attempts WHERE campaign_id = ? AND yes_while_held = 1").all(row.id) as { caregiver_id: string }[]).map((r) => r.caregiver_id));
    if (earlier.size > 0) {
      const trace = this.dialTrace(row, now);
      const again = board.candidates.filter((c) => earlier.has(c.caregiverId)); // rank order
      // Never a ranked candidate (cannot happen today): nothing to re-offer, and the flag must not keep this branch looping.
      for (const id of earlier) {
        if (!again.some((c) => c.caregiverId === id)) this.d.db.prepare("UPDATE attempts SET yes_while_held = 0 WHERE campaign_id = ? AND caregiver_id = ?").run(row.id, id);
      }
      const picked: typeof again = [];
      let waiting = false;
      const legUp = board.lanes.some((l) => !l.endedAt);
      for (const c of again) {
        const theirs = board.lanes.filter((l) => l.caregiverId === c.caregiverId);
        // Never ring a phone that is still on its first call (the "not needed for now" goodbye): wait for that leg to end.
        if (theirs.some((l) => !l.endedAt)) { waiting = true; continue; }
        // A re-offer the dialer refused for the call cap waits while any leg of this campaign is up (its end frees a slot),
        // then is tried once more; a second refusal with nothing of ours up is skipped, so it can never loop.
        const last = theirs.at(-1);
        const capped = !!last?.reoffer && this.attemptStatus(last.attemptId) === "cap";
        if (capped && legUp) { waiting = true; continue; }
        const refusals = theirs.filter((l) => l.reoffer && this.attemptStatus(l.attemptId) === "cap").length;
        const t = trace.caregivers.find((x) => x.caregiverId === c.caregiverId);
        if (capped && refusals >= 2) {
          emit({ type: "attempt.skipped", caregiverId: c.caregiverId, firstName: c.firstName, reason: "the call couldn't be placed" });
        } else if (t?.eligibility === "eligible") {
          if (picked.length === policies.wave.waveSize) continue; // the next re-offer wave
          picked.push(c);
        } else {
          emit({ type: "attempt.skipped", caregiverId: c.caregiverId, firstName: c.firstName, reason: t?.reasons[0] ?? "no longer eligible" });
        }
        this.d.db.prepare("UPDATE attempts SET yes_while_held = 0 WHERE campaign_id = ? AND caregiver_id = ?").run(row.id, c.caregiverId);
      }
      if (picked.length > 0) return this.startWave(tx, picked, policies, true);
      if (waiting) return [];
      return this.decide({ ...tx, board: this.board(row.id) });
    }
    if (reofferOnly) return [];
    // A leg the dialer refused for a call cap was never rung: that caregiver stays eligible for a later wave.
    const capRefused = new Set((this.d.db.prepare("SELECT id FROM attempts WHERE campaign_id = ? AND status = 'cap'").all(row.id) as { id: string }[]).map((a) => a.id));
    const tried = new Set([...board.lanes.filter((l) => !capRefused.has(l.attemptId)).map((l) => l.caregiverId), ...board.skipped.map((s) => s.caregiverId)]);
    const remaining = board.candidates.filter((c) => !tried.has(c.caregiverId));
    // A re-offer wave calls back people already tried, so only waves of new people count against maxWaves.
    const newWaves = board.wave - new Set(board.lanes.filter((l) => l.reoffer).map((l) => l.wave)).size;
    if (newWaves >= policies.wave.maxWaves || remaining.length === 0) return this.exhausted(tx);

    // Re-check each remaining candidate now: quiet hours move, people opt out or get booked elsewhere.
    const trace = this.dialTrace(row, now);
    const picked: typeof remaining = [];
    for (const c of remaining) {
      if (picked.length === policies.wave.waveSize) break;
      const t = trace.caregivers.find((x) => x.caregiverId === c.caregiverId);
      if (t?.eligibility === "eligible") picked.push(c);
      else emit({ type: "attempt.skipped", caregiverId: c.caregiverId, firstName: c.firstName, reason: t?.reasons[0] ?? "no longer eligible" });
    }
    if (picked.length === 0) return this.exhausted({ ...tx, board: this.board(row.id) });
    return this.startWave(tx, picked, policies, false);
  }

  /** Who may be dialed now, under the campaign's pinned rules (purpose "dial"). */
  private dialTrace(row: CampaignRow, now: Date) {
    const ruleSet = this.rules.ruleSet(row.sandboxId, row.rulesVersion ?? undefined);
    const facts = loadEvalFacts(this.d.db, { sandboxId: row.sandboxId, shiftId: row.shiftId, calloutCaregiverId: row.calloutCaregiverId, now, tz: this.d.tz });
    return evaluate({ rules: ruleSet, facts, now, tz: this.d.tz, purpose: "dial" });
  }

  /** Admits and dials one wave (the spend gate first); `reoffer` marks a wave of earlier yeses called again. */
  private startWave(tx: Tx, picked: BoardState["candidates"], policies: Policies, reoffer: boolean): string[] {
    const { row, board, now, emit } = tx;
    const admitted = this.d.spendGate?.({ campaignId: row.id, sandboxId: row.sandboxId, legs: picked.length }) ?? { ok: true as const };
    if (!admitted.ok) {
      if (!board.escalation) this.escalate(tx, "spend_ceiling", lines.spendCeiling(this.repo.schedulerName(row.sandboxId)));
      return [];
    }
    const wave = board.wave + 1;
    const ringTimeoutAt = new Date(now.getTime() + policies.wave.ringTimeoutSeconds * 1000).toISOString();
    emit({ type: "campaign.wave_started", wave, caregiverIds: picked.map((c) => c.caregiverId), ...(reoffer ? { reoffer: true } : {}) });
    for (const c of picked) {
      const attemptId = `att_${randomUUID()}`;
      const playedByAi = this.d.playedByAi?.(c.caregiverId) ?? false;
      this.d.db.prepare(`INSERT INTO attempts (id, campaign_id, caregiver_id, wave, rank, rank_reasons, status, played_by_ai, started_at, reoffer)
        VALUES (?, ?, ?, ?, ?, ?, 'dialing', ?, ?, ?)`).run(attemptId, row.id, c.caregiverId, wave, c.rank, JSON.stringify(c.reasons), playedByAi ? 1 : 0, now.toISOString(), reoffer ? 1 : 0);
      emit({ type: "attempt.dialing", attemptId, caregiverId: c.caregiverId, firstName: c.firstName, wave, rank: c.rank, playedByAi, ringTimeoutAt, ...(reoffer ? { reoffer: true } : {}) });
      this.ledger.increment(c.caregiverId, weekKey(now, this.d.tz));
      const to = (this.d.db.prepare("SELECT phone FROM caregivers WHERE id = ?").get(c.caregiverId) as { phone: string }).phone;
      tx.effect(() => this.dial({ attemptId, campaignId: row.id, sandboxId: row.sandboxId, caregiverId: c.caregiverId, to, ringTimeoutSeconds: policies.wave.ringTimeoutSeconds, playedByAi, legCap: policies.wave.waveSize * 2 }));
    }
    this.d.db.prepare(`UPDATE campaigns SET wave = ?, status = CASE WHEN status = 'ESCALATED' THEN status ELSE 'DIALING' END WHERE id = ?`).run(wave, row.id);
    return picked.map((c) => c.firstName);
  }

  /** Nobody left to call (ruling R8): partial offers go to the scheduler, otherwise escalate. */
  private exhausted(tx: Tx): string[] {
    const { board, row, emit } = tx;
    const open = board.partialOffers.filter((o) => o.status === "open");
    if (open.length > 0) {
      if (row.status !== "PARTIAL_PENDING") {
        const pair = open.flatMap((o, n) => {
          const split = splitWith(board.shift!, o, open.slice(n + 1));
          return split?.kind === "covers" ? [[o, split.other].sort((x, y) => Date.parse(x.startAt) - Date.parse(y.startAt)).map((x) => x.firstName)] : [];
        })[0];
        emit({ type: "campaign.partial_pending", offerIds: open.map((o) => o.offerId), ...(pair ? { together: pair } : {}) });
        emit({ type: "callout.update", text: lines.partOnly(this.repo.schedulerName(row.sandboxId)) });
        this.d.db.prepare("UPDATE campaigns SET status = 'PARTIAL_PENDING' WHERE id = ?").run(row.id);
      }
    } else if (!board.escalation) {
      this.escalate(tx, board.lanes.length === 0 ? "no_candidates" : "waves_exhausted");
    }
    return [];
  }

  private escalate(tx: Tx, reason: EscalationReason, callerLine?: string): void {
    tx.emit({ type: "campaign.escalated", reason });
    tx.emit({ type: "callout.update", text: callerLine ?? lines.escalated(this.repo.schedulerName(tx.row.sandboxId)) });
    this.d.db.prepare(`UPDATE campaigns SET status = 'ESCALATED' WHERE id = ? AND status IN ${ACTIVE_SQL}`).run(tx.row.id);
  }

  private async dial(req: Parameters<Dialer["dial"]>[0]): Promise<void> {
    const r = await this.d.dialer.dial(req).catch((err: unknown) => {
      this.onError(err, "dial");
      return { ok: false as const, error: String(err) };
    });
    if (r.ok) this.d.db.prepare("UPDATE attempts SET call_sid = ? WHERE id = ?").run(r.callSid, req.attemptId);
    else {
      if (r.error === "cap") {
        // A re-offer that was never placed is still owed: decide() tries it again once a leg of this campaign ends.
        this.d.db.prepare("UPDATE attempts SET yes_while_held = 1 WHERE id = ? AND reoffer = 1").run(req.attemptId);
        // The call was never placed, so it must not count against the caregiver's weekly offers.
        const a = this.d.db.prepare("SELECT started_at AS startedAt FROM attempts WHERE id = ?").get(req.attemptId) as { startedAt: string } | undefined;
        if (a) this.ledger.decrement(req.caregiverId, weekKey(new Date(a.startedAt), this.d.tz));
      }
      await this.onEnded(req.attemptId, r.error === "cap" ? "cap" : "failed");
    }
  }

  // ── Dialer callbacks: idempotent, tolerate duplicates and late arrivals ────────────────────────────────────────

  private async onRinging(attemptId: string): Promise<void> {
    const campaignId = this.campaignOf(attemptId);
    if (!campaignId) return;
    await this.transact(campaignId, ({ board, emit }) => {
      if (this.lane(board, attemptId)?.state === "dialing") emit({ type: "attempt.ringing", attemptId });
    });
  }

  private async onAnswered(attemptId: string, by: "human" | "machine"): Promise<void> {
    const campaignId = this.campaignOf(attemptId);
    if (!campaignId) return;
    const lane = await this.transact(campaignId, ({ board, row, emit, effect }) => {
      const l = this.lane(board, attemptId);
      if (!l || l.answeredAt || l.noMessage) return null; // unknown or duplicate
      // Ruling A6: a late answer (campaign finished, lane already ended or wrapped up) changes nothing; the leg is just
      // hung up so nobody is left on a live call. Its end is recorded on the dialer's callback.
      // The persisted hold counts too: `wrapped` is in memory and empty after a restart (minor 5).
      const heldForSomeoneElse = row.heldFor !== null && row.heldFor !== l.caregiverId;
      if (l.endedAt || this.wrapped.has(attemptId) || !LIVE_LANE_STATES.includes(l.state) || isTerminalStatus(row.status) || heldForSomeoneElse) {
        effect(() => this.hangUpLane(attemptId));
        return null;
      }
      const noMessage = by === "machine" && (this.d.machineNoMessage?.(attemptId) ?? false);
      emit(noMessage ? { type: "attempt.answered", attemptId, by, noMessage: true } : { type: "attempt.answered", attemptId, by });
      this.d.db.prepare("UPDATE attempts SET amd_result = ?, status = ? WHERE id = ?").run(by, by === "human" ? "talking" : "voicemail", attemptId);
      return { attemptId, campaignId, sandboxId: row.sandboxId, caregiverId: l.caregiverId, firstName: l.firstName, by, playedByAi: l.playedByAi };
    });
    if (!lane) return;
    if (this.d.onAnswered) {
      try { await this.d.onAnswered(lane); } catch (err) {
        this.onError(err, "answered");
        await this.hangUpLane(attemptId);
      }
    } else if (by === "machine") await this.hangUpLane(attemptId);
  }

  private async onEnded(attemptId: string, result: DialEndResult | "no_response" | "talk_limit" | "cap"): Promise<void> {
    const campaignId = this.campaignOf(attemptId);
    if (!campaignId) return;
    const changed = await this.transact(campaignId, ({ board, now, emit }) => {
      const l = this.lane(board, attemptId);
      if (!l || l.endedAt) return false;
      emit({ type: "attempt.ended", attemptId, result });
      this.d.db.prepare(`UPDATE attempts SET ended_at = ?, status = CASE WHEN status IN ('dialing','talking','voicemail') THEN ? ELSE status END WHERE id = ?`)
        .run(now.toISOString(), result, attemptId);
      return true;
    });
    this.lanes.delete(attemptId);
    this.wrapReasons.delete(attemptId);
    try { this.d.onLaneEnded?.(attemptId); } catch (err) { this.onError(err, "lane_ended"); }
    if (changed) await this.followUp(campaignId);
  }

  /** Ends a lane's call; the dialer's ended callback records it. */
  async hangUpLane(attemptId: string): Promise<void> {
    await this.d.dialer.hangup(attemptId).catch((err: unknown) => this.onError(err, "hangup"));
  }

  // ── Conversation hooks used by candidate tools and the lane conversation ──────────────────────────────────────

  async laneTurn(attemptId: string, t: { speaker: "agent" | "person"; text: string; interrupted?: boolean }): Promise<void> {
    const campaignId = this.campaignOf(attemptId);
    if (!campaignId) return;
    await this.transact(campaignId, ({ emit, row }) => {
      const text = this.d.turnText ? this.d.turnText(row.sandboxId, t.text) : t.text;
      emit({ type: "attempt.turn", attemptId, speaker: t.speaker, text, interrupted: t.interrupted ?? false });
    });
  }

  async laneTool(attemptId: string, t: { name: string; ok: boolean; ms: number; summary: string }): Promise<void> {
    const campaignId = this.campaignOf(attemptId);
    if (!campaignId) return;
    await this.transact(campaignId, ({ emit }) => emit({ type: "attempt.tool", attemptId, ...t }));
  }

  // ── Timers: derived from state, so recovery is just "sync timers" ─────────────────────────────────────────────

  /** Re-arms every timer of a campaign from its current state. */
  syncTimers(campaignId: string): void {
    for (const t of this.timers.get(campaignId) ?? []) t.cancel();
    this.timers.delete(campaignId);
    const row = this.row(campaignId);
    if (!row) return;
    const terminal = isTerminalStatus(row.status);
    const board = this.board(campaignId);
    if (!board.openedAt) return;
    const ts: Timer[] = [];
    const at = (iso: string, fn: () => Promise<unknown>) =>
      ts.push(this.d.clock.setTimer(new Date(iso), () => fn().then(() => undefined, (err: unknown) => this.onError(err, "timer"))));
    // A finished campaign keeps only the per-lane timers: a leg still up must never outlive its campaign.
    if (!terminal && !board.escalation && board.escalateAt) at(board.escalateAt, () => this.advance(campaignId));
    if (!terminal && board.shift) at(board.shift.startAt, () => this.shiftStarted(campaignId));
    const backstop = this.d.backstopMs ?? 15_000;
    const maxTalk = this.d.maxTalkMs ?? 300_000;
    for (const l of board.lanes) {
      if (l.endedAt) continue;
      // A leg that rang with no callback counts as no response. A connected call, decided or not (won, held, declined,
      // partial...), is hung up at the talk limit; for a decided lane that only ends the call and keeps the outcome
      // (minor 3), so no attempt stays open and recovery does not pick it up again on every boot.
      const live = LIVE_LANE_STATES.includes(l.state);
      const connected = l.answeredAt !== null || !live;
      const due = connected ? Date.parse(l.answeredAt ?? l.startedAt) + maxTalk : Date.parse(l.ringTimeoutAt) + backstop;
      at(new Date(due).toISOString(), async () => {
        await this.hangUpLane(l.attemptId);
        await this.onEnded(l.attemptId, connected ? "talk_limit" : "no_response");
      });
    }
    // R4: a held caregiver can stop being bookable (opted out, deactivated, booked elsewhere) with no event on this
    // campaign; decide() re-checks the hold (heldIneligibility), so re-run it on a short timer while the hold lasts.
    if (!terminal && row.heldFor) {
      at(new Date(this.d.clock.now().getTime() + (this.d.holdRecheckMs ?? 60_000)).toISOString(), () => this.advance(campaignId));
    }
    // Ruling (Task 12): only a hold whose own outcome is "book" gets a timeout timer; a needs-approval caregiver never does.
    if (!terminal && row.heldFor && row.heldUntil && holdOnTimeout(this.d.db, { campaignId, now: this.d.clock.now(), tz: this.d.tz }) === "book") {
      at(row.heldUntil, () => this.holdTimedOut(campaignId));
    }
    this.timers.set(campaignId, ts);
  }

  /** The shift started without cover: the campaign is over (ruling R8). */
  async shiftStarted(campaignId: string): Promise<void> {
    await this.transact(campaignId, (tx) => {
      if (isTerminalStatus(tx.row.status) || !tx.board.shift || tx.now.getTime() < Date.parse(tx.board.shift.startAt)) return;
      const settled = this.settleDueHold(tx);
      if (!isTerminalStatus(settled.row.status)) this.closeAtShiftStart(settled);
    });
    await this.advance(campaignId);
  }

  /**
   * At or after shift start: a hold is released, the scheduler is told if nobody told them yet (I1), and the campaign
   * ends UNFILLED. A call-out that arrived after the start gets its own reason and caller line: nobody was called.
   */
  private closeAtShiftStart(tx: Tx): void {
    const { row, board, emit } = tx;
    if (row.heldFor) {
      const r = releaseHold(this.d.db, { campaignId: row.id });
      if (r.released && r.caregiverId) this.holdReleased(tx, r.caregiverId, "the shift started");
    }
    if (!board.escalation) {
      const late = !!board.openedAt && !!board.shift && Date.parse(board.openedAt) >= Date.parse(board.shift.startAt);
      if (late) this.escalate(tx, "shift_already_started", lines.lateCallout(this.repo.schedulerName(row.sandboxId)));
      else this.escalate(tx, "shift_started");
    }
    emit({ type: "campaign.unfilled", reason: "shift_started" });
    this.d.db.prepare("UPDATE campaigns SET status = 'UNFILLED' WHERE id = ?").run(row.id);
  }

  /**
   * Recovery (I1): a call-out that was logged but never started, for a shift that has already ended, is closed with a
   * reason and never dialed. Returns false (and changes nothing) for any other campaign.
   */
  async closeStale(campaignId: string): Promise<boolean> {
    return this.transact(campaignId, ({ row, board, now, emit }) => {
      if (row.status !== "CREATED" || board.openedAt) return false;
      const shift = this.d.db.prepare("SELECT end_at FROM shifts WHERE id = ?").get(row.shiftId) as { end_at: string } | undefined;
      if (shift && Date.parse(shift.end_at) > now.getTime()) return false;
      this.d.db.prepare("UPDATE campaigns SET status = 'CANCELLED' WHERE id = ?").run(row.id);
      emit({ type: "campaign.cancelled", by: "system", reason: SYSTEM_CANCEL_SHIFT_ENDED });
      return true;
    });
  }

  // ── Caller cancels ("I feel better") ──────────────────────────────────────────────────────────────────────────

  /** The caller takes the shift back (Plan 1 rules: their campaign, still open). In-flight calls wrap up politely. */
  async cancel(i: { campaignId: string; caregiverId: string }): Promise<CancelResult> {
    if (!this.row(i.campaignId)) return { ok: false, error: "not_found" };
    const r = await this.transact(i.campaignId, (tx) => {
      const out = this.repo.cancelCallout({ campaignId: i.campaignId, caregiverId: i.caregiverId, now: tx.now });
      if (out.ok) {
        this.d.events.adoptWritten(i.campaignId, tx.board.lastEventId);
        // The cancel cleared the hold; the held caregiver still expects a call back (I3).
        if (tx.row.heldFor) this.planHoldEnded(tx, tx.row.heldFor);
      }
      return out;
    });
    if (r.ok) await this.followUp(i.campaignId);
    return r;
  }

  /**
   * Covered stops the calls itself (ruling R23: a Try it run's time or spending limit, a restart, a sweep), with its reason
   * in plain words. Unlike `cancel`, nobody took the call-out back: the shift stays as the call-out left it. Like `cancel`,
   * a hold ends (and the held caregiver still gets the call back, I3), no new wave is dialed, and calls in flight wrap up.
   * False for an unknown campaign or one that is already over; the first stop stands.
   */
  async systemStop(i: { campaignId: string; reason: string }): Promise<boolean> {
    if (!this.row(i.campaignId)) return false;
    const stopped = await this.transact(i.campaignId, (tx) => {
      if (isTerminalStatus(tx.row.status)) return false;
      this.d.db.prepare("UPDATE campaigns SET status = 'CANCELLED', held_for = NULL, held_until = NULL WHERE id = ?").run(tx.row.id);
      this.d.db.prepare("UPDATE attempts SET status = 'released' WHERE campaign_id = ? AND status = 'pending_approval'").run(tx.row.id);
      tx.emit({ type: "campaign.cancelled", by: "system", reason: i.reason });
      if (tx.row.heldFor) this.planHoldEnded(tx, tx.row.heldFor);
      return true;
    });
    if (stopped) await this.followUp(i.campaignId);
    return stopped;
  }

  // ── Candidate outcomes (spec §5.4, §5.6) ──────────────────────────────────────────────────────────────────────

  /**
   * The candidate said yes (accept_shift). Books, holds for approval, or explains why not. A yes that arrives after Covered
   * stopped the calls itself (a turn already on its way when a Try it run hit its limit) is "stopped": the shift is still
   * open, so it is never told the shift isn't needed.
   */
  async accept(i: { attemptId: string }): Promise<CandidateAcceptOutcome> {
    const a = this.attempt(i.attemptId);
    const out = await this.transact(a.campaignId, (tx): CandidateAcceptOutcome => {
      // The scheduler said no to this caregiver: a second yes on the same call must not place a new hold (spec §5.4).
      const released = this.lane(tx.board, i.attemptId);
      if (released?.state === "released") return { kind: "lost", winnerFirstName: null };
      const res = acceptShift(this.d.db, { campaignId: a.campaignId, caregiverId: a.caregiverId, attemptId: i.attemptId, now: tx.now, tz: this.d.tz });
      const lane = this.lane(tx.board, i.attemptId);
      const decided = lane && !LIVE_LANE_STATES.includes(lane.state);
      switch (res.kind) {
        case "won":
          if (res.alreadyBooked) break;
          tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "accepted", reason: null });
          this.filled(tx, { caregiverId: a.caregiverId, attemptId: i.attemptId, bookingId: res.bookingId, via: "auto" });
          break;
        case "pending_approval":
          if (res.alreadyHeld) break;
          tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "pending_approval", reason: res.reasons.join("; ") || null });
          tx.emit({ type: "campaign.pending_approval", attemptId: i.attemptId, caregiverId: a.caregiverId, firstName: this.firstName(a.caregiverId), holdUntil: res.holdUntil, onTimeout: res.onTimeout });
          tx.emit({ type: "callout.update", text: lines.confirming(this.firstName(a.caregiverId), this.repo.schedulerName(tx.row.sandboxId)) });
          break;
        case "lost":
          if (!res.winnerFirstName && tx.row.heldFor !== null && tx.row.heldFor !== a.caregiverId) {
            // A yes while the shift is held for someone else: remembered, so it is offered again if that hold ends unbooked.
            this.d.db.prepare("UPDATE attempts SET yes_while_held = 1 WHERE id = ?").run(i.attemptId);
            // The Board's "said yes earlier" must know it was a yes, not only a call cut short by the hold: recorded even
            // when the lane was already being wrapped up when the yes arrived.
            if (!decided || (lane?.state === "lost_race" && lane.reason === LOST_RACE_REASON.held)) {
              tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "lost_race", reason: LOST_RACE_REASON.heldAfterYes });
            }
          } else if (!decided) {
            tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "lost_race", reason: res.winnerFirstName ? null : LOST_RACE_REASON.held });
          }
          break;
        case "closed":
          // Covered's own stop: the lane is wrapped up as stopped, with nothing said about the shift.
          if (res.status === "CANCELLED" && tx.board.cancel?.by === "system") return { kind: "stopped" };
          if (!decided) tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "lost_race", reason: LOST_RACE_REASON.withdrawn });
          break;
        case "ineligible":
          if (!decided) tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "ineligible", reason: res.reasons.join("; ") });
          break;
      }
      return res;
    });
    await this.followUp(a.campaignId);
    return out;
  }

  /**
   * The candidate said no; an availability change becomes a proposed rule for the scheduler (spec §5.6). What really happened:
   * - a live lane: the decline is recorded ("declined");
   * - a held lane: the yes is withdrawn, the hold released like a rejection, waves resume ("hold_withdrawn");
   * - a booked lane: nothing is undone; a `scheduler.flag` event tells the scheduler ("already_booked");
   * - any other decided lane: nothing changes beyond a possible proposal ("noted").
   */
  async decline(i: { attemptId: string; reason: string | null; availabilityChange?: AvailabilityChange }): Promise<DeclineResult> {
    const a = this.attempt(i.attemptId);
    const out = await this.transact(a.campaignId, (tx): DeclineResult => {
      const lane = this.lane(tx.board, i.attemptId);
      const laneState = lane?.state ?? null;
      const firstName = this.firstName(a.caregiverId);
      let result: DeclineResult["result"];
      if (lane?.state === "won") {
        const text = `${firstName} says they can't make the shift they were booked for; ${this.repo.schedulerName(tx.row.sandboxId)} needs to follow up.`;
        if (!tx.board.flags.some((f) => f.text === text)) tx.emit({ type: "scheduler.flag", attemptId: i.attemptId, caregiverId: a.caregiverId, text });
        result = "already_booked";
      } else if (lane?.state === "held" && tx.row.heldFor === a.caregiverId) {
        // Withdraws the yes: the same release a scheduler's "no" does, so approve and the on-timeout "book" timer find nothing to book.
        const r = releaseHold(this.d.db, { campaignId: a.campaignId });
        if (r.released) tx.emit({ type: "campaign.hold_released", caregiverId: a.caregiverId, firstName, reason: `${firstName} changed their mind` });
        tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "declined", reason: i.reason });
        this.d.db.prepare("UPDATE attempts SET status = 'declined', decline_reason = ? WHERE id = ?").run(i.reason, i.attemptId);
        result = "hold_withdrawn";
      } else if (!lane || LIVE_LANE_STATES.includes(lane.state) || (lane.state === "partial" && !isTerminalStatus(tx.row.status))) {
        this.withdrawOffer(a);
        tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "declined", reason: i.reason });
        this.d.db.prepare("UPDATE attempts SET status = 'declined', decline_reason = ? WHERE id = ?").run(i.reason, i.attemptId);
        result = "declined";
      } else {
        result = "noted";
      }
      const recorded = result === "declined" || result === "hold_withdrawn";
      if (!i.availabilityChange) return { result, recorded, laneState, proposalId: null };
      // The proposal is independent of the decline: it is kept for a decided lane, and a bad payload never undoes the decline.
      try {
        const p = proposalFromDecline({ id: `r_${a.caregiverId}_${randomUUID().slice(0, 8)}`, caregiverId: a.caregiverId, firstName, change: i.availabilityChange });
        const proposalId = this.proposals.create({ sandboxId: tx.row.sandboxId, source: "decline", rule: p.rule, sentence: p.sentence, caregiverId: a.caregiverId, campaignId: a.campaignId, now: tx.now });
        tx.emit({ type: "rule.proposed", proposalId, caregiverId: a.caregiverId, firstName, sentence: p.sentence });
        return { result, recorded, laneState, proposalId };
      } catch (err) {
        this.onError(err, "decline");
        return { result, recorded, laneState, proposalId: null };
      }
    });
    await this.followUp(a.campaignId);
    return out;
  }

  /**
   * The candidate can do part of the shift. If it and someone else's open offer cover the shift, both are booked (`booked`: this
   * person's hours); if other hours would close the gap, `needed` says which, to ask while they are on the line. New hours on
   * the same call replace the earlier ones. Whatever is left when nobody else can be called goes to the scheduler.
   */
  async partial(i: { attemptId: string; startAt: string; endAt: string }): Promise<PartialResult> {
    const a = this.attempt(i.attemptId);
    const out = await this.transact(a.campaignId, (tx): PartialResult => {
      const shift = tx.board.shift;
      const s = Date.parse(i.startAt);
      const e = Date.parse(i.endAt);
      const lane = this.lane(tx.board, i.attemptId);
      const open = !lane || LIVE_LANE_STATES.includes(lane.state) || (lane.state === "partial" && !lane.endedAt);
      if (!shift || isTerminalStatus(tx.row.status) || !open) return { ok: false, error: "not_open" };
      if (!(s < e) || s < Date.parse(shift.startAt) || e > Date.parse(shift.endAt)) return { ok: false, error: "outside_shift" };
      if (s === Date.parse(shift.startAt) && e === Date.parse(shift.endAt)) return { ok: false, error: "whole_shift" };
      const offerId = `po_${randomUUID()}`;
      const mine = { startAt: new Date(s).toISOString(), endAt: new Date(e).toISOString() };
      this.withdrawOffer(a);
      this.d.db.prepare("INSERT INTO partial_offers (id, campaign_id, caregiver_id, start_at, end_at, status) VALUES (?, ?, ?, ?, ?, 'open')")
        .run(offerId, a.campaignId, a.caregiverId, mine.startAt, mine.endAt);
      this.d.db.prepare("UPDATE attempts SET status = 'partial' WHERE id = ?").run(i.attemptId);
      tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "partial", reason: `${hhmm(new Date(mine.startAt), this.d.tz)}–${hhmm(new Date(mine.endAt), this.d.tz)}` });
      tx.emit({ type: "offer.partial", attemptId: i.attemptId, offerId, caregiverId: a.caregiverId, firstName: this.firstName(a.caregiverId), ...mine });

      const auto = this.policies(tx.row).approval.mode === "auto";
      const others = tx.board.partialOffers.filter((o) => o.status === "open" && o.caregiverId !== a.caregiverId);
      const split = splitWith(shift, mine, others);
      if (split?.kind === "covers") {
        const parts = [
          { caregiverId: split.other.caregiverId, attemptId: split.other.attemptId, startAt: split.other.startAt, endAt: split.other.endAt },
          { caregiverId: a.caregiverId, attemptId: i.attemptId, ...split.mine },
        ].map((p) => ({ ...p, firstName: this.firstName(p.caregiverId) })).sort((x, y) => Date.parse(x.startAt) - Date.parse(y.startAt));
        const booked = bookSplit(this.d.db, { campaignId: a.campaignId, parts, now: tx.now, tz: this.d.tz });
        if (booked) {
          this.filled(tx, { caregiverId: parts[0]!.caregiverId, attemptId: parts[0]!.attemptId, bookingId: booked.bookingId, via: "auto", parts, onTheLine: a.caregiverId });
          return { ok: true, offerId, auto, booked: split.mine, needed: null };
        }
      }
      return { ok: true, offerId, auto, booked: null, needed: split?.kind === "gap" ? split.needed : null };
    });
    await this.followUp(a.campaignId);
    return out;
  }

  /** New hours, a "no" or an opt-out: the hours offered earlier no longer stand, so they can never be booked. */
  private withdrawOffer(a: { campaignId: string; caregiverId: string }): void {
    this.d.db.prepare("UPDATE partial_offers SET status = 'superseded' WHERE campaign_id = ? AND caregiver_id = ? AND status = 'open'").run(a.campaignId, a.caregiverId);
  }

  /** "Stop calling me about shifts": takes effect at once (spec §5.6 exception) and is recorded as an applied rule. */
  async optOut(i: { attemptId: string }): Promise<void> {
    const a = this.attempt(i.attemptId);
    await this.transact(a.campaignId, (tx) => {
      const firstName = this.firstName(a.caregiverId);
      const { rule, sentence } = optOutRule({ caregiverId: a.caregiverId, firstName });
      const optedIn = (this.d.db.prepare("SELECT calls_opt_in FROM caregivers WHERE id = ?").get(a.caregiverId) as { calls_opt_in: number } | undefined)?.calls_opt_in;
      if (optedIn === 0 && this.rules.ruleSet(tx.row.sandboxId).rules.some((r) => r.id === rule.id)) return; // a retry: already recorded
      this.d.db.prepare("UPDATE caregivers SET calls_opt_in = 0, opted_out_at = ? WHERE id = ?").run(tx.now.toISOString(), a.caregiverId);
      const version = this.rules.change({ sandboxId: tx.row.sandboxId, upsert: [rule], author: "caregiver", note: sentence, now: tx.now });
      this.proposals.recordApplied({ sandboxId: tx.row.sandboxId, source: "opt_out", rule, sentence, caregiverId: a.caregiverId, campaignId: a.campaignId, version, now: tx.now });
      const lane = this.lane(tx.board, i.attemptId);
      if (!lane || LIVE_LANE_STATES.includes(lane.state) || (lane.state === "partial" && !isTerminalStatus(tx.row.status))) {
        this.withdrawOffer(a);
        tx.emit({ type: "attempt.outcome", attemptId: i.attemptId, outcome: "opted_out", reason: null });
        this.d.db.prepare("UPDATE attempts SET status = 'opted_out' WHERE id = ?").run(i.attemptId);
      }
      tx.emit({ type: "caregiver.opted_out", caregiverId: a.caregiverId, firstName });
    });
    await this.followUp(a.campaignId);
    // An opt-out is a rule change: a hold for the same caregiver on another campaign is re-checked too (R4).
    const sandboxId = this.row(a.campaignId)?.sandboxId;
    if (sandboxId) await this.rulesChanged(sandboxId);
  }

  /** The scheduler approves the held caregiver. With `expectedCaregiverId`, only that person: another or no hold refuses (hold_changed / no_hold). */
  async approve(i: { campaignId: string }): Promise<ApproveOutcome>;
  async approve(i: { campaignId: string; expectedCaregiverId: string }): Promise<ApproveOutcome | { kind: "hold_changed" }>;
  async approve(i: { campaignId: string; expectedCaregiverId?: string }): Promise<ApproveOutcome | { kind: "hold_changed" }> {
    return this.resolveHold(i.campaignId, "approval", i.expectedCaregiverId);
  }

  /** The scheduler says no to the held caregiver; waves resume (ruling R7). */
  async reject(i: { campaignId: string; reason: string }): Promise<{ released: boolean }> {
    const out = await this.transact(i.campaignId, (tx) => {
      const r = releaseHold(this.d.db, { campaignId: i.campaignId });
      if (r.released && r.caregiverId) this.holdReleased(tx, r.caregiverId, i.reason);
      return { released: r.released };
    });
    await this.followUp(i.campaignId);
    return out;
  }

  /** The sandbox's rules or roster changed (R4): every held campaign there re-checks its held caregiver now. */
  async rulesChanged(sandboxId: string): Promise<void> {
    const ids = this.d.db.prepare(`SELECT id FROM campaigns WHERE sandbox_id = ? AND held_for IS NOT NULL AND status IN ${ACTIVE_SQL}`)
      .all(sandboxId) as { id: string }[];
    for (const { id } of ids) await this.followUp(id);
  }

  private async holdTimedOut(campaignId: string): Promise<void> {
    const row = this.row(campaignId);
    if (!row?.heldFor || !row.heldUntil || this.d.clock.now().getTime() < Date.parse(row.heldUntil)) return;
    if (holdOnTimeout(this.d.db, { campaignId, now: this.d.clock.now(), tz: this.d.tz }) !== "book") return;
    await this.resolveHold(campaignId, "timeout");
  }

  private async resolveHold(campaignId: string, via: FilledVia, expectedCaregiverId?: string): Promise<ApproveOutcome | { kind: "hold_changed" }> {
    const out = await this.transact(campaignId, (tx): ApproveOutcome | { kind: "hold_changed" } => {
      if (expectedCaregiverId !== undefined) {
        const held = this.row(campaignId)?.heldFor ?? null;
        if (held === null) return { kind: "no_hold" };
        if (held !== expectedCaregiverId) return { kind: "hold_changed" };
      }
      return this.settleHold(tx, via);
    });
    await this.followUp(campaignId);
    return out;
  }

  /** Books the held caregiver (approval or timeout), or releases the hold with its reason when they can't be booked. */
  private settleHold(tx: Tx, via: FilledVia): ApproveOutcome {
    const res = approveHold(this.d.db, { campaignId: tx.row.id, now: tx.now, tz: this.d.tz });
    if (res.kind === "won") {
      if (!res.alreadyBooked && res.caregiverId) {
        this.filled(tx, { caregiverId: res.caregiverId, attemptId: tx.board.pending?.attemptId ?? null, bookingId: res.bookingId, via });
      }
    } else if (res.caregiverId && (res.kind === "ineligible" || res.kind === "lost" || res.kind === "closed")) {
      // approveHold released (or cleared) the hold: the events must say so, or the fold keeps showing it held.
      const reason = res.kind === "ineligible" ? res.reasons.join("; ") : res.kind === "lost" ? "someone else was booked first" : "the call-out was withdrawn";
      this.holdReleased(tx, res.caregiverId, reason);
    }
    const { caregiverId: _drop, ...rest } = res;
    return rest as ApproveOutcome;
  }

  /**
   * A hold's timeout is capped at the shift's start (owner, 2026-12-12), so at the start a hold that books on timeout is
   * due as well: it is settled first, and the shift closes unfilled only if that booked nobody. Returns the fresh state.
   */
  private settleDueHold(tx: Tx): Tx {
    const { row, now } = tx;
    if (!row.heldFor || !row.heldUntil || now.getTime() < Date.parse(row.heldUntil)) return tx;
    // Only right at the hold's end: after an outage the shift may be under way or over, and a late booking would tell
    // the caregiver, the family and the caller about a shift that is already past (review 2). It then closes unfilled.
    if (now.getTime() > Date.parse(row.heldUntil) + SETTLE_GRACE_MS) return tx;
    if (holdOnTimeout(this.d.db, { campaignId: row.id, now, tz: this.d.tz }) !== "book") return tx;
    this.settleHold(tx, "timeout");
    return { ...tx, row: this.row(row.id)!, board: this.board(row.id) };
  }

  /**
   * Booked: tell the caller, plan the replacement call (after a hold: spec §2.2 "notifying"), the family call and the
   * callback (spec §5.5). An auto booking needs no replacement call: that caregiver heard "booked" on the line.
   * Lanes are wrapped up by decide().
   */
  private filled(tx: Tx, i: { caregiverId: string; attemptId: string | null; bookingId: string; via: FilledVia;
    /** A split shift, in time order, and the one of them who hears it on the line now: the other gets a call. */
    parts?: ShiftPart[]; onTheLine?: string }): void {
    const winner = this.firstName(i.caregiverId);
    tx.emit({ type: "shift.filled", caregiverId: i.caregiverId, firstName: winner, attemptId: i.attemptId, bookingId: i.bookingId, via: i.via, ...(i.parts ? { parts: i.parts } : {}) });
    // Partial offers are no longer needed; shift.filled marks them superseded on the Board too (minor 9).
    this.d.db.prepare("UPDATE partial_offers SET status = 'superseded' WHERE campaign_id = ? AND status = 'open'").run(tx.row.id);
    const shift = tx.board.shift!;
    const time = spokenTime(shift.startAt, this.d.tz);
    const day = dayWord(shift.startAt, tx.now, this.d.tz);
    const said = (iso: string) => spokenTime(iso, this.d.tz);
    const [one, two] = i.parts ?? [];
    const split = one && two ? { first: one.firstName, from: said(one.startAt), handover: said(two.startAt), second: two.firstName, until: said(two.endAt) } : null;
    tx.emit({ type: "callout.update", text: split ? lines.coveringSplit(split, shift.clientName) : lines.covering(winner, shift.clientName, time) });
    for (const p of i.parts ?? []) {
      if (p.caregiverId === i.onTheLine) continue;
      tx.emit({ type: "followup.planned", kind: "replacement", to: p.firstName, toId: p.caregiverId, line: lines.partBooked(p.firstName, shift.clientName, day, said(p.startAt), said(p.endAt)) });
    }
    if (i.via !== "auto") {
      const line = lines.replacement(winner, this.repo.schedulerName(tx.row.sandboxId), shift.clientName, day, time, i.via);
      tx.emit({ type: "followup.planned", kind: "replacement", to: winner, toId: i.caregiverId, line });
    }
    const policies = this.policies(tx.row);
    if (policies.family.enabled && policies.family.contactId) {
      const contact = this.d.db.prepare("SELECT name FROM client_contacts WHERE id = ? AND client_id = ?").get(policies.family.contactId, shift.clientId) as { name: string } | undefined;
      if (contact) {
        const callout = this.firstName(tx.row.calloutCaregiverId);
        const line = split ? lines.familySplit(callout, split, shift.clientName, day) : lines.family(callout, winner, shift.clientName, day, time);
        tx.emit({ type: "followup.planned", kind: "family", to: contact.name, toId: policies.family.contactId, line });
      }
    }
    if (tx.row.followupPreference === "callback") {
      tx.emit({ type: "followup.planned", kind: "callback", to: this.firstName(tx.row.calloutCaregiverId), toId: tx.row.calloutCaregiverId, line: split ? lines.callbackSplit(split, shift.clientName) : lines.callback(winner, shift.clientName, time) });
    }
  }

  /** A hold ended (any reason but the caregiver's own withdrawal): the Board shows it and the held caregiver gets a call. */
  private holdReleased(tx: Tx, caregiverId: string, reason: string): void {
    tx.emit({ type: "campaign.hold_released", caregiverId, firstName: this.firstName(caregiverId), reason });
    this.planHoldEnded(tx, caregiverId);
  }

  /** "I'll confirm with Dana and call you right back" was a promise: keep it when the hold ends without a booking (I3). */
  private planHoldEnded(tx: Tx, caregiverId: string): void {
    const who = this.firstName(caregiverId);
    tx.emit({ type: "followup.planned", kind: "hold_released", to: who, toId: caregiverId, line: lines.holdEnded(who, tx.board.shift?.clientName ?? "the client") });
  }

  /**
   * Filled or held: ringing legs are cancelled and undecided connected lanes are told the shift is no longer open
   * (rulings R7, R13). Closed: everyone still on the line is wrapped up. Each lane is wrapped once per coordinator.
   */
  private wrapUpLanes(tx: Tx, reason: WrapReason): void {
    const over = reason === "closed" || reason === "stopped";
    for (const l of tx.board.lanes) {
      if (l.endedAt || this.wrapped.has(l.attemptId)) continue;
      // Decided lanes (the winner, the held caregiver, a decline) finish their own conversation unless the campaign closed.
      if (!over && !LIVE_LANE_STATES.includes(l.state)) continue;
      this.wrapped.add(l.attemptId);
      this.wrapReasons.set(l.attemptId, reason);
      if (l.state === "talking" && !over) {
        tx.emit({ type: "attempt.outcome", attemptId: l.attemptId, outcome: "lost_race", reason: reason === "filled" ? LOST_RACE_REASON.filledWhileTalking : LOST_RACE_REASON.held });
      }
      // Any attached conversation says the closing line, not only a "talking" one: a relay that connected before the
      // AMD verdict is still dialing/ringing but already has a caller on the line.
      const conv = this.lanes.get(l.attemptId);
      tx.effect(conv ? () => conv.wrapUp(reason) : () => this.hangUpLane(l.attemptId));
    }
  }

  // ── Plumbing ──────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * One decision: reads the row and the fold, writes state and events in one transaction. Its effects (dials, hang-ups,
   * wrap-ups) start after the commit, all at once, and run detached: the caller's answer depends only on what was
   * committed, never on how long a phone leg or a closing line takes. Their errors go to onError; `idle` awaits them.
   */
  private async transact<T>(campaignId: string, fn: (tx: Tx) => T): Promise<T> {
    return (await this.transactTracked(campaignId, fn)).result;
  }

  /** `transact`, also returning the effects this one decision launched (start() waits for exactly these). */
  private async transactTracked<T>(campaignId: string, fn: (tx: Tx) => T): Promise<{ result: T; launched: Promise<void>[] }> {
    const effects: (() => void | Promise<void>)[] = [];
    const result = this.d.events.commit((emitRaw) => {
      const row = this.row(campaignId);
      if (!row) throw new Error(`campaign ${campaignId} not found`);
      const now = this.d.clock.now();
      const at = now.toISOString();
      return fn({
        emit: (body) => { emitRaw({ sandboxId: row.sandboxId, campaignId, at, ...body } as NewEvent); },
        effect: (f) => effects.push(f),
        now, row, board: this.board(campaignId),
      });
    });
    const launched = effects.map((f) => this.launch(campaignId, f));
    this.syncTimers(campaignId);
    return { result, launched };
  }

  private launch(campaignId: string, f: () => void | Promise<void>): Promise<void> {
    let set = this.inflight.get(campaignId);
    if (!set) this.inflight.set(campaignId, (set = new Set()));
    const own = set;
    const p: Promise<void> = (async () => { await f(); })()
      .catch((err: unknown) => this.onError(err, "effect"))
      .finally(() => {
        own.delete(p);
        if (own.size === 0 && this.inflight.get(campaignId) === own) this.inflight.delete(campaignId);
      });
    own.add(p);
    return p;
  }

  /** After a committed outcome: decide what happens next. A failure there is logged; it never undoes or hides the outcome. */
  private async followUp(campaignId: string): Promise<void> {
    try {
      await this.advance(campaignId);
    } catch (err) {
      this.onError(err, "advance");
    }
  }

  /** A part offer is still being talked about until that call ends: they may yet take the hours that are missing. */
  private undecided(l: Lane): boolean {
    return !l.endedAt && (LIVE_LANE_STATES.includes(l.state) || l.state === "partial");
  }

  private lane(board: BoardState, attemptId: string): Lane | undefined {
    return board.lanes.find((l) => l.attemptId === attemptId);
  }

  private row(campaignId: string): CampaignRow | null {
    const r = this.d.db.prepare("SELECT * FROM campaigns WHERE id = ?").get(campaignId) as Row | undefined;
    if (!r) return null;
    return {
      id: String(r.id), sandboxId: String(r.sandbox_id), shiftId: String(r.shift_id), calloutCaregiverId: String(r.callout_caregiver_id),
      reasonCategory: r.reason_category as ReasonCategory, status: r.status as CampaignStatus,
      rulesVersion: r.rules_version === null ? null : Number(r.rules_version),
      heldFor: (r.held_for as string | null) ?? null,
      heldUntil: (r.held_until as string | null) ?? null,
      followupPreference: (r.followup_preference as CampaignRow["followupPreference"]) ?? null,
    };
  }

  private attemptStatus(attemptId: string): string | null {
    return (this.d.db.prepare("SELECT status FROM attempts WHERE id = ?").get(attemptId) as { status: string } | undefined)?.status ?? null;
  }

  private campaignOf(attemptId: string): string | null {
    const r = this.d.db.prepare("SELECT campaign_id FROM attempts WHERE id = ?").get(attemptId) as { campaign_id: string } | undefined;
    return r?.campaign_id ?? null;
  }

  private attempt(attemptId: string): { campaignId: string; caregiverId: string } {
    const r = this.d.db.prepare("SELECT campaign_id, caregiver_id FROM attempts WHERE id = ?").get(attemptId) as { campaign_id: string; caregiver_id: string } | undefined;
    if (!r) throw new Error(`attempt ${attemptId} not found`);
    return { campaignId: r.campaign_id, caregiverId: r.caregiver_id };
  }

  private policies(row: CampaignRow): Policies {
    const ruleSet = this.rules.ruleSet(row.sandboxId, row.rulesVersion ?? undefined);
    const clientId = (this.d.db.prepare("SELECT client_id FROM shifts WHERE id = ?").get(row.shiftId) as { client_id: string }).client_id;
    return resolvePolicies(ruleSet.rules, clientId);
  }

  private firstName(caregiverId: string): string {
    return (this.d.db.prepare("SELECT first_name FROM caregivers WHERE id = ?").get(caregiverId) as { first_name: string } | undefined)?.first_name ?? "Someone";
  }
}
