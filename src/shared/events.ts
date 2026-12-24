import type { CampaignStatus, ReasonCategory } from "../domain/types.js";

// Shared with the web app (spec §6.2): the web imports these types unchanged for live view, reload, replay and receipts.
// Every time is an ISO 8601 string; every event row also has a monotonically increasing id.

export type { CampaignStatus, ReasonCategory };
export type ApprovalModeName = "auto" | "ask_first";
/**
 * Why the engine told a caregiver the shift is not theirs to take (attempt.outcome lost_race). The Board's words follow
 * them: "taken" only once it is filled, never while it is only held (conversation/lane-lines.ts, commitment 2).
 */
export const LOST_RACE_REASON = {
  held: "held for another caregiver",
  /** They said yes, but the shift was already held for someone else (a call only cut short during a hold is `held`). */
  heldAfterYes: "said yes while held for another caregiver",
  withdrawn: "the call-out was withdrawn",
  filledWhileTalking: "filled while we talked",
} as const;

/** The one cancel the engine makes on its own: the shift's start passed before the call-out was handled. */
export const SYSTEM_CANCEL_SHIFT_ENDED = "the shift ended before the call-out was handled";

/** What the candidate decided on the call (from a candidate tool). */
export type AttemptOutcome = "accepted" | "pending_approval" | "declined" | "partial" | "opted_out" | "lost_race" | "ineligible";
/**
 * How the phone leg ended (from the dialer, or a backstop timer): `no_response` when no callback arrived after ringing,
 * `talk_limit` when a connected call reached the longest allowed talk time and was hung up.
 */
export type CallEndResult = "completed" | "no_answer" | "busy" | "failed" | "cancelled" | "no_response" | "talk_limit" | "cap";
/**
 * Why the scheduler was told. `shift_already_started`: the call-out came after the shift had started, so nobody was
 * called; `shift_started`: the shift started before cover was found and nobody had told the scheduler yet;
 * `approval_pending`: the deadline passed while a caregiver's yes was still waiting for approval.
 */
export type EscalationReason =
  | "timer" | "waves_exhausted" | "no_candidates" | "safety" | "request" | "shift_already_started" | "shift_started" | "approval_pending"
  /** Another wave would pass the day's call budget or the campaign's cap (spec §2.7). */
  | "spend_ceiling";
/** Simulated (fake legs, AI-played caregivers) or real phone calls; the web labels runs by it (spec §3.7). */
export type CampaignSource = "sim" | "live";
export type FilledVia = "auto" | "approval" | "timeout";
/**
 * A call Covered owes someone after the fact: the client's family, the caller (callback), the caregiver booked after a
 * hold (replacement: they hung up on "I'll call you right back"), or a held caregiver whose hold ended (hold_released).
 */
export type FollowupKind = "family" | "callback" | "replacement" | "hold_released";

export interface ShiftHero {
  shiftId: string;
  clientId: string;
  clientName: string;
  street: string;
  startAt: string;
  endAt: string;
}
export interface CalloutHero {
  caregiverId: string;
  firstName: string;
  reason: ReasonCategory;
}
export interface CandidateView {
  caregiverId: string;
  firstName: string;
  rank: number;
  score: number;
  reasons: string[];
}
export interface ExcludedView {
  caregiverId: string;
  firstName: string;
  /** Rule type or fixed constraint that excluded them. */
  rule: string;
  reason: string;
}
export interface ApprovalNeededView {
  caregiverId: string;
  firstName: string;
  reasons: string[];
}

/** One person's hours of a shift two people cover together. */
export interface ShiftPart { caregiverId: string; firstName: string; attemptId: string; startAt: string; endAt: string }

export type EventBody =
  | { type: "campaign.created"; shift: ShiftHero; callout: CalloutHero; rulesVersion: number; mode: ApprovalModeName; escalateAt: string; tz: string; source?: CampaignSource }
  | { type: "campaign.ranked"; candidates: CandidateView[]; excluded: ExcludedView[]; needsApproval: ApprovalNeededView[] }
  | { type: "campaign.wave_started"; wave: number; caregiverIds: string[]; reoffer?: boolean }
  | { type: "attempt.skipped"; caregiverId: string; firstName: string; reason: string }
  | { type: "attempt.dialing"; attemptId: string; caregiverId: string; firstName: string; wave: number; rank: number; playedByAi: boolean; ringTimeoutAt: string; reoffer?: boolean }
  | { type: "attempt.ringing"; attemptId: string }
  /** `noMessage`: a voicemail Covered hangs up on and leaves nothing (Try it phone mode: the judge's own phone). */
  | { type: "attempt.answered"; attemptId: string; by: "human" | "machine"; noMessage?: true }
  | { type: "attempt.turn"; attemptId: string; speaker: "agent" | "person"; text: string; interrupted: boolean }
  | { type: "attempt.tool"; attemptId: string; name: string; ok: boolean; ms: number; summary: string }
  | { type: "attempt.outcome"; attemptId: string; outcome: AttemptOutcome; reason: string | null }
  | { type: "attempt.ended"; attemptId: string; result: CallEndResult }
  | { type: "offer.partial"; attemptId: string; offerId: string; caregiverId: string; firstName: string; startAt: string; endAt: string }
  | { type: "campaign.pending_approval"; attemptId: string | null; caregiverId: string; firstName: string; holdUntil: string; onTimeout: "book" | "keep_waiting" }
  | { type: "campaign.hold_released"; caregiverId: string; firstName: string; reason: string }
  | { type: "shift.filled"; caregiverId: string; firstName: string; attemptId: string | null; bookingId: string; via: FilledVia; /** Two part offers cover the shift, in time order; the fields above are the first person's. */ parts?: ShiftPart[] }
  | { type: "campaign.escalated"; reason: EscalationReason }
  | { type: "campaign.partial_pending"; offerIds: string[]; /** Two of the offers cover the whole shift between them: who, in time order. */ together?: string[] }
  | { type: "campaign.unfilled"; reason: "shift_started" }
  | { type: "campaign.cancelled"; by?: "caller" | "scheduler" | "system"; reason?: string }
  | { type: "campaign.handed_off"; to: string }
  | { type: "callout.update"; text: string }
  | { type: "followup.planned"; kind: FollowupKind; to: string; line: string; /** Who is called: a caregiver id, or a client_contacts id for family. */ toId?: string }
  | { type: "caregiver.opted_out"; caregiverId: string; firstName: string }
  | { type: "rule.proposed"; proposalId: string; caregiverId: string; firstName: string; sentence: string }
  /** Something the scheduler must follow up on (e.g. a booked caregiver says they can't make it). Not a status event. */
  | { type: "scheduler.flag"; attemptId: string | null; caregiverId: string | null; text: string };

export type EventType = EventBody["type"];

export const EVENT_TYPES: readonly EventType[] = [
  "campaign.created", "campaign.ranked", "campaign.wave_started", "attempt.skipped", "attempt.dialing", "attempt.ringing",
  "attempt.answered", "attempt.turn", "attempt.tool", "attempt.outcome", "attempt.ended", "offer.partial",
  "campaign.pending_approval", "campaign.hold_released", "shift.filled", "campaign.escalated", "campaign.partial_pending",
  "campaign.unfilled", "campaign.cancelled", "campaign.handed_off", "callout.update", "followup.planned",
  "caregiver.opted_out", "rule.proposed", "scheduler.flag",
];

export interface EventEnvelope {
  /** events.id: strictly increasing, the replay order. */
  id: number;
  sandboxId: string;
  campaignId: string;
  at: string;
}

export type CampaignEvent = EventEnvelope & EventBody;
export type NewEvent = Omit<EventEnvelope, "id"> & EventBody;
export type EventOf<T extends EventType> = Extract<CampaignEvent, { type: T }>;
