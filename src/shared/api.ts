import type { CampaignStatus } from "../domain/types.js";
import type { BoardState } from "./board-reducer.js";
import type { CampaignEvent, CampaignSource } from "./events.js";

// Response shapes of the HTTP API, shared with the web app (types only: nothing here reaches the bundle at runtime).

export interface StatusReport {
  version: string;
  lastRealCallAt: string | null;
  /** The daily self-check arrives in a later plan; null means "not run", never "passed". */
  lastSelfCheck: null;
  latencyP50Ms24h: number | null;
  latencyTurns24h: number;
  spendToday: { day: string; twilioUsd: number; llmUsd: number; totalUsd: number; ceilingUsd: number | null };
  /** False while nothing records spend (Plan 2a): the spendToday figures are then zeros that were never measured. */
  spendMetered: boolean;
}

export interface CampaignSummary {
  campaignId: string;
  sandboxId: string;
  shiftId: string | null;
  status: CampaignStatus;
  clientName: string | null;
  calloutFirstName: string | null;
  openedAt: string | null;
  closedAt: string | null;
  timeToFillMs: number | null;
  lastEventId: number;
  /** "live" for real phone calls; the web labels the run by it (spec §3.7). */
  source: CampaignSource;
}

export interface CampaignListResponse { campaigns: CampaignSummary[] }
export interface CampaignEventsResponse { campaignId: string; events: CampaignEvent[] }

/** The first message of a campaign stream (event "snapshot"); every later message is one CampaignEvent (event "delta"). */
export interface StreamSnapshot {
  board: BoardState;
  /** The server's clock when the snapshot was sent: the Board measures time against this, not the reader's device. */
  serverNow: string;
  /** False until this server runs a campaign coordinator (Plan 2b); the hold control then says why it is disabled. */
  canApprove: boolean;
  /** "live" for real phone calls; the web labels the run by it (spec §3.7). */
  source: CampaignSource;
}

/** What approving a held caregiver did (the engine's ApproveOutcome without its internal fields). */
export type ApproveResult =
  | { kind: "won"; bookingId: string }
  | { kind: "lost"; winnerFirstName: string | null }
  | { kind: "ineligible"; reasons: string[] }
  | { kind: "closed"; status: CampaignStatus }
  | { kind: "no_hold" }
  | { kind: "pending_approval" }
  /** Web-side, never from the engine: the hold on screen is no longer the Board's hold, so nothing was sent to the engine. */
  | { kind: "hold_changed" };

export interface ApproveResponse {
  result: ApproveResult;
  /** True only when the server started a confirmation call to the replacement (ruling W17); false in 2a. */
  notifying: boolean;
  /** When the booking row was written (the stored shift.filled event), for "done" to show; null unless won. */
  bookedAt: string | null;
}

export type ApiErrorCode = "not_found" | "bad_request" | "approval_unavailable" | "forbidden" | "payload_too_large" | "internal_error" | "sign_in_required" | "rate_limited";
export interface ApiError { error: ApiErrorCode; message: string }

// Try it (text and phone mode): the judge's own runs, /api/try/runs.
export type TryEndReason = "finished" | "time_limit" | "spend_cap" | "dropped";
/** A refusal on a run's write routes: the reason (`empty`, `too_long`, `not_open`, `key_required`, …) and its words. */
export interface TryErrorBody { error: string; message: string }
export interface TryRunCreated { runId: string; writeKey: string }
export type TryMode = "text" | "phone";
/** POST /api/try/receipt-code: the six digits a call-in run ends with open its receipt. */
export interface TryReceiptFound { runId: string }
/**
 * Why a phone run's call was never placed, when the carrier said so: `us_calls_blocked` is Twilio error 21216 (this account,
 * registered outside the US, may not call +1 numbers). Absent or null otherwise.
 */
export type TryCallError = "us_calls_blocked";
export interface TryRunStatus { mode: TryMode; endedAt: string | null; endReason: TryEndReason | null; messagesLeft: number; maxMinutes: number; callError?: TryCallError | null }
export type TryRefusalReason =
  | "phone_off" | "code_tries" | "bad_code" | "consent" | "bad_number" | "country"
  | "daily_budget" | "ip_limit" | "number_limit" | "phone_daily_limit" | "busy";
/**
 * GET /api/try/options; the access code is never in it. `phone`: Covered calls the judge, in these countries (never +1:
 * the account cannot call there), or null. `callIn`: the judge calls Covered at this number (E.164, and as people write it),
 * or null. Both are null when phone mode is off.
 */
export interface TryOptions { phone: { countries: string[] } | null; callIn?: { number: string; display: string } | null }
/** The phone part of POST /api/try/runs. */
export interface TryPhoneStart { accessCode: string; number: string; country: string; consent: boolean }
export interface TryRefusalBody { error: TryRefusalReason; message: string }
export interface TryReceipt {
  runId: string;
  /** call_in: the judge called Covered as Lan; the transcript is that call's. */
  mode: TryMode | "call_in";
  campaignId: string;
  status: CampaignStatus;
  startedAt: string;
  endedAt: string | null;
  endReason: TryEndReason | null;
  /** In order: what happened, each with its event id (the evidence). Text as the Board's timeline words it. */
  steps: { eventId: number; at: string; text: string }[];
  /** accept_shift's result exactly as the tool returned it, or null when the judge never said yes. */
  /** `parts`: two people shared the shift, in time order; firstName then names both. */
  booking: { result: string; firstName: string | null; parts?: { firstName: string; startAt: string; endAt: string }[] } | null;
  /** t_first_send − t_prompt per agent turn of the judge's call; p50/p95 only with ≥ 2 turns, else the single value or none. */
  latency: { turns: number; p50Ms: number | null; p95Ms: number | null; singleMs: number | null };
  transcript: { speaker: "agent" | "person"; text: string; at: string }[];
  tz: string;
}
