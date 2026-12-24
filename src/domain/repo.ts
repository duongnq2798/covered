import { randomUUID } from "node:crypto";
import { inTransaction, REAL_SID_GLOB, type Db } from "./db.js";
import {
  ACTIVE_CAMPAIGN_STATUSES, ACTIVE_STATUSES_SQL as ACTIVE_SQL, type CallRecord, type CalloutResult, type Campaign, type CampaignStatus,
  type CancelResult, type Person, type ReasonCategory, type Role, type SandboxKind, type ShiftStatus, type ShiftView, type TurnRecord,
} from "./types.js";

type Row = Record<string, unknown>;

function toPerson(r: Row): Person {
  return {
    id: String(r.id), sandboxId: String(r.sandbox_id), kind: r.kind as Person["kind"],
    firstName: String(r.first_name), phone: String(r.phone), preferredLanguage: String(r.preferred_language),
  };
}

function toCampaign(r: Row): Campaign {
  return {
    id: String(r.id), sandboxId: String(r.sandbox_id), shiftId: String(r.shift_id),
    calloutCaregiverId: String(r.callout_caregiver_id), reasonCategory: r.reason_category as ReasonCategory,
    handoverNote: (r.handover_note as string | null) ?? null, status: r.status as CampaignStatus,
    followupPreference: (r.followup_preference as Campaign["followupPreference"]) ?? null,
    createdAt: new Date(String(r.created_at)),
  };
}

export class Repo {
  constructor(private readonly db: Db) {}

  sandboxExists(id: string): boolean {
    return this.db.prepare("SELECT 1 FROM sandboxes WHERE id = ?").get(id) !== undefined;
  }

  /** Campaigns of a sandbox that have a campaign.created event (Plan 1's older ids are not campaigns of the Board), most recently active first. */
  recentCampaignIds(sandboxId: string, limit: number): string[] {
    const rows = this.db.prepare(`SELECT campaign_id, MAX(id) AS last FROM events
      WHERE sandbox_id = ? AND campaign_id IN (SELECT campaign_id FROM events WHERE sandbox_id = ? AND type = 'campaign.created') GROUP BY campaign_id ORDER BY last DESC LIMIT ?`).all(sandboxId, sandboxId, limit) as Row[];
    return rows.map((r) => String(r.campaign_id));
  }

  findPersonByPhone(sandboxId: string, phone: string): Person | null {
    const r = this.db.prepare("SELECT * FROM caregivers WHERE sandbox_id = ? AND phone = ? AND active = 1").get(sandboxId, phone) as Row | undefined;
    return r ? toPerson(r) : null;
  }

  getPerson(id: string): Person | null {
    const r = this.db.prepare("SELECT * FROM caregivers WHERE id = ?").get(id) as Row | undefined;
    return r ? toPerson(r) : null;
  }

  /** The on-call scheduler's first name ("Dana"). */
  schedulerName(sandboxId: string): string {
    const r = this.db.prepare("SELECT first_name FROM caregivers WHERE sandbox_id = ? AND kind = 'scheduler' ORDER BY id LIMIT 1").get(sandboxId) as { first_name: string } | undefined;
    return r?.first_name ?? "the scheduler";
  }

  /** Who an offer call is for, or null if the attempt does not exist in this sandbox. */
  attemptOwner(sandboxId: string, attemptId: string): string | null {
    const r = this.db.prepare("SELECT a.caregiver_id FROM attempts a JOIN campaigns k ON k.id = a.campaign_id WHERE a.id = ? AND k.sandbox_id = ?")
      .get(attemptId, sandboxId) as { caregiver_id: string } | undefined;
    return r?.caregiver_id ?? null;
  }

  /** The campaign an offer call belongs to, or null if the attempt does not exist in this sandbox. */
  attemptCampaign(sandboxId: string, attemptId: string): string | null {
    const r = this.db.prepare("SELECT a.campaign_id FROM attempts a JOIN campaigns k ON k.id = a.campaign_id WHERE a.id = ? AND k.sandbox_id = ?")
      .get(attemptId, sandboxId) as { campaign_id: string } | undefined;
    return r?.campaign_id ?? null;
  }

  /** The sandbox of the campaign an attempt belongs to, or null for an unknown attempt (for a leg whose id came from a signed URL). */
  sandboxOfAttempt(attemptId: string): string | null {
    const r = this.db.prepare("SELECT k.sandbox_id FROM attempts a JOIN campaigns k ON k.id = a.campaign_id WHERE a.id = ?").get(attemptId) as Row | undefined;
    return r ? String(r.sandbox_id) : null;
  }

  /** What the outbound-TwiML route and the candidate engine need about an offer call (spec §2.3), sandbox-scoped. */
  attemptForCall(sandboxId: string, attemptId: string): { attemptId: string; campaignId: string; caregiverId: string; firstName: string; status: string; rankReasons: string[]; reoffer: boolean } | null {
    const r = this.db.prepare(`SELECT a.id, a.campaign_id, a.caregiver_id, a.status, a.rank_reasons, a.reoffer, g.first_name
      FROM attempts a JOIN campaigns k ON k.id = a.campaign_id JOIN caregivers g ON g.id = a.caregiver_id
      WHERE a.id = ? AND k.sandbox_id = ?`).get(attemptId, sandboxId) as Row | undefined;
    if (!r) return null;
    return {
      attemptId: String(r.id), campaignId: String(r.campaign_id), caregiverId: String(r.caregiver_id), firstName: String(r.first_name),
      status: String(r.status), rankReasons: JSON.parse(String(r.rank_reasons)) as string[], reoffer: Number(r.reoffer) === 1,
    };
  }

  /**
   * What a caregiver may hear only after booking (spec §4.2 commitment 5): the full address and the care notes.
   * Null unless this attempt's caregiver is booked on the shift; the hours are their own part of a shared one.
   */
  bookingDetails(sandboxId: string, attemptId: string): { client: string; address: string; start_at: string; end_at: string; notes: string } | null {
    const r = this.db.prepare(`SELECT c.display_name, c.full_address, c.notes_pre_accept, c.notes_post_accept, COALESCE(p.start_at, s.start_at) AS start_at, COALESCE(p.end_at, s.end_at) AS end_at
      FROM attempts a JOIN campaigns k ON k.id = a.campaign_id JOIN shifts s ON s.id = k.shift_id JOIN clients c ON c.id = s.client_id
        LEFT JOIN shift_parts p ON p.campaign_id = k.id AND p.caregiver_id = a.caregiver_id
      WHERE a.id = ? AND (p.caregiver_id IS NOT NULL OR (k.filled_by = a.caregiver_id AND s.assignee_id = a.caregiver_id)) AND s.status = 'covered' AND k.sandbox_id = ?`).get(attemptId, sandboxId) as Row | undefined;
    if (!r) return null;
    return {
      client: String(r.display_name), address: String(r.full_address), start_at: String(r.start_at), end_at: String(r.end_at),
      notes: [r.notes_pre_accept, r.notes_post_accept].map(String).filter(Boolean).join(" "),
    };
  }

  upcomingShifts(personId: string, from: Date, hours: number): ShiftView[] {
    const until = new Date(from.getTime() + hours * 3_600_000).toISOString();
    const rows = this.db.prepare(`
      SELECT s.id, s.client_id, c.display_name, c.street, s.start_at, s.end_at, s.status, s.assignee_id,
        (SELECT k.id FROM campaigns k WHERE k.shift_id = s.id AND k.callout_caregiver_id = ? AND k.status IN ${ACTIVE_SQL}) AS active_campaign_id
      FROM shifts s JOIN clients c ON c.id = s.client_id
      WHERE (s.assignee_id = ? OR EXISTS (SELECT 1 FROM campaigns k2 WHERE k2.shift_id = s.id
               AND k2.callout_caregiver_id = ? AND k2.status IN ${ACTIVE_SQL}))
        AND s.end_at > ? AND s.start_at < ?
      ORDER BY s.start_at`).all(personId, personId, personId, from.toISOString(), until) as Row[];
    return rows.map((r) => ({
      id: String(r.id), clientId: String(r.client_id), clientName: String(r.display_name), street: String(r.street),
      startAt: new Date(String(r.start_at)), endAt: new Date(String(r.end_at)), status: r.status as ShiftStatus,
      assigneeId: (r.assignee_id as string | null) ?? null, activeCampaignId: (r.active_campaign_id as string | null) ?? null,
    }));
  }

  getCampaign(id: string): Campaign | null {
    const r = this.db.prepare("SELECT * FROM campaigns WHERE id = ?").get(id) as Row | undefined;
    return r ? toCampaign(r) : null;
  }

  createCallout(i: { sandboxId: string; shiftId: string; caregiverId: string; reason: ReasonCategory; note: string | null; now: Date }): CalloutResult {
    return inTransaction(this.db, () => {
      const shift = this.db.prepare("SELECT * FROM shifts WHERE id = ? AND sandbox_id = ?").get(i.shiftId, i.sandboxId) as Row | undefined;
      if (!shift) return { ok: false, error: "shift_not_found" } as const;
      const existing = this.db.prepare(
        `SELECT * FROM campaigns WHERE shift_id = ? AND callout_caregiver_id = ? AND status IN ${ACTIVE_SQL}`,
      ).get(i.shiftId, i.caregiverId) as Row | undefined;
      if (existing) return { ok: true, campaign: toCampaign(existing), alreadyExisted: true } as const;
      if (shift.assignee_id !== i.caregiverId) return { ok: false, error: "not_your_shift" } as const;
      if (new Date(String(shift.end_at)).getTime() <= i.now.getTime()) return { ok: false, error: "shift_in_past" } as const;
      if (shift.status !== "scheduled") return { ok: false, error: "shift_not_scheduled" } as const;

      const id = `cmp_${randomUUID()}`;
      this.db.prepare("UPDATE shifts SET status = 'open', assignee_id = NULL WHERE id = ?").run(i.shiftId);
      this.db.prepare(`INSERT INTO campaigns (id, sandbox_id, shift_id, callout_caregiver_id, reason_category, handover_note, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'CREATED', ?)`).run(id, i.sandboxId, i.shiftId, i.caregiverId, i.reason, i.note, i.now.toISOString());
      this.insertEvent({ sandboxId: i.sandboxId, campaignId: id, type: "callout.reported", payload: { shiftId: i.shiftId, reason: i.reason }, now: i.now });
      const campaign = toCampaign(this.db.prepare("SELECT * FROM campaigns WHERE id = ?").get(id) as Row);
      return { ok: true, campaign, alreadyExisted: false } as const;
    });
  }

  cancelCallout(i: { campaignId: string; caregiverId: string; now: Date }): CancelResult {
    return inTransaction(this.db, () => {
      const c = this.db.prepare("SELECT * FROM campaigns WHERE id = ?").get(i.campaignId) as Row | undefined;
      if (!c) return { ok: false, error: "not_found" } as const;
      if (c.callout_caregiver_id !== i.caregiverId) return { ok: false, error: "not_yours" } as const;
      const shift = this.db.prepare("SELECT status FROM shifts WHERE id = ?").get(String(c.shift_id)) as { status: string };
      if (!ACTIVE_CAMPAIGN_STATUSES.includes(String(c.status) as CampaignStatus) || shift.status !== "open") {
        return { ok: false, error: "too_late" } as const;
      }
      this.db.prepare("UPDATE shifts SET status = 'scheduled', assignee_id = ? WHERE id = ?").run(i.caregiverId, String(c.shift_id));
      // A hold ends with the campaign: nothing may stay held or pending approval (minor 6).
      this.db.prepare("UPDATE campaigns SET status = 'CANCELLED', held_for = NULL, held_until = NULL WHERE id = ?").run(i.campaignId);
      this.db.prepare("UPDATE attempts SET status = 'released' WHERE campaign_id = ? AND status = 'pending_approval'").run(i.campaignId);
      this.insertEvent({ sandboxId: String(c.sandbox_id), campaignId: i.campaignId, type: "campaign.cancelled", payload: { by: "caller" }, now: i.now });
      return { ok: true } as const;
    });
  }

  setFollowupPreference(campaignId: string, caregiverId: string, pref: "stay" | "callback"): boolean {
    const r = this.db.prepare("UPDATE campaigns SET followup_preference = ? WHERE id = ? AND callout_caregiver_id = ?").run(pref, campaignId, caregiverId);
    return Number(r.changes) === 1;
  }

  logLateArrival(i: { shiftId: string; caregiverId: string; etaMinutes: number; callId: string; now: Date }): boolean {
    const s = this.db.prepare("SELECT sandbox_id, status, end_at FROM shifts WHERE id = ? AND assignee_id = ?")
      .get(i.shiftId, i.caregiverId) as Row | undefined;
    if (!s || s.status !== "scheduled" || new Date(String(s.end_at)).getTime() <= i.now.getTime()) return false;
    this.insertEvent({ sandboxId: String(s.sandbox_id), callId: i.callId, type: "shift.late_arrival", payload: { shiftId: i.shiftId, etaMinutes: i.etaMinutes }, now: i.now });
    return true;
  }

  addEvent(e: { sandboxId: string; type: string; payload?: unknown; campaignId?: string | null; callId?: string | null; now: Date }): void {
    this.insertEvent(e);
  }

  private insertEvent(e: { sandboxId: string; type: string; payload?: unknown; campaignId?: string | null; callId?: string | null; now: Date }): void {
    this.db.prepare("INSERT INTO events (sandbox_id, campaign_id, call_id, type, payload, at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(e.sandboxId, e.campaignId ?? null, e.callId ?? null, e.type, JSON.stringify(e.payload ?? {}), e.now.toISOString());
  }

  sandboxKind(id: string): SandboxKind | null {
    const r = this.db.prepare("SELECT kind FROM sandboxes WHERE id = ?").get(id) as { kind: SandboxKind } | undefined;
    return r?.kind ?? null;
  }

  createCall(c: Omit<CallRecord, "id" | "attemptId" | "followupId"> & { attemptId?: string | null; followupId?: number | null; now: Date }): string {
    const id = `call_${randomUUID()}`;
    this.db.prepare(`INSERT INTO calls (id, sandbox_id, call_sid, role, direction, person_id, from_number, to_number, started_at, attempt_id, followup_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, c.sandboxId, c.callSid, c.role, c.direction, c.personId, c.from, c.to, c.now.toISOString(),
      c.attemptId ?? null, c.followupId ?? null);
    return id;
  }

  getCall(id: string): CallRecord | null {
    const r = this.db.prepare("SELECT * FROM calls WHERE id = ?").get(id) as Row | undefined;
    if (!r) return null;
    return {
      id: String(r.id), sandboxId: String(r.sandbox_id), callSid: (r.call_sid as string | null) ?? null, role: r.role as Role,
      direction: r.direction as CallRecord["direction"], personId: (r.person_id as string | null) ?? null,
      from: (r.from_number as string | null) ?? null, to: (r.to_number as string | null) ?? null,
      attemptId: (r.attempt_id as string | null) ?? null,
      followupId: r.followup_id == null ? null : Number(r.followup_id),
    };
  }

  findCallBySid(callSid: string): CallRecord | null {
    const r = this.db.prepare("SELECT id FROM calls WHERE call_sid = ?").get(callSid) as Row | undefined;
    return r ? this.getCall(String(r.id)) : null;
  }

  isCallEnded(id: string): boolean {
    const r = this.db.prepare("SELECT ended_at FROM calls WHERE id = ?").get(id) as Row | undefined;
    return !r || r.ended_at != null;
  }

  callEndReason(id: string): string | null {
    const r = this.db.prepare("SELECT end_reason FROM calls WHERE id = ?").get(id) as Row | undefined;
    return (r?.end_reason as string | null | undefined) ?? null;
  }

  /** First reason wins; returns true only for the call that ended it. */
  endCall(id: string, reason: string, now: Date): boolean {
    const r = this.db.prepare("UPDATE calls SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL").run(now.toISOString(), reason, id);
    return Number(r.changes) === 1;
  }

  recordTurn(callId: string, t: TurnRecord): void {
    const idx = (this.db.prepare("SELECT COUNT(*) n FROM turns WHERE call_id = ?").get(callId) as { n: number }).n;
    this.db.prepare(`INSERT INTO turns (call_id, idx, user_text, spoken, interrupted, synthetic, t_prompt, t_first_delta, t_first_send, t_done, tool_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(callId, idx, t.userText, t.spoken, t.interrupted ? 1 : 0, t.synthetic ? 1 : 0, t.tPrompt,
      t.tFirstDelta, t.tFirstSend, t.tDone, JSON.stringify(t.toolMs));
  }

  lastTurn(callId: string): (TurnRecord & { idx: number }) | null {
    const r = this.db.prepare("SELECT * FROM turns WHERE call_id = ? ORDER BY idx DESC LIMIT 1").get(callId) as Row | undefined;
    if (!r) return null;
    return {
      idx: Number(r.idx), userText: String(r.user_text), spoken: String(r.spoken), interrupted: r.interrupted === 1,
      synthetic: r.synthetic === 1,
      tPrompt: Number(r.t_prompt), tFirstDelta: r.t_first_delta == null ? null : Number(r.t_first_delta),
      tFirstSend: r.t_first_send == null ? null : Number(r.t_first_send), tDone: Number(r.t_done),
      toolMs: JSON.parse(String(r.tool_ms)) as Record<string, number>,
    };
  }

  /** The call row of an attempt's candidate leg (a judge run has one per attempt). */
  callIdForAttempt(attemptId: string): string | null {
    return (this.db.prepare("SELECT id FROM calls WHERE attempt_id = ? ORDER BY started_at LIMIT 1").get(attemptId) as { id: string } | undefined)?.id ?? null;
  }

  /** A call's spoken-to turns in order (synthetic lines like the offer have no caller utterance to time from), with the two stamps a reply's latency is measured between. */
  turnTimings(callId: string): { tPrompt: number; tFirstSend: number | null }[] {
    const rows = this.db.prepare("SELECT t_prompt, t_first_send FROM turns WHERE call_id = ? AND synthetic = 0 ORDER BY idx").all(callId) as Row[];
    return rows.map((r) => ({ tPrompt: Number(r.t_prompt), tFirstSend: r.t_first_send == null ? null : Number(r.t_first_send) }));
  }

  /** The words of a call in order: what the person said (null for a line nobody prompted) and what Covered said. */
  callWords(sandboxId: string, callId: string): { heard: string | null; spoken: string; at: string }[] {
    const rows = this.db.prepare("SELECT t.user_text, t.spoken, t.synthetic, t.t_prompt FROM turns t JOIN calls c ON c.id = t.call_id WHERE c.sandbox_id = ? AND t.call_id = ? ORDER BY t.idx").all(sandboxId, callId) as Row[];
    return rows.map((r) => ({ heard: r.synthetic === 1 ? null : String(r.user_text), spoken: String(r.spoken), at: new Date(Number(r.t_prompt)).toISOString() }));
  }

  /** The call a judge made to Covered in their own sandbox (Try it by calling in). */
  inboundCallOf(sandboxId: string): string | null {
    return (this.db.prepare("SELECT id FROM calls WHERE sandbox_id = ? AND direction = 'inbound' ORDER BY started_at LIMIT 1").get(sandboxId) as { id: string } | undefined)?.id ?? null;
  }

  recordToolCall(r: { callId: string; name: string; input: unknown; result: unknown; ok: boolean; durationMs: number; now: Date }): void {
    this.db.prepare("INSERT INTO tool_calls (call_id, name, input, result, ok, duration_ms, at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(r.callId, r.name, JSON.stringify(r.input ?? null), JSON.stringify(r.result ?? null), r.ok ? 1 : 0, r.durationMs, r.now.toISOString());
  }

  /**
   * Newest real Twilio call: one row from the calls_real_started partial index (spec §2.8 "Status"). INDEXED BY because the
   * planner otherwise prefers the call_sid UNIQUE autoindex and scans every real call.
   */
  lastRealCallAt(): Date | null {
    const r = this.db.prepare(`SELECT started_at FROM calls INDEXED BY calls_real_started WHERE call_sid GLOB '${REAL_SID_GLOB}' ORDER BY started_at DESC LIMIT 1`).get() as Row | undefined;
    return r ? new Date(String(r.started_at)) : null;
  }

  /** Caller turns of real calls since sinceMs (epoch ms), for the public status page. */
  realLatencyRows(sinceMs: number): { tPrompt: number; tFirstDelta: number | null; tFirstSend: number | null }[] {
    const rows = this.db.prepare(`SELECT t.t_prompt, t.t_first_delta, t.t_first_send, c.call_sid FROM turns t JOIN calls c ON c.id = t.call_id
      WHERE t.t_first_send IS NOT NULL AND t.synthetic = 0 AND t.t_prompt >= ? AND c.call_sid GLOB '${REAL_SID_GLOB}' ORDER BY t.id`).all(sinceMs) as Row[];
    return rows.map((r) => ({
      tPrompt: Number(r.t_prompt),
      tFirstDelta: r.t_first_delta == null ? null : Number(r.t_first_delta),
      tFirstSend: r.t_first_send == null ? null : Number(r.t_first_send),
    }));
  }

  addSpend(i: { sandboxId: string; day: string; twilioUsd: number; llmUsd: number; campaignId?: string | null }): void {
    this.db.prepare(`INSERT INTO spend (sandbox_id, day, twilio_est, llm_est) VALUES (?, ?, ?, ?)
      ON CONFLICT(sandbox_id, day) DO UPDATE SET twilio_est = twilio_est + excluded.twilio_est, llm_est = llm_est + excluded.llm_est`)
      .run(i.sandboxId, i.day, i.twilioUsd, i.llmUsd);
    if (i.campaignId) {
      this.db.prepare(`INSERT INTO campaign_spend (campaign_id, sandbox_id, twilio_est, llm_est) VALUES (?, ?, ?, ?)
        ON CONFLICT(campaign_id) DO UPDATE SET twilio_est = twilio_est + excluded.twilio_est, llm_est = llm_est + excluded.llm_est`)
        .run(i.campaignId, i.sandboxId, i.twilioUsd, i.llmUsd);
    }
  }

  /** One sandbox's spend for a UTC day, or every sandbox's when sandboxId is omitted (the daily ceiling is global). */
  spendForDay(day: string, sandboxId?: string): { twilioUsd: number; llmUsd: number } {
    const r = (sandboxId === undefined
      ? this.db.prepare("SELECT SUM(twilio_est) t, SUM(llm_est) l FROM spend WHERE day = ?").get(day)
      : this.db.prepare("SELECT SUM(twilio_est) t, SUM(llm_est) l FROM spend WHERE day = ? AND sandbox_id = ?").get(day, sandboxId)) as Row | undefined;
    return { twilioUsd: Number(r?.t ?? 0), llmUsd: Number(r?.l ?? 0) };
  }

  campaignSpend(campaignId: string): number {
    const r = this.db.prepare("SELECT twilio_est + llm_est AS usd FROM campaign_spend WHERE campaign_id = ?").get(campaignId) as Row | undefined;
    return Number(r?.usd ?? 0);
  }

  /** Stores one Twilio callback; false when this (CallSid, event) was seen before (a replay). */
  recordTwilioEvent(callSid: string, event: string, at: Date): boolean {
    const r = this.db.prepare("INSERT OR IGNORE INTO twilio_events (call_sid, event, at) VALUES (?, ?, ?)").run(callSid, event, at.toISOString());
    return Number(r.changes) === 1;
  }

  /**
   * Runs `write` (the spend rows) at most once per CallSid: the `meter:<sid>` marker and the writes commit together,
   * so a retry after a later failure finds the marker and meters nothing more. Returns whether it ran.
   */
  meterOnce(callSid: string, at: Date, write: () => void): boolean {
    return inTransaction(this.db, () => {
      if (!this.recordTwilioEvent(callSid, `meter:${callSid}`, at)) return false;
      write();
      return true;
    });
  }

  /** Who a call's spend belongs to: its sandbox, and the campaign of its attempt or follow-up (null for neither). */
  callSpendOwner(callSid: string): { sandboxId: string; campaignId: string | null } | null {
    const c = this.db.prepare("SELECT sandbox_id, attempt_id, followup_id FROM calls WHERE call_sid = ?").get(callSid) as Row | undefined;
    if (!c) return null;
    const sandboxId = String(c.sandbox_id);
    let campaignId: string | null = null;
    if (c.attempt_id != null) campaignId = this.attemptCampaign(sandboxId, String(c.attempt_id));
    else if (c.followup_id != null) {
      const f = this.db.prepare("SELECT campaign_id FROM followups WHERE event_id = ? AND sandbox_id = ?").get(Number(c.followup_id), sandboxId) as Row | undefined;
      campaignId = (f?.campaign_id as string | undefined) ?? null;
    }
    return { sandboxId, campaignId };
  }

  hasTwilioEvent(callSid: string, event: string): boolean {
    return this.db.prepare("SELECT 1 FROM twilio_events WHERE call_sid = ? AND event = ?").get(callSid, event) !== undefined;
  }

  /** True when any callback was already accepted for this CallSid. */
  hasTwilioEvents(callSid: string): boolean {
    return this.db.prepare("SELECT 1 FROM twilio_events WHERE call_sid = ? LIMIT 1").get(callSid) !== undefined;
  }

  callStartedAt(id: string): Date | null {
    const r = this.db.prepare("SELECT started_at FROM calls WHERE id = ?").get(id) as Row | undefined;
    return r && r.started_at ? new Date(String(r.started_at)) : null;
  }

  /** Caller turns only: synthetic turns (silence checks, wrap-ups) have no caller utterance to time from. */
  latencyRows(): { tPrompt: number; tFirstDelta: number | null; tFirstSend: number | null }[] {
    const rows = this.db.prepare("SELECT t_prompt, t_first_delta, t_first_send FROM turns WHERE t_first_send IS NOT NULL AND synthetic = 0 ORDER BY id").all() as Row[];
    return rows.map((r) => ({
      tPrompt: Number(r.t_prompt),
      tFirstDelta: r.t_first_delta == null ? null : Number(r.t_first_delta),
      tFirstSend: r.t_first_send == null ? null : Number(r.t_first_send),
    }));
  }
}
