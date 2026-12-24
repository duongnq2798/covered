import type {
  ApprovalModeName, ApprovalNeededView, CalloutHero, CampaignEvent, CampaignSource, CampaignStatus, CandidateView, EscalationReason,
  ExcludedView, FilledVia, FollowupKind, ShiftHero, ShiftPart,
} from "./events.js";
import { LOST_RACE_REASON } from "./events.js";

// Pure fold of campaign events into what the Board (spec §3.1) and the landing hero (§3.0) draw.
// The server, the live web view, reload and replay all use this one function, so they cannot disagree.
// No I/O, no clock: "now" is always passed in.

export type LaneState =
  | "dialing" | "ringing" | "talking" | "machine"
  | "won" | "held" | "released" | "declined" | "partial" | "opted_out" | "lost_race" | "ineligible"
  | "no_answer" | "busy" | "voicemail" | "hung_up" | "cancelled" | "failed" | "no_response" | "talk_limit";

/** The lane is still on the phone (its elapsed time keeps counting). */
export const LIVE_LANE_STATES: readonly LaneState[] = ["dialing", "ringing", "talking", "machine"];
/** States where a person turn is the person's own words (a "machine" lane hears a voicemail greeting, never quoted). */
const QUOTABLE_LANE_STATES: readonly LaneState[] = ["dialing", "ringing", "talking"];

export interface LaneTurn { speaker: "agent" | "person"; text: string; interrupted: boolean; at: string }
export interface ToolChip { name: string; ok: boolean; ms: number; summary: string; at: string }

export interface Lane {
  attemptId: string;
  caregiverId: string;
  firstName: string;
  wave: number;
  rank: number;
  /** SIM lanes and persona calls are voiced by the AI; the Board labels them "played by AI". */
  playedByAi: boolean;
  state: LaneState;
  startedAt: string;
  ringTimeoutAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  /** Why the lane ended the way it did ("can't do mornings now", "already booked"), when known. */
  reason: string | null;
  /** The last three turns, oldest first. */
  turns: LaneTurn[];
  /** The person's latest words while the call was still undecided: frozen once the lane leaves a live state. */
  decisiveLine?: string;
  /** When `decisiveLine` was said (the turn's `at`). */
  decisiveAt?: string;
  /** Every tool call on this lane, oldest first (the Board shows them as chips). */
  tools: ToolChip[];
  /** A second call: this caregiver said yes while the shift was held for someone else, and that hold ended unbooked. */
  reoffer?: boolean;
  /** A voicemail picked up and Covered hung up, leaving no message (Try it phone mode): the lane counts as not answered. */
  noMessage?: boolean;
}

export interface PendingHold { attemptId: string | null; caregiverId: string; firstName: string; holdUntil: string; onTimeout: "book" | "keep_waiting" }
/** `superseded`: no longer an offer: the shift was filled, or the person changed their hours or their mind. */
export interface PartialOfferView { offerId: string; attemptId: string; caregiverId: string; firstName: string; startAt: string; endAt: string; status: "open" | "superseded" }
export interface FollowupView { kind: FollowupKind; to: string; line: string; at: string }
export interface TimelineEntry { eventId: number; at: string; text: string }
export interface Receipt {
  bookingId: string;
  caregiverId: string;
  firstName: string;
  attemptId: string | null;
  bookedAt: string;
  via: FilledVia;
  /** From campaign.created to shift.filled. */
  timeToFillMs: number | null;
  /** Two people share the shift, in time order; caregiverId, firstName and attemptId are then the first one's. */
  parts?: ShiftPart[];
}

export interface BoardState {
  campaignId: string | null;
  sandboxId: string | null;
  source: CampaignSource;
  status: CampaignStatus;
  mode: ApprovalModeName;
  rulesVersion: number | null;
  tz: string;
  shift: ShiftHero | null;
  callout: CalloutHero | null;
  openedAt: string | null;
  /** The fixed escalation deadline (ruling R8); the Board counts down to it. */
  escalateAt: string | null;
  closedAt: string | null;
  wave: number;
  candidates: CandidateView[];
  excluded: ExcludedView[];
  needsApproval: ApprovalNeededView[];
  skipped: { caregiverId: string; firstName: string; reason: string }[];
  lanes: Lane[];
  pending: PendingHold | null;
  partialOffers: PartialOfferView[];
  followups: FollowupView[];
  /** The latest line the caller hears ("Minh is covering, you're all set"), for the ticker. */
  callerHears: { text: string; at: string } | null;
  timeline: TimelineEntry[];
  receipt: Receipt | null;
  escalation: { reason: EscalationReason; at: string } | null;
  /**
   * Who ended a cancelled call-out, and why (campaign.cancelled). `by: null` when the event does not say (an older
   * event): unknown, never read as the caller, because only the caller taking it back leaves the shift covered.
   */
  cancel: { by: "caller" | "scheduler" | "system" | null; reason: string | null; at: string } | null;
  optedOut: string[];
  proposals: { proposalId: string; caregiverId: string; firstName: string; sentence: string }[];
  /** Things the scheduler must follow up on; unlike status events these still land after the campaign has ended. */
  flags: { at: string; text: string }[];
  lastEventId: number;
  /** Time of the last applied event; replay shows this as the clock. */
  asOf: string | null;
}

export function initialBoardState(): BoardState {
  return {
    campaignId: null, sandboxId: null, source: "sim", status: "CREATED", mode: "auto", rulesVersion: null, tz: "UTC",
    shift: null, callout: null, openedAt: null, escalateAt: null, closedAt: null, wave: 0,
    candidates: [], excluded: [], needsApproval: [], skipped: [], lanes: [], pending: null, partialOffers: [],
    followups: [], callerHears: null, timeline: [], receipt: null, escalation: null, cancel: null, optedOut: [], proposals: [], flags: [],
    lastEventId: 0, asOf: null,
  };
}

// Kept local (same values as TERMINAL_CAMPAIGN_STATUSES in src/domain/types.ts): importing that constant would be a
// runtime import from src/domain and drag server code into the web bundle.
const TERMINAL: readonly CampaignStatus[] = ["FILLED", "UNFILLED", "CANCELLED", "HANDED_OFF"];
export const isTerminal = (s: CampaignStatus): boolean => TERMINAL.includes(s);

// One formatter per time zone: building one is the costly part, and a fold calls clock() for many events (the landing
// folds its recorded run on load; Lighthouse counted new Intl.DateTimeFormat as a large share of its blocking time).
const clocks = new Map<string, Intl.DateTimeFormat>();

/**
 * The reducer's own clock times, spelled where they are written: "5:12 a.m.", "12:30 a.m.", "8:00 a.m.–12:00 p.m."
 * (spec §3.2, ruling B1). The web never re-reads a sentence to guess which numbers are times: a reason or a line
 * someone said may hold "2:30" or "4:25" that is not this clock (final re-review N1).
 */
function clock(iso: string, tz: string): string {
  let f = clocks.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hourCycle: "h23" });
    clocks.set(tz, f);
  }
  const parts = f.formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === "hour")!.value) % 24;
  const m = parts.find((p) => p.type === "minute")!.value;
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "a.m." : "p.m."}`;
}

/** "Minh", "Minh and Rosa", "Minh, Grace and Rosa". Shared with the callout tool (one source, ruling B7). */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Who the shift is booked with: "Minh", or "Rosa and Minh" for a split shift. */
export const coveredBy = (r: Pick<Receipt, "firstName" | "parts">): string => (r.parts ? joinNames(r.parts.map((p) => p.firstName)) : r.firstName);

/** This call's person is booked (on the whole shift or their part of it). */
export const bookedOn = (r: Receipt | null, attemptId: string): boolean => !!r && (r.parts ? r.parts.some((p) => p.attemptId === attemptId) : r.attemptId === attemptId);

const ESCALATION_TEXT: Record<EscalationReason, string> = {
  timer: "Needs you: nobody said yes in time.",
  waves_exhausted: "Needs you: everyone who could go was called.",
  no_candidates: "Needs you: nobody can go under your rules.",
  safety: "Needs you: a call raised a safety concern.",
  request: "Needs you: someone asked for a person.",
  shift_already_started: "Needs you: the call-out came after the shift started, so nobody was called.",
  shift_started: "Needs you: the shift started before anyone said yes.",
  approval_pending: "Needs you: time ran out while a yes waits for you to confirm.",
  spend_ceiling: "Needs you: today's call budget is used up.",
};

const FOLLOWUP_TEXT: Record<FollowupKind, (to: string, said: string) => string> = {
  family: (to, said) => `Will let ${to} know: “${said}”`,
  callback: (to, said) => `Will call ${to} back: “${said}”`,
  replacement: (to, said) => `Will call ${to} back to confirm: “${said}”`,
  hold_released: (to, said) => `Will let ${to} know the hold ended: “${said}”`,
};

const OUTCOME_STATE = {
  accepted: "won", pending_approval: "held", declined: "declined", partial: "partial",
  opted_out: "opted_out", lost_race: "lost_race", ineligible: "ineligible",
} as const satisfies Record<string, LaneState>;

function setStatus(s: BoardState, next: CampaignStatus): CampaignStatus {
  // ESCALATED stays until the campaign ends: the scheduler has been told, more waves do not un-tell them.
  if (s.status === "ESCALATED" && !isTerminal(next)) return s.status;
  return next;
}

/** Private to foldEvents: the intermediate states of one fold are never seen outside it, so it may write in place. */
interface FoldScratch { index: Map<string, number> }

function mapLaneWith(s: BoardState, attemptId: string, f: (l: Lane) => Lane, own: FoldScratch | null): Lane[] {
  if (!own) return s.lanes.map((l) => (l.attemptId === attemptId ? f(l) : l));
  let i = own.index.get(attemptId);
  if (i === undefined || s.lanes[i]?.attemptId !== attemptId) {
    i = s.lanes.findIndex((l) => l.attemptId === attemptId);
    if (i < 0) return s.lanes;
    own.index.set(attemptId, i);
  }
  s.lanes[i] = f(s.lanes[i]!);
  return s.lanes;
}

/** Events that change the campaign's status; once the campaign has ended they are recorded (lastEventId) but change nothing. */
const STATUS_EVENTS: readonly CampaignEvent["type"][] = [
  "campaign.created", "campaign.ranked", "campaign.wave_started", "campaign.pending_approval", "campaign.hold_released", "shift.filled", "campaign.escalated",
  "campaign.partial_pending", "campaign.unfilled", "campaign.cancelled", "campaign.handed_off",
];

/** One call has one open offer at most: new hours or a "no" end the earlier one. */
const withdrawn = (offers: PartialOfferView[], attemptId: string): PartialOfferView[] =>
  offers.map((o) => (o.attemptId === attemptId && o.status === "open" ? { ...o, status: "superseded" as const } : o));

const laneOf = (s: BoardState, attemptId: string | null) => s.lanes.find((l) => l.attemptId === attemptId);

/** Applies one event. Pure: returns a new state and never mutates the input. Duplicate or older event ids are ignored. */
export function reduceBoard(state: BoardState, e: CampaignEvent): BoardState {
  return step(state, e, null);
}

function step(state: BoardState, e: CampaignEvent, own: FoldScratch | null): BoardState {
  if (e.id <= state.lastEventId) return state;
  if (state.campaignId !== null && e.campaignId !== state.campaignId) return state;
  let s: BoardState = { ...state, lastEventId: e.id, asOf: e.at, campaignId: e.campaignId, sandboxId: e.sandboxId };
  if (isTerminal(state.status) && STATUS_EVENTS.includes(e.type)) return s;
  // Inside foldEvents (own !== null) the timeline and lanes arrays belong to this fold: append and replace in place (O(1)).
  const line = (text: string) => {
    const entry = { eventId: e.id, at: e.at, text };
    if (own) s.timeline.push(entry);
    else s = { ...s, timeline: [...s.timeline, entry] };
  };
  const mapLane = (st: BoardState, attemptId: string, f: (l: Lane) => Lane) => mapLaneWith(st, attemptId, f, own);
  const name = (attemptId: string | null) => laneOf(s, attemptId)?.firstName ?? "The caregiver";

  switch (e.type) {
    case "campaign.created": {
      s = { ...s, status: "CREATED", source: e.source ?? "sim", mode: e.mode, rulesVersion: e.rulesVersion, tz: e.tz, shift: e.shift, callout: e.callout, openedAt: e.at, escalateAt: e.escalateAt };
      line(`${e.callout.firstName} can't make it to ${e.shift.clientName}'s ${clock(e.shift.startAt, e.tz)}–${clock(e.shift.endAt, e.tz)} shift.`);
      break;
    }
    case "campaign.ranked": {
      s = { ...s, status: setStatus(s, "RANKING"), candidates: e.candidates, excluded: e.excluded, needsApproval: e.needsApproval };
      const parts = [`${e.candidates.length} can`, `${e.excluded.length} can't under your rules`];
      if (e.needsApproval.length) parts.push(`${e.needsApproval.length} need${e.needsApproval.length === 1 ? "s" : ""} your OK`);
      line(`Checked who can go: ${parts.join(", ")}.`);
      break;
    }
    case "campaign.wave_started": {
      s = { ...s, status: setStatus(s, "DIALING"), wave: e.wave };
      const names = e.caregiverIds.map((id) => s.candidates.find((c) => c.caregiverId === id)?.firstName ?? "someone");
      line(names.length === 0 ? "Nobody left to call."
        : e.reoffer ? `Calling ${joinNames(names)} again: ${names.length === 1 ? names[0] : "they"} said yes while the shift was held.`
        : e.wave === 1 ? names.length === 1 ? `Calling ${names[0]}.` : `Calling ${joinNames(names)} at once.`
        : `Calling ${names.length} more ${names.length === 1 ? "person" : "people"}: ${joinNames(names)}.`);
      break;
    }
    case "attempt.skipped":
      s = { ...s, skipped: [...s.skipped, { caregiverId: e.caregiverId, firstName: e.firstName, reason: e.reason }] };
      line(`Didn't call ${e.firstName}: ${e.reason}.`);
      break;
    case "attempt.dialing":
      s = {
        ...s,
        lanes: [...s.lanes, {
          attemptId: e.attemptId, caregiverId: e.caregiverId, firstName: e.firstName, wave: e.wave, rank: e.rank, playedByAi: e.playedByAi,
          state: "dialing", startedAt: e.at, ringTimeoutAt: e.ringTimeoutAt, answeredAt: null, endedAt: null, reason: null, turns: [], tools: [],
          ...(e.reoffer ? { reoffer: true } : {}),
        }],
      };
      break;
    case "attempt.ringing":
      s = { ...s, lanes: mapLane(s, e.attemptId, (l) => (l.state === "dialing" ? { ...l, state: "ringing" } : l)) };
      break;
    case "attempt.answered": {
      const live = laneOf(s, e.attemptId);
      if (!live || !LIVE_LANE_STATES.includes(live.state)) break;
      if (e.by === "machine" && e.noMessage) {
        // Nothing is left on this voicemail and the call is being hung up: the lane stays unanswered and ends as no answer.
        s = { ...s, lanes: mapLane(s, e.attemptId, (l) => ({ ...l, noMessage: true })) };
        line(`${live.firstName}'s voicemail picked up; Covered left no message.`);
        break;
      }
      s = { ...s, lanes: mapLane(s, e.attemptId, (l) => ({ ...l, state: e.by === "human" ? "talking" : "machine", answeredAt: e.at })) };
      line(e.by === "human" ? `${live.firstName} picked up.` : `${live.firstName}'s voicemail picked up.`);
      break;
    }
    case "attempt.turn":
      s = { ...s, lanes: mapLane(s, e.attemptId, (l) => ({
        ...l,
        turns: [...l.turns, { speaker: e.speaker, text: e.text, interrupted: e.interrupted, at: e.at }].slice(-3),
        ...(e.speaker === "person" && QUOTABLE_LANE_STATES.includes(l.state) ? { decisiveLine: e.text, decisiveAt: e.at } : {}),
      })) };
      break;
    case "attempt.tool":
      s = { ...s, lanes: mapLane(s, e.attemptId, (l) => ({ ...l, tools: [...l.tools, { name: e.name, ok: e.ok, ms: e.ms, summary: e.summary, at: e.at }] })) };
      break;
    case "attempt.outcome": {
      const who = name(e.attemptId);
      const before = laneOf(s, e.attemptId);
      s = { ...s, lanes: mapLane(s, e.attemptId, (l) => ({ ...l, state: OUTCOME_STATE[e.outcome], reason: e.reason })) };
      if (e.outcome === "declined" || e.outcome === "opted_out") s = { ...s, partialOffers: withdrawn(s.partialOffers, e.attemptId) };
      const why = e.reason ? `: ${e.reason}` : "";
      const winner = s.receipt?.firstName;
      const text: Record<typeof e.outcome, string> = {
        accepted: `${who} said yes.`,
        pending_approval: `${who} said yes. Waiting for you to confirm.`,
        declined: e.reason ? `${who} couldn't make it: ${e.reason}.` : `${who} couldn't make it.`,
        partial: `${who} can do part of the shift.`,
        opted_out: `${who} asked not to get shift calls.`,
        // What the engine told them (conversation/lane-lines.ts wrapUpLine): never "taken" while the shift is only held.
        lost_race: e.reason === LOST_RACE_REASON.heldAfterYes && before?.state === "lost_race" ? `${who} said yes too, but the shift is held for someone else, so ${who} isn't needed for now.`
          : e.reason === LOST_RACE_REASON.held || e.reason === LOST_RACE_REASON.heldAfterYes ? `Told ${who} someone else just said yes, so ${who} isn't needed for now.`
          : e.reason === LOST_RACE_REASON.withdrawn ? `Told ${who} the shift isn't needed anymore.`
          : e.reason ? `Told ${who} the shift is taken (${e.reason}).`
          : `${who} said yes, but ${winner ?? "someone else"} took it first. Thanked ${who}.`,
        ineligible: `${who} can't take it under your rules${why}.`,
      };
      line(text[e.outcome]);
      break;
    }
    case "attempt.ended": {
      const lane = laneOf(s, e.attemptId);
      if (!lane || lane.endedAt) break;
      let state = lane.state;
      if (LIVE_LANE_STATES.includes(lane.state)) {
        // A connected call that ends after the campaign closed was wrapped up by us, not dropped by the caregiver.
        const talkingEnd: LaneState = isTerminal(s.status) ? "cancelled" : "hung_up";
        state = e.result === "completed" ? (lane.state === "machine" ? "voicemail" : lane.state === "talking" ? talkingEnd : "no_answer")
          : e.result === "busy" ? "busy" : e.result === "cap" ? "failed" : e.result;
      }
      s = { ...s, lanes: mapLane(s, e.attemptId, (l) => ({ ...l, state, endedAt: e.at })) };
      const ended: Partial<Record<LaneState, string>> = {
        no_answer: `${lane.firstName} didn't answer.`, busy: `${lane.firstName}'s line was busy.`, failed: `The call to ${lane.firstName} didn't go through.`,
        no_response: `No answer from ${lane.firstName}.`, voicemail: `Left a message for ${lane.firstName}.`,
        hung_up: `${lane.firstName} hung up before deciding.`, talk_limit: `The call with ${lane.firstName} ran long and ended.`,
      };
      if (e.result === "cap") line(`The line was at its call limit, so ${lane.firstName} was not called; ${lane.firstName} stays eligible for the next round of calls.`);
      // A voicemail that got no message already said why nobody answered: "didn't answer" would say it twice.
      else if (lane.noMessage && (state === "no_answer" || state === "no_response")) break;
      else if (state !== lane.state && ended[state]) line(ended[state]!);
      break;
    }
    case "offer.partial":
      s = { ...s, partialOffers: [...withdrawn(s.partialOffers, e.attemptId), { offerId: e.offerId, attemptId: e.attemptId, caregiverId: e.caregiverId, firstName: e.firstName, startAt: e.startAt, endAt: e.endAt, status: "open" }] };
      line(`${e.firstName} can do ${clock(e.startAt, s.tz)}–${clock(e.endAt, s.tz)}`); // its "a.m."/"p.m." ends the sentence: one full stop
      break;
    case "campaign.pending_approval":
      s = { ...s, status: setStatus(s, "PENDING_APPROVAL"), pending: { attemptId: e.attemptId, caregiverId: e.caregiverId, firstName: e.firstName, holdUntil: e.holdUntil, onTimeout: e.onTimeout } };
      line(`Holding the shift for ${e.firstName} until ${clock(e.holdUntil, s.tz)} Waiting for you to confirm.`);
      break;
    case "campaign.hold_released": {
      const held = s.pending?.attemptId ?? null;
      s = { ...s, status: setStatus(s, "DIALING"), pending: null, lanes: held ? mapLane(s, held, (l) => ({ ...l, state: "released", reason: e.reason })) : s.lanes };
      line(`Stopped holding the shift for ${e.firstName}: ${e.reason}.`);
      break;
    }
    case "shift.filled": {
      const opened = s.openedAt ? Date.parse(s.openedAt) : null;
      s = {
        ...s, status: setStatus(s, "FILLED"), pending: null, closedAt: e.at,
        receipt: { bookingId: e.bookingId, caregiverId: e.caregiverId, firstName: e.firstName, attemptId: e.attemptId, bookedAt: e.at, via: e.via, timeToFillMs: opened === null ? null : Date.parse(e.at) - opened, ...(e.parts ? { parts: e.parts } : {}) },
        partialOffers: s.partialOffers.map((o) => ({ ...o, status: "superseded" as const })),
      };
      for (const id of e.parts ? e.parts.map((p) => p.attemptId) : e.attemptId ? [e.attemptId] : []) s = { ...s, lanes: mapLane(s, id, (l) => ({ ...l, state: "won" })) };
      const client = s.shift?.clientName ?? "the client";
      line(e.parts ? `Booked ${joinNames(e.parts.map((p) => `${p.firstName} ${clock(p.startAt, s.tz)}–${clock(p.endAt, s.tz)}`))} for ${client}.`
        : e.via === "auto" ? `Booked ${e.firstName} for ${client}.`
        : e.via === "approval" ? `You confirmed ${e.firstName}; booked for ${client}.`
        : `No reply in time, so ${e.firstName} was booked for ${client}, as your rule says.`);
      break;
    }
    case "campaign.escalated":
      s = { ...s, status: setStatus(s, "ESCALATED"), escalation: s.escalation ?? { reason: e.reason, at: e.at } };
      line(ESCALATION_TEXT[e.reason]);
      break;
    case "campaign.partial_pending":
      s = { ...s, status: setStatus(s, "PARTIAL_PENDING") };
      line(e.together ? `${joinNames(e.together)} cover the whole shift between them. You decide.` : "Only parts of the shift are offered. You decide how to split it.");
      break;
    case "campaign.unfilled":
      s = { ...s, status: setStatus(s, "UNFILLED"), pending: null, closedAt: s.closedAt ?? e.at };
      line("The shift started without cover.");
      break;
    case "campaign.cancelled":
      {
        // A hold ends with the campaign: the held lane shows it was released (the hold-ended call is a follow-up).
        const held = s.pending?.attemptId ?? null;
        s = {
          ...s, status: setStatus(s, "CANCELLED"), pending: null, closedAt: s.closedAt ?? e.at,
          cancel: s.cancel ?? { by: e.by ?? null, reason: e.reason ?? null, at: e.at },
          lanes: held ? mapLane(s, held, (l) => ({ ...l, state: "released", reason: LOST_RACE_REASON.withdrawn })) : s.lanes,
        };
      }
      line(e.by === "scheduler" ? "The scheduler stopped the calls." : e.by === "system" ? (e.reason ? `Covered stopped the calls: ${e.reason}.` : "Covered stopped the calls.")
        : e.by === undefined ? "This call-out was stopped." // who stopped it is unknown: claim nothing
        : s.callout?.firstName ? `${s.callout.firstName} took the call-out back; the shift stays ${s.callout.firstName}'s.` : "The caller took the call-out back; the shift stays theirs.");
      break;
    case "campaign.handed_off":
      s = { ...s, status: setStatus(s, "HANDED_OFF"), closedAt: s.closedAt ?? e.at };
      line(`Handed to ${e.to}.`);
      break;
    case "callout.update":
      s = { ...s, callerHears: { text: e.text, at: e.at } };
      break;
    case "followup.planned":
      s = { ...s, followups: [...s.followups, { kind: e.kind, to: e.to, line: e.line, at: e.at }] };
      line(FOLLOWUP_TEXT[e.kind](e.to, e.line));
      break;
    case "caregiver.opted_out":
      s = { ...s, optedOut: s.optedOut.includes(e.caregiverId) ? s.optedOut : [...s.optedOut, e.caregiverId] };
      break;
    case "scheduler.flag":
      s = { ...s, flags: [...s.flags, { at: e.at, text: e.text }] };
      line(e.text);
      break;
    case "rule.proposed":
      s = { ...s, proposals: [...s.proposals, { proposalId: e.proposalId, caregiverId: e.caregiverId, firstName: e.firstName, sentence: e.sentence }] };
      line(`Suggested a rule after ${e.firstName}'s call: ${e.sentence.replace(/\.?$/, ".")} It is not in use.`);
      break;
  }
  return s;
}

export function foldEvents(events: readonly CampaignEvent[], from: BoardState = initialBoardState()): BoardState {
  const own: FoldScratch = { index: new Map() };
  let s: BoardState = { ...from, timeline: [...from.timeline], lanes: [...from.lanes] };
  for (const e of [...events].sort((a, b) => a.id - b.id)) s = step(s, e, own);
  return s;
}

/**
 * The Board after each prefix of `events`, in the order given: element i is foldEvents(events.slice(0, i + 1)). Runs in
 * one pass when the ids never go down (every recorded run), instead of a fold per prefix (the landing's per-step words
 * folded its run once per event on load).
 */
export function foldPrefixes(events: readonly CampaignEvent[]): BoardState[] {
  if (!events.every((e, i) => i === 0 || events[i - 1]!.id <= e.id)) return events.map((_, i) => foldEvents(events.slice(0, i + 1)));
  const out: BoardState[] = [];
  let s = initialBoardState();
  for (const e of events) out.push((s = reduceBoard(s, e)));
  return out;
}

/** The Board as it looked at `at` (replay): the id-ordered events up to the first one after `at` (C10). */
export function boardAt(events: readonly CampaignEvent[], at: string): BoardState {
  const t = Date.parse(at);
  const sorted = [...events].sort((a, b) => a.id - b.id);
  const cut = sorted.findIndex((e) => Date.parse(e.at) > t);
  return foldEvents(cut < 0 ? sorted : sorted.slice(0, cut));
}

/** How long the shift has been open (or was open, once closed). */
export function timeOpenMs(s: BoardState, now: Date): number {
  if (!s.openedAt) return 0;
  return (s.closedAt ? Date.parse(s.closedAt) : now.getTime()) - Date.parse(s.openedAt);
}

/** A lane's running clock: stops when the call ends. */
export function laneElapsedMs(l: Lane, now: Date): number {
  return (l.endedAt ? Date.parse(l.endedAt) : now.getTime()) - Date.parse(l.startedAt);
}

/** Milliseconds until the escalation deadline (negative once passed), or null when there is none or the campaign is over. */
export function escalationCountdownMs(s: BoardState, now: Date): number | null {
  if (!s.escalateAt || isTerminal(s.status)) return null;
  return Date.parse(s.escalateAt) - now.getTime();
}
