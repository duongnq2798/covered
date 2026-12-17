export type Role = "callout" | "candidate" | "scheduler" | "family" | "followup";
export type SandboxKind = "demo" | "judge" | "agency";
export type ShiftStatus = "scheduled" | "open" | "covered" | "cancelled";
export type CampaignStatus =
  | "CREATED" | "RANKING" | "DIALING" | "PENDING_APPROVAL" | "PARTIAL_PENDING"
  | "FILLED" | "ESCALATED" | "HANDED_OFF" | "CANCELLED" | "UNFILLED";
/** The shift is still open: the caller can cancel and no second campaign may start (ruling R6). Keep in sync with the index in db/schema.sql. */
export const ACTIVE_CAMPAIGN_STATUSES: readonly CampaignStatus[] = [
  "CREATED", "RANKING", "DIALING", "PENDING_APPROVAL", "PARTIAL_PENDING", "ESCALATED",
];
export const TERMINAL_CAMPAIGN_STATUSES: readonly CampaignStatus[] = ["FILLED", "UNFILLED", "CANCELLED", "HANDED_OFF"];
/** A list of fixed status names as a SQL `IN` list, `('A','B')`. The one place a status list becomes SQL. */
export const sqlInList = (xs: readonly string[]): string => `(${xs.map((x) => `'${x}'`).join(",")})`;
export const ACTIVE_STATUSES_SQL = sqlInList(ACTIVE_CAMPAIGN_STATUSES);
export const TERMINAL_STATUSES_SQL = sqlInList(TERMINAL_CAMPAIGN_STATUSES);
export type ReasonCategory = "sick" | "family" | "transport" | "other";

export interface Person {
  id: string;
  sandboxId: string;
  kind: "caregiver" | "scheduler";
  firstName: string;
  phone: string;
  preferredLanguage: string;
}

export interface ShiftView {
  id: string;
  clientId: string;
  clientName: string;
  street: string;
  startAt: Date;
  endAt: Date;
  status: ShiftStatus;
  assigneeId: string | null;
  activeCampaignId: string | null;
}

export interface Campaign {
  id: string;
  sandboxId: string;
  shiftId: string;
  calloutCaregiverId: string;
  reasonCategory: ReasonCategory;
  handoverNote: string | null;
  status: CampaignStatus;
  followupPreference: "stay" | "callback" | null;
  createdAt: Date;
}

export type CalloutResult =
  | { ok: true; campaign: Campaign; alreadyExisted: boolean }
  | { ok: false; error: "shift_not_found" | "not_your_shift" | "shift_in_past" | "shift_not_scheduled" };

export type CancelResult = { ok: true } | { ok: false; error: "not_found" | "not_yours" | "too_late" };

export interface CallRecord {
  id: string;
  sandboxId: string;
  callSid: string | null;
  role: Role;
  direction: "inbound" | "outbound";
  personId: string | null;
  from: string | null;
  to: string | null;
  attemptId: string | null;
  followupId: number | null;
}

export interface TurnRecord {
  userText: string;
  spoken: string;
  interrupted: boolean;
  /** True for phone-system turns (silence check, wrap-up); excluded from latency metrics. */
  synthetic: boolean;
  /** When the utterance arrived (ms epoch), even if the turn was queued behind another. */
  tPrompt: number;
  tFirstDelta: number | null;
  tFirstSend: number | null;
  tDone: number;
  toolMs: Record<string, number>;
}
