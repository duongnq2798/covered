import { randomUUID } from "node:crypto";
import { evaluate } from "../rules/evaluate.js";
import { resolvePolicies } from "../rules/policies.js";
import { inTransaction, type Db } from "./db.js";
import { loadEvalFacts } from "./facts-loader.js";
import { RulesRepo } from "./rules-repo.js";
import { ACTIVE_CAMPAIGN_STATUSES, type CampaignStatus } from "./types.js";

export type AcceptOutcome =
  | { kind: "won"; bookingId: string; alreadyBooked: boolean }
  | { kind: "pending_approval"; holdUntil: string; onTimeout: "book" | "keep_waiting"; alreadyHeld: boolean; reasons: string[] }
  /** Someone else was booked first, or the shift is held for someone else. */
  | { kind: "lost"; winnerFirstName: string | null }
  /** Re-validation under the campaign's pinned rules says no (e.g. booked elsewhere since the call started). */
  | { kind: "ineligible"; reasons: string[] }
  /** The campaign ended (cancelled, unfilled, handed off). */
  | { kind: "closed"; status: CampaignStatus };

/**
 * What a caregiver's yes gets back from the coordinator: the booking outcome, or "stopped" when Covered stopped the calls
 * itself (a Try it limit, a restart). A stop claims nothing about the shift, which is still open (ruling R27).
 */
export type CandidateAcceptOutcome = AcceptOutcome | { kind: "stopped" };

type Row = Record<string, unknown>;

function campaignRow(db: Db, campaignId: string): Row {
  const c = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(campaignId) as Row | undefined;
  if (!c) throw new Error(`campaign ${campaignId} not found`);
  return c;
}

const firstName = (db: Db, id: unknown): string | null =>
  id ? ((db.prepare("SELECT first_name FROM caregivers WHERE id = ?").get(String(id)) as { first_name: string } | undefined)?.first_name ?? null) : null;

/** Re-validates one caregiver under the campaign's pinned rules version (purpose "book"); shared by acceptShift and holdOnTimeout. */
function validate(db: Db, c: Row, caregiverId: string, now: Date, tz: string) {
  const sandboxId = String(c.sandbox_id);
  const rules = new RulesRepo(db).ruleSet(sandboxId, c.rules_version === null ? undefined : Number(c.rules_version));
  const facts = loadEvalFacts(db, { sandboxId, shiftId: String(c.shift_id), calloutCaregiverId: String(c.callout_caregiver_id), now, tz });
  const trace = evaluate({ rules, facts, now, tz, purpose: "book" }).caregivers.find((t) => t.caregiverId === caregiverId);
  if (!trace) return { kind: "ineligible" as const, reasons: ["not a caregiver of this agency"] };
  if (trace.eligibility === "excluded") return { kind: "ineligible" as const, reasons: trace.reasons };
  return { kind: "ok" as const, trace, facts, policies: resolvePolicies(rules.rules, facts.client.id) };
}

/** Spec 5.4: a needs-approval caregiver is offered only after scheduler approval, so the timeout may never book them. */
const holdPolicy = (trace: { eligibility: string }, policies: { approval: { onTimeout: "book" | "keep_waiting" } }): "book" | "keep_waiting" =>
  trace.eligibility === "needs_approval" ? "keep_waiting" : policies.approval.onTimeout;

/** What the timer does when the current hold times out; null when nothing is held. The coordinator and recovery use this, never the policies alone. */
export function holdOnTimeout(db: Db, i: { campaignId: string; now: Date; tz: string }): "book" | "keep_waiting" | null {
  const c = campaignRow(db, i.campaignId);
  const heldFor = (c.held_for as string | null) ?? null;
  if (!heldFor) return null;
  const v = validate(db, c, heldFor, i.now, i.tz);
  return v.kind === "ineligible" ? "keep_waiting" : holdPolicy(v.trace, v.policies);
}

/**
 * Why the held caregiver can no longer be booked under the campaign's pinned rules, or null when nothing is held or the
 * hold is still bookable (a needs-approval caregiver still is, with approval). The coordinator releases such a hold (I4).
 */
export function heldIneligibility(db: Db, i: { campaignId: string; now: Date; tz: string }): string[] | null {
  const c = campaignRow(db, i.campaignId);
  const heldFor = (c.held_for as string | null) ?? null;
  if (!heldFor || c.booking_id) return null;
  const v = validate(db, c, heldFor, i.now, i.tz);
  return v.kind === "ineligible" ? v.reasons : null;
}

/**
 * Spec §5.4. One transaction: re-validate under the campaign's pinned rules version (purpose "book"), then either hold
 * the shift for approval or compare-and-set it (`UPDATE shifts … WHERE status = 'open'`). Idempotent per caregiver.
 * `approved` is set only by the scheduler's approval (or an on-timeout "book" policy): it skips ask-first and
 * needs-approval holds but never a failed rule.
 */
export function acceptShift(db: Db, i: { campaignId: string; caregiverId: string; attemptId: string | null; now: Date; tz: string; approved?: boolean }): AcceptOutcome {
  return inTransaction(db, (): AcceptOutcome => {
    const c = campaignRow(db, i.campaignId);
    if (c.booking_id) {
      const part = db.prepare("SELECT 1 FROM shift_parts WHERE campaign_id = ? AND caregiver_id = ?").get(i.campaignId, i.caregiverId);
      if (part) return { kind: "won", bookingId: String(c.booking_id), alreadyBooked: true };
      return c.filled_by === i.caregiverId
        ? { kind: "won", bookingId: String(c.booking_id), alreadyBooked: true }
        : { kind: "lost", winnerFirstName: firstName(db, c.filled_by) };
    }
    const status = c.status as CampaignStatus;
    if (!ACTIVE_CAMPAIGN_STATUSES.includes(status)) return { kind: "closed", status };
    const heldFor = (c.held_for as string | null) ?? null;
    if (heldFor && heldFor !== i.caregiverId) return { kind: "lost", winnerFirstName: null };

    const v = validate(db, c, i.caregiverId, i.now, i.tz);
    if (v.kind === "ineligible") return v;
    const { trace, policies, facts } = v;
    const onTimeout = holdPolicy(trace, policies);
    const mustAsk = trace.eligibility === "needs_approval" || policies.approval.mode === "ask_first";
    if (mustAsk && !i.approved) {
      if (heldFor === i.caregiverId) {
        return { kind: "pending_approval", holdUntil: String(c.held_until), onTimeout, alreadyHeld: true, reasons: trace.reasons };
      }
      // A hold ends no later than the shift's start (owner, 2026-12-12): past it, the hold could promise nothing.
      const holdUntil = new Date(Math.min(i.now.getTime() + policies.approval.timeoutMinutes * 60_000, Date.parse(facts.shift.startAt))).toISOString();
      // An ESCALATED campaign stays ESCALATED while a hold is placed (the event reducer's setStatus keeps it; rulings A4, R6).
      db.prepare("UPDATE campaigns SET status = CASE WHEN status = 'ESCALATED' THEN status ELSE 'PENDING_APPROVAL' END, held_for = ?, held_until = ? WHERE id = ?").run(i.caregiverId, holdUntil, i.campaignId);
      if (i.attemptId) db.prepare("UPDATE attempts SET status = 'pending_approval' WHERE id = ?").run(i.attemptId);
      return { kind: "pending_approval", holdUntil, onTimeout, alreadyHeld: false, reasons: trace.reasons };
    }

    const nowIso = i.now.toISOString();
    const cas = db.prepare("UPDATE shifts SET status = 'covered', assignee_id = ?, covered_at = ? WHERE id = ? AND status = 'open'")
      .run(i.caregiverId, nowIso, String(c.shift_id));
    if (Number(cas.changes) !== 1) {
      const s = db.prepare("SELECT assignee_id FROM shifts WHERE id = ?").get(String(c.shift_id)) as Row;
      return { kind: "lost", winnerFirstName: firstName(db, s.assignee_id) };
    }
    const bookingId = `bk_${randomUUID()}`;
    db.prepare(`UPDATE campaigns SET status = 'FILLED', filled_at = ?, filled_by = ?, booking_id = ?, held_for = NULL, held_until = NULL
      WHERE id = ?`).run(nowIso, i.caregiverId, bookingId, i.campaignId);
    const hours = (Date.parse(facts.shift.endAt) - Date.parse(facts.shift.startAt)) / 3_600_000;
    db.prepare("UPDATE caregivers SET weekly_hours_scheduled = weekly_hours_scheduled + ? WHERE id = ?").run(hours, i.caregiverId);
    if (i.attemptId) db.prepare("UPDATE attempts SET status = 'accepted' WHERE id = ?").run(i.attemptId);
    return { kind: "won", bookingId, alreadyBooked: false };
  });
}

/**
 * Two people share the shift (their part offers cover it): both are re-validated under the pinned rules and the shift is
 * compare-and-set once, in one transaction. Null, with nothing written, when it can't be booked without the scheduler: a hold,
 * a rule that says no or needs approval, "confirm every booking", or a shift that is no longer open. The rules are checked for
 * the whole shift, so a split never books someone who could not have taken all of it.
 */
export function bookSplit(db: Db, i: { campaignId: string; parts: readonly { caregiverId: string; attemptId: string; startAt: string; endAt: string }[]; now: Date; tz: string }): { bookingId: string } | null {
  return inTransaction(db, () => {
    const c = campaignRow(db, i.campaignId);
    if (c.booking_id || c.held_for || !ACTIVE_CAMPAIGN_STATUSES.includes(c.status as CampaignStatus)) return null;
    for (const p of i.parts) {
      const v = validate(db, c, p.caregiverId, i.now, i.tz);
      if (v.kind !== "ok" || v.trace.eligibility !== "eligible" || v.policies.approval.mode !== "auto") return null;
    }
    const nowIso = i.now.toISOString();
    const first = i.parts[0]!;
    const cas = db.prepare("UPDATE shifts SET status = 'covered', assignee_id = ?, covered_at = ? WHERE id = ? AND status = 'open'").run(first.caregiverId, nowIso, String(c.shift_id));
    if (Number(cas.changes) !== 1) return null;
    const bookingId = `bk_${randomUUID()}`;
    db.prepare("UPDATE campaigns SET status = 'FILLED', filled_at = ?, filled_by = ?, booking_id = ? WHERE id = ?").run(nowIso, first.caregiverId, bookingId, i.campaignId);
    for (const p of i.parts) {
      db.prepare("INSERT INTO shift_parts (shift_id, campaign_id, caregiver_id, attempt_id, start_at, end_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(String(c.shift_id), i.campaignId, p.caregiverId, p.attemptId, p.startAt, p.endAt);
      db.prepare("UPDATE caregivers SET weekly_hours_scheduled = weekly_hours_scheduled + ? WHERE id = ?").run((Date.parse(p.endAt) - Date.parse(p.startAt)) / 3_600_000, p.caregiverId);
      db.prepare("UPDATE attempts SET status = 'accepted' WHERE id = ?").run(p.attemptId);
    }
    return { bookingId };
  });
}

export type ApproveOutcome = AcceptOutcome | { kind: "no_hold" };

/** The scheduler approves the held caregiver (or the on-timeout policy books them). Re-validation still runs. */
export function approveHold(db: Db, i: { campaignId: string; now: Date; tz: string }): ApproveOutcome & { caregiverId: string | null } {
  return inTransaction(db, () => {
    const c = campaignRow(db, i.campaignId);
    const heldFor = (c.held_for as string | null) ?? null;
    if (!heldFor) return { kind: "no_hold", caregiverId: null };
    const attempt = db.prepare("SELECT id FROM attempts WHERE campaign_id = ? AND caregiver_id = ? ORDER BY wave DESC LIMIT 1")
      .get(i.campaignId, heldFor) as { id: string } | undefined;
    const out = acceptShift(db, { campaignId: i.campaignId, caregiverId: heldFor, attemptId: attempt?.id ?? null, now: i.now, tz: i.tz, approved: true });
    if (out.kind === "ineligible" || out.kind === "lost") releaseHold(db, { campaignId: i.campaignId });
    else if (out.kind === "closed") db.prepare("UPDATE campaigns SET held_for = NULL, held_until = NULL WHERE id = ?").run(i.campaignId);
    return { ...out, caregiverId: heldFor };
  });
}

/** Ends a hold (scheduler said no, or the hold became invalid). The campaign goes back to dialing (ruling R7). */
export function releaseHold(db: Db, i: { campaignId: string }): { released: boolean; caregiverId: string | null } {
  return inTransaction(db, () => {
    const c = campaignRow(db, i.campaignId);
    const heldFor = (c.held_for as string | null) ?? null;
    if (!heldFor || c.booking_id) return { released: false, caregiverId: null };
    const active = ACTIVE_CAMPAIGN_STATUSES.includes(c.status as CampaignStatus);
    // One UPDATE. Only PENDING_APPROVAL goes back to DIALING; ESCALATED (and anything else) keeps its status, as the reducer folds it.
    db.prepare("UPDATE campaigns SET status = CASE WHEN status = 'PENDING_APPROVAL' THEN 'DIALING' ELSE status END, held_for = NULL, held_until = NULL WHERE id = ?").run(i.campaignId);
    db.prepare("UPDATE attempts SET status = 'released' WHERE campaign_id = ? AND caregiver_id = ? AND status = 'pending_approval'").run(i.campaignId, heldFor);
    return active ? { released: true, caregiverId: heldFor } : { released: false, caregiverId: null };
  });
}
