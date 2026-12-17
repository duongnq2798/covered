import type { BoardState, Lane } from "@shared/board-reducer";
import { clockTime } from "../lib/format";

const HOUR = 3_600_000;

/**
 * An hour after this run's shift starts, as it is said: "9 a.m.", "10:30 a.m.". Each run's shift has its own start
 * (a fixed "9" was wrong for a 10 a.m. shift), so this is read from the Board. Null with no shift yet, or when an hour
 * late would leave no part of the shift to take. Plain spaces: the words go into the chat as the judge's reply.
 */
export function lateStart(board: BoardState | null): string | null {
  const sh = board?.shift;
  if (!board || !sh) return null;
  const at = Date.parse(sh.startAt) + HOUR;
  if (!(at < Date.parse(sh.endAt))) return null;
  return clockTime(new Date(at).toISOString(), board.tz).replace(/:00(?=\s)/, "").replace(/\u00A0/g, " ");
}

/** The three quick replies (spec §4); the late arrival only when this run's shift leaves room for one. */
export function quickReplies(board: BoardState | null): string[] {
  const late = lateStart(board);
  return ["Yes, I can take it", ...(late ? [`I can only come at ${late}`] : []), "No, sorry"];
}

export const COACH = {
  partial: "Covered checks the rules before it agrees to part of a shift.",
  won: "That booking is real in this run: watch the Board.",
  declined: "Watch Covered move on to the next people.",
} as const;

/**
 * One hint under Minh's chat (spec §4), read only from the Board. "Booked" only once accept_shift has won: the lane is
 * won and the Board's receipt names this attempt. Quiet before Covered's offer, after the judge has answered it with
 * no outcome yet, and on a call that never connected or failed.
 */
export function coachLine(board: BoardState, minh: Lane | null): string | null {
  if (!minh || !minh.answeredAt || minh.state === "failed") return null;
  if (minh.state === "won" && board.receipt?.attemptId === minh.attemptId) return COACH.won;
  if (minh.state === "declined") return COACH.declined;
  if (minh.state === "partial" || board.partialOffers.some((o) => o.attemptId === minh.attemptId && o.status === "open")) return COACH.partial;
  if (minh.endedAt) return null;
  const offered = minh.turns.some((t) => t.speaker === "agent");
  const replied = minh.decisiveLine !== undefined || minh.turns.some((t) => t.speaker === "person");
  if (!offered || replied) return null;
  const late = lateStart(board);
  // "a.m."/"p.m." ends the sentence: one full stop.
  return late ? `Ask where it is, or say you can only come at ${late}${late.endsWith(".") ? "" : "."}` : "Ask where it is.";
}
