import type { BoardState, LaneState } from "@shared/board-reducer";
import type { CampaignStatus, ReasonCategory } from "@shared/events";
import type { GlyphName } from "./glyph";

/**
 * Covered stopped calls it had placed (rulings R23, R27): a system stop with at least one call. A system stop before any
 * call (closeStale) stopped no call, so it keeps "Called off".
 */
export const coveredStoppedCalls = (b: BoardState): boolean => b.status === "CANCELLED" && b.cancel?.by === "system" && b.lanes.length > 0;

/** live = on a call now (dawn), good = covered (green), bad = escalated or failed (alert), wait = needs someone, quiet = ended. */
export type Tone = "live" | "good" | "bad" | "wait" | "quiet";
export interface StateLook { word: string; glyph: GlyphName; tone: Tone }

// Every state has a glyph and a word (spec §2.4); colour only repeats what they already say.
// Record<Union, ...> makes the compiler reject a missing key when the engine adds a state.
export const LANE_STATE: Record<LaneState, StateLook> = {
  dialing: { word: "Ringing…", glyph: "ring", tone: "live" },
  ringing: { word: "Ringing…", glyph: "ring", tone: "live" },
  talking: { word: "Talking…", glyph: "talk", tone: "live" },
  machine: { word: "Leaving a message…", glyph: "voicemail", tone: "live" },
  won: { word: "Covered", glyph: "check", tone: "good" },
  held: { word: "Waiting for you to confirm", glyph: "hourglass", tone: "wait" },
  released: { word: "Hold ended", glyph: "stopped", tone: "quiet" },
  declined: { word: "Couldn't make it", glyph: "declined", tone: "quiet" },
  partial: { word: "Can do part of it", glyph: "hatch", tone: "wait" },
  opted_out: { word: "Asked not to be called", glyph: "strike", tone: "quiet" },
  lost_race: { word: "Someone else took it first", glyph: "stopped", tone: "quiet" },
  ineligible: { word: "Can't take it under your rules", glyph: "ban", tone: "quiet" },
  no_answer: { word: "No answer", glyph: "unreached", tone: "quiet" },
  busy: { word: "Line busy", glyph: "unreached", tone: "quiet" },
  voicemail: { word: "Left a message", glyph: "unreached", tone: "quiet" },
  hung_up: { word: "Hung up", glyph: "hangup", tone: "quiet" },
  cancelled: { word: "Not needed anymore", glyph: "stopped", tone: "quiet" },
  failed: { word: "Call didn't go through", glyph: "cross", tone: "bad" },
  no_response: { word: "No answer", glyph: "unreached", tone: "quiet" },
  talk_limit: { word: "Call ran long", glyph: "clock", tone: "quiet" },
};

// A yes is not a booking until the receipt exists, so "Covered" waits for it.
export const SAID_YES: StateLook = { word: "Said yes", glyph: "talk", tone: "wait" };

/** The look of a lane: a lane in `won` shows "Said yes" until it holds the receipt (`laneBooked` from bookingFacts), then "Covered". */
export function laneStateLook(state: LaneState, laneBooked: boolean): StateLook {
  return state === "won" && !laneBooked ? SAID_YES : LANE_STATE[state];
}

export const CAMPAIGN_STATUS: Record<CampaignStatus, StateLook> = {
  CREATED: { word: "Starting", glyph: "dot", tone: "live" },
  RANKING: { word: "Choosing who to call", glyph: "clock", tone: "live" },
  DIALING: { word: "Calling", glyph: "ring", tone: "live" },
  PENDING_APPROVAL: { word: "Waiting for you to confirm", glyph: "hourglass", tone: "wait" },
  PARTIAL_PENDING: { word: "Part of it is offered", glyph: "hatch", tone: "wait" },
  FILLED: { word: "Covered", glyph: "check", tone: "good" },
  ESCALATED: { word: "Needs you", glyph: "person", tone: "bad" },
  HANDED_OFF: { word: "Handed to a person", glyph: "person", tone: "quiet" },
  CANCELLED: { word: "Called off", glyph: "strike", tone: "quiet" },
  UNFILLED: { word: "Not covered", glyph: "cross", tone: "bad" },
};

/** The scheduler sees the call-out reason; the family never does (spec §4.2 commitment 6). */
export const REASON_WORD: Record<ReasonCategory, string> = {
  sick: "Called in sick",
  family: "Family matter",
  transport: "No transport",
  other: "Can't make it",
};

/** What happened to a call that ended quietly. Shape encodes the group; the word gives the exact state. */
export type QuietGroup = "said_no" | "asked_to_stop" | "not_reached" | "stopped_by_covered" | "not_allowed" | "call_ended" | "time_limit";
export type QuietLaneState =
  | "declined" | "opted_out" | "no_answer" | "busy" | "no_response" | "voicemail"
  | "cancelled" | "released" | "lost_race" | "ineligible" | "hung_up" | "talk_limit";

export const QUIET_GROUP: Record<QuietLaneState, QuietGroup> = {
  declined: "said_no",
  opted_out: "asked_to_stop",
  no_answer: "not_reached", busy: "not_reached", no_response: "not_reached", voicemail: "not_reached",
  cancelled: "stopped_by_covered", released: "stopped_by_covered", lost_race: "stopped_by_covered",
  ineligible: "not_allowed",
  hung_up: "call_ended",
  talk_limit: "time_limit",
};

export const GROUP_GLYPH: Record<QuietGroup, GlyphName> = {
  said_no: "declined",
  asked_to_stop: "strike",
  not_reached: "unreached",
  stopped_by_covered: "stopped",
  not_allowed: "ban",
  call_ended: "hangup",
  time_limit: "clock",
};
