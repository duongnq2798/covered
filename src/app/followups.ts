import type { Config } from "../config.js";
import type { Clock } from "../coordination/clock.js";
import type { EventStore } from "../coordination/events.js";
import type { Db } from "../domain/db.js";
import type { Repo } from "../domain/repo.js";
import { openingGreeting } from "../conversation/lane-lines.js";
import { callbackNewsVi, followupNews, followupVoicemail } from "../llm/prompts/followup.js";
import { schedulerNews, schedulerNothingLine, schedulerVoicemail } from "../llm/prompts/scheduler.js";
import type { MiniLog } from "../relay/session.js";
import { callLang, voiceFor } from "../relay/voices.js";
import { isTerminal, type BoardState } from "../shared/board-reducer.js";
import type { CampaignEvent, FollowupKind } from "../shared/events.js";
import type { DialEndResult } from "../telephony/dialer.js";
import type { FollowupCallInfo } from "../telephony/outbound.js";
import { sayTwiml } from "../telephony/twiml.js";
import { followupKey, type TwilioDialer } from "../telephony/twilio-dialer.js";

export type FollowupDialer = Pick<TwilioDialer, "placeFollowup" | "leaveMessage" | "setFollowupHandlers">;
type RowKind = FollowupKind | "scheduler";
export interface FollowupRow {
  eventId: number; sandboxId: string; campaignId: string; kind: RowKind; toId: string | null; toName: string; line: string;
  status: "planned" | "dialing" | "done" | "no_answer" | "skipped" | "expired" | "failed"; createdAt: string;
}

/**
 * Turns planned follow-ups into calls, each exactly once (spec §2.6). The row is keyed by the planning event's id, so
 * replays and recovery insert nothing new. Follow-ups are never blocked by the spend gate (ruling): they tell people
 * what was already decided. Opted-out caregivers are not called for replacement or hold-released news.
 */
export class FollowupDispatcher {
  private unsubscribe: (() => void) | null = null;
  private readonly retries = new Map<number, number>();
  /** Follow-ups that reached a machine: a completed call is then no_answer, not done. */
  private readonly voicemail = new Set<number>();
  private readonly timers = new Set<{ cancel(): void }>();
  /** AMD verdicts per follow-up leg. The relay usually connects first, so the kit waits on this before listening. */
  private readonly verdicts = new Map<number, "human" | "machine">();
  private readonly waiters = new Map<number, Set<(v: "human" | "machine") => void>>();
  /** The scheduler opening of each live leg, computed once: the TwiML route and the relay session see the same words. */
  private readonly schedulerOpenings = new Map<number, FollowupCallInfo>();

  constructor(private readonly d: {
    db: Db; repo: Repo; events: EventStore; dialer: FollowupDialer; config: Config; clock: Clock; log: MiniLog;
    retryMs?: number; maxRetries?: number; maxAgeMs?: number;
    /** The campaign's board right now: the scheduler's opening is computed from it when the call connects. */
    boardOf?: (campaignId: string) => BoardState;
    /** Sandboxes that get no follow-up call at all: a Try it run's never reaches the carrier (spec 2026-12-12 §3.4). */
    skipSandbox?: (sandboxId: string) => boolean;
  }) {
    d.dialer.setFollowupHandlers({ answered: (id, by) => this.answered(id, by), ended: (id, result) => this.ended(id, result) });
  }

  start(): void {
    this.unsubscribe ??= this.d.events.subscribe((e) => { void this.consider(e).catch((err) => this.d.log.error({ err }, "follow-up failed")); });
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const t of this.timers) t.cancel();
    this.timers.clear();
  }

  /** After a restart: owed calls younger than maxAge are placed (once); older ones expire. Planning events are rescanned too. */
  async recover(): Promise<void> {
    const now = this.d.clock.now().getTime();
    const cutoff = new Date(now - (this.d.maxAgeMs ?? 30 * 60_000)).toISOString();
    this.d.db.prepare("UPDATE followups SET status = 'expired', updated_at = ? WHERE status IN ('planned','dialing') AND created_at < ?")
      .run(new Date(now).toISOString(), cutoff);
    const recent = this.d.db.prepare("SELECT id FROM events WHERE type IN ('followup.planned','campaign.pending_approval','campaign.partial_pending','campaign.escalated') AND at >= ? ORDER BY id").all(cutoff) as { id: number }[];
    for (const { id } of recent) {
      const e = this.d.events.byId(id);
      if (e) await this.consider(e);
    }
    const owed = this.d.db.prepare("SELECT event_id FROM followups WHERE status = 'planned' ORDER BY event_id").all() as { event_id: number }[];
    for (const r of owed) await this.place(r.event_id);
  }

  async consider(e: CampaignEvent): Promise<void> {
    if (this.d.skipSandbox?.(e.sandboxId)) return;
    const wantsScheduler = e.type === "campaign.pending_approval" || e.type === "campaign.partial_pending"
      || (e.type === "campaign.escalated" && e.reason !== "request");
    if (wantsScheduler) {
      const s = this.d.db.prepare("SELECT id, first_name FROM caregivers WHERE sandbox_id = ? AND kind = 'scheduler' ORDER BY id LIMIT 1").get(e.sandboxId) as { id: string; first_name: string } | undefined;
      if (!s) return;
      const at = this.d.clock.now().toISOString();
      // A scheduler call that found nothing to do (skipped) frees the slot for a later, real trigger.
      this.d.db.prepare("DELETE FROM followups WHERE campaign_id = ? AND kind = 'scheduler' AND status = 'skipped' AND event_id < ?").run(e.campaignId, e.id);
      // INSERT OR IGNORE: the unique index allows one scheduler call per campaign, whichever event comes first.
      const ins = this.d.db.prepare(`INSERT OR IGNORE INTO followups (event_id, sandbox_id, campaign_id, kind, to_id, to_name, line, status, created_at, updated_at)
        VALUES (?, ?, ?, 'scheduler', ?, ?, ?, 'planned', ?, ?)`).run(e.id, e.sandboxId, e.campaignId, s.id, s.first_name, e.type, e.at, at);
      if (Number(ins.changes) === 1) await this.place(e.id);
      return;
    }
    if (e.type !== "followup.planned") return;
    const at = this.d.clock.now().toISOString();
    const ins = this.d.db.prepare(`INSERT OR IGNORE INTO followups (event_id, sandbox_id, campaign_id, kind, to_id, to_name, line, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)`).run(e.id, e.sandboxId, e.campaignId, e.kind, e.toId ?? null, e.to, e.line, e.at, at);
    if (Number(ins.changes) !== 1) return;
    if (e.kind !== "family" && e.toId && this.optedOut(e.sandboxId, e.toId, e.kind === "callback" ? e.at : undefined)) {
      this.setStatus(e.id, "skipped");
      this.d.log.info({ followupId: e.id, kind: e.kind }, "follow-up skipped: caregiver opted out");
      return;
    }
    await this.place(e.id);
  }

  /**
   * Opted out of calls. For a callback the person asked for (`requestedAt`), the later wish wins: only an opt-out at or
   * after the request counts. Replacement and hold-released news are not the person's request, so any opt-out counts.
   */
  private optedOut(sandboxId: string, caregiverId: string, requestedAt?: string): boolean {
    const r = this.d.db.prepare("SELECT calls_opt_in, opted_out_at FROM caregivers WHERE id = ? AND sandbox_id = ?").get(caregiverId, sandboxId) as { calls_opt_in: number; opted_out_at: string | null } | undefined;
    if (!r) return true;
    if (requestedAt !== undefined && r.opted_out_at !== null) return Date.parse(r.opted_out_at) >= Date.parse(requestedAt);
    return r.calls_opt_in === 0 || r.opted_out_at !== null;
  }

  private onCall(sandboxId: string, personId: string): boolean {
    return this.d.db.prepare("SELECT 1 FROM calls WHERE sandbox_id = ? AND person_id = ? AND ended_at IS NULL LIMIT 1").get(sandboxId, personId) !== undefined;
  }

  private phoneOf(row: FollowupRow): string | null {
    if (!row.toId) return null;
    const sql = row.kind === "family"
      ? "SELECT cc.phone AS phone FROM client_contacts cc JOIN clients c ON c.id = cc.client_id WHERE cc.id = ? AND c.sandbox_id = ?"
      : "SELECT phone FROM caregivers WHERE id = ? AND sandbox_id = ?";
    return (this.d.db.prepare(sql).get(row.toId, row.sandboxId) as { phone: string } | undefined)?.phone ?? null;
  }

  private async place(followupId: number): Promise<void> {
    const row = this.row(followupId);
    if (!row || row.status !== "planned") return;
    if (this.d.skipSandbox?.(row.sandboxId)) { this.setStatus(followupId, "skipped"); return; }
    // Consent is re-checked before every dial: a cap retry or a recovery re-dial may come long after planning.
    if (row.kind !== "family" && row.toId && this.optedOut(row.sandboxId, row.toId, row.kind === "callback" ? row.createdAt : undefined)) {
      this.setStatus(followupId, "skipped");
      this.d.log.info({ followupId, kind: row.kind }, "follow-up skipped: caregiver opted out");
      return;
    }
    // A restart can find a scheduler call still owed for a campaign that has since ended (filled, closed): nobody is needed.
    if (row.kind === "scheduler" && this.d.boardOf && isTerminal(this.d.boardOf(row.campaignId).status)) {
      this.setStatus(followupId, "skipped");
      this.d.log.info({ followupId }, "scheduler call skipped: the campaign already ended");
      return;
    }
    // Never ring someone who is still on a call with Covered (live run 2026-12-17: Lan's callback rang during her call-out
    // and went unanswered). The callback waits for that call to end, checked every 2 s, for at most 15 minutes.
    if (row.kind === "callback" && row.toId && this.onCall(row.sandboxId, row.toId)
      && this.d.clock.now().getTime() - Date.parse(row.createdAt) < 15 * 60_000) {
      const t = this.d.clock.setTimer(new Date(this.d.clock.now().getTime() + 2000), () => { this.timers.delete(t); void this.place(followupId); });
      this.timers.add(t);
      return;
    }
    const to = this.phoneOf(row);
    if (!to) { this.setStatus(followupId, "failed"); return; }
    this.setStatus(followupId, "dialing");
    const r = await this.d.dialer.placeFollowup({ followupId, sandboxId: row.sandboxId, campaignId: row.campaignId, to });
    if (r.ok) {
      this.d.db.prepare("UPDATE followups SET call_sid = ? WHERE event_id = ?").run(r.callSid, followupId);
      return;
    }
    const n = (this.retries.get(followupId) ?? 0) + 1;
    this.retries.set(followupId, n);
    if (r.error === "cap" && n <= (this.d.maxRetries ?? 6)) {
      this.setStatus(followupId, "planned");
      const t = this.d.clock.setTimer(new Date(this.d.clock.now().getTime() + (this.d.retryMs ?? 5000)), () => { this.timers.delete(t); void this.place(followupId); });
      this.timers.add(t);
      return;
    }
    this.setStatus(followupId, "failed");
  }

  async answered(followupId: number, by: "human" | "machine"): Promise<void> {
    const row = this.row(followupId);
    if (!row) return;
    this.settleVerdict(followupId, by);
    // Only a call still owed leaves a voicemail: one that connected with nothing to say has already said its polite line.
    if (by === "machine" && row.status === "dialing") {
      // Non-identifying on a voicemail: no client, caregiver or shift details, for the scheduler too.
      const line = row.kind === "scheduler"
        ? schedulerVoicemail(row.toName, this.d.config.AGENCY_NAME)
        : followupVoicemail(this.d.config.AGENCY_NAME);
      this.voicemail.add(followupId);
      await this.d.dialer.leaveMessage(followupKey(followupId), sayTwiml(line, voiceFor("followup", this.d.config)));
    }
  }

  ended(followupId: number, result: DialEndResult): void {
    const row = this.row(followupId);
    if (!row || row.status !== "dialing") return;
    this.setStatus(followupId, result === "completed" && !this.voicemail.has(followupId) ? "done" : result === "failed" ? "failed" : "no_answer");
    this.voicemail.delete(followupId);
    this.schedulerOpenings.delete(followupId);
    this.verdicts.delete(followupId);
    this.settleVerdict(followupId, "machine"); // nobody is on a finished leg; a waiting session hears nothing more
    this.verdicts.delete(followupId);
  }

  verdictKnown(followupId: number): boolean { return this.verdicts.has(followupId); }

  /** Resolves with the AMD verdict once known; no verdict by `fallbackMs` counts as human (AMD's own 35 s fallback). */
  whenVerdict(followupId: number, fallbackMs = 35_000): Promise<"human" | "machine"> {
    const known = this.verdicts.get(followupId);
    if (known) return Promise.resolve(known);
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.settleVerdict(followupId, "human"), fallbackMs);
      timer.unref();
      const set = this.waiters.get(followupId) ?? new Set();
      set.add((v) => { clearTimeout(timer); resolve(v); });
      this.waiters.set(followupId, set);
    });
  }

  private settleVerdict(followupId: number, v: "human" | "machine"): void {
    if (!this.verdicts.has(followupId)) this.verdicts.set(followupId, v);
    const set = this.waiters.get(followupId);
    this.waiters.delete(followupId);
    for (const w of set ?? []) w(this.verdicts.get(followupId)!);
  }

  heard(followupId: number): void {
    if (this.verdicts.get(followupId) === "machine") return; // a voicemail greeting is not someone acknowledging
    const row = this.row(followupId);
    if (row?.status === "dialing") this.setStatus(followupId, "done");
  }

  /**
   * For the outbound TwiML route: what to say on this follow-up leg, or null if it is no longer owed. The greeting plays on
   * connect and names nobody; the news is said only once AMD says a person is there (ruling I2).
   */
  opening(followupId: number): FollowupCallInfo | null {
    const row = this.row(followupId);
    if (!row || row.status !== "dialing" || row.kind === "scheduler") return null;
    const vi = row.kind === "callback" ? this.callbackVi(row) : null;
    return {
      sandboxId: row.sandboxId, role: row.kind === "family" ? "family" : "followup", personId: row.kind === "family" ? null : row.toId,
      greeting: openingGreeting(this.d.config.AGENCY_NAME, vi ? "vi" : "en"),
      news: vi ?? followupNews({ kind: row.kind, toName: row.toName, line: row.line }),
      ...(vi ? { lang: "vi" as const } : {}),
    };
  }

  /**
   * The Vietnamese callback news, when the caller's saved language is Vietnamese; null otherwise (the call stays English).
   * Built from the filled campaign itself, since the planned line is English.
   */
  private callbackVi(row: FollowupRow): string | null {
    if (!row.toId || callLang(this.d.repo.getPerson(row.toId)?.preferredLanguage) !== "vi") return null;
    const r = this.d.db.prepare(`SELECT w.first_name AS winner, cl.display_name AS client, s.start_at AS startAt
      FROM campaigns c JOIN shifts s ON s.id = c.shift_id JOIN clients cl ON cl.id = s.client_id JOIN caregivers w ON w.id = c.filled_by
      WHERE c.id = ?`).get(row.campaignId) as { winner: string; client: string; startAt: string } | undefined;
    return r ? callbackNewsVi({ toName: row.toName, winner: r.winner, client: r.client, startAt: r.startAt, tz: this.d.config.AGENCY_TZ }) : null;
  }

  /**
   * The scheduler call's opening, from the board when the leg connects; null when the campaign no longer needs them (the
   * route then says one polite line). Computed once per leg (the TwiML route asks first, then the relay session): the session
   * says the very ask the route planned. The greeting names nobody; the ask is said only once AMD says a person is there.
   * The tools re-check the hold on every approval, so a board that changes after the opening still books nobody wrongly.
   */
  schedulerCall(followupId: number): FollowupCallInfo | null {
    const row = this.row(followupId);
    if (!row || row.kind !== "scheduler" || row.status !== "dialing" || !this.d.boardOf) return null;
    const known = this.schedulerOpenings.get(followupId);
    if (known) return known;
    const news = schedulerNews({ scheduler: row.toName, board: this.d.boardOf(row.campaignId), tz: this.d.config.AGENCY_TZ });
    if (!news) { this.setStatus(followupId, "skipped"); return null; }
    const info: FollowupCallInfo = { sandboxId: row.sandboxId, role: "scheduler", personId: row.toId, greeting: openingGreeting(this.d.config.AGENCY_NAME), news };
    this.schedulerOpenings.set(followupId, info);
    return info;
  }

  /**
   * For the outbound TwiML route: a scheduler call that was placed but found nothing to say when it connected (schedulerCall
   * returned null and skipped it, which keeps the one-per-campaign slot free) ends with one polite line, not a bare hang-up.
   */
  schedulerFarewell(followupId: number): string | null {
    const r = this.d.db.prepare("SELECT kind, status, call_sid FROM followups WHERE event_id = ?").get(followupId) as { kind: string; status: string; call_sid: string | null } | undefined;
    if (r?.kind !== "scheduler" || r.status !== "skipped" || r.call_sid === null) return null;
    return schedulerNothingLine(this.d.config.AGENCY_NAME);
  }

  hasReplacement(campaignId: string): boolean {
    return this.d.db.prepare("SELECT 1 FROM followups WHERE campaign_id = ? AND kind = 'replacement' AND status IN ('planned','dialing','done')").get(campaignId) !== undefined;
  }

  row(followupId: number): FollowupRow | null {
    const r = this.d.db.prepare("SELECT * FROM followups WHERE event_id = ?").get(followupId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      eventId: Number(r.event_id), sandboxId: String(r.sandbox_id), campaignId: String(r.campaign_id), kind: r.kind as RowKind,
      toId: (r.to_id as string | null) ?? null, toName: String(r.to_name), line: String(r.line), status: r.status as FollowupRow["status"], createdAt: String(r.created_at),
    };
  }

  private setStatus(followupId: number, status: FollowupRow["status"]): void {
    this.d.db.prepare("UPDATE followups SET status = ?, updated_at = ? WHERE event_id = ?").run(status, this.d.clock.now().toISOString(), followupId);
  }
}
