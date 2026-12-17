import { isTerminal, LIVE_LANE_STATES, type BoardState } from "@shared/board-reducer";
import type { ReactNode } from "react";
import { clockTime } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { MonoTimer } from "../ui/mono-timer";
import { SourceLabel, type RunSource } from "../ui/source-label";
import { CAMPAIGN_STATUS, coveredStoppedCalls, REASON_WORD } from "../ui/state-words";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./board.module.css";
import { RosterStrip } from "./roster-strip";
import { escalationLines } from "./words";
import { SYSTEM_CANCEL_SHIFT_ENDED } from "@shared/events";

const DAY = new Map<string, Intl.DateTimeFormat>();
/** "Thu" in the shift's own zone. */
function weekday(iso: string, tz: string): string {
  let f = DAY.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" });
    DAY.set(tz, f);
  }
  return f.format(new Date(iso));
}

/** The status in words (spec §3.5): what is happening now, with names, never an engine word. */
export function shiftStatusLine(b: BoardState): string {
  switch (b.status) {
    case "CREATED": case "RANKING": return "Choosing who to call";
    case "DIALING": {
      const n = b.lanes.filter((l) => LIVE_LANE_STATES.includes(l.state)).length;
      return n > 0 ? `Calling ${n} ${n === 1 ? "person" : "people"}` : "Calling";
    }
    case "PENDING_APPROVAL": return b.pending ? `Waiting for you to confirm ${cleanUntrusted(b.pending.firstName, 40)}` : "Waiting for you to confirm";
    case "PARTIAL_PENDING": return "Part of the shift is offered; you decide";
    // "Covered" only with the receipt (the booking row); a status alone never claims it.
    case "FILLED": return b.receipt ? `Covered by ${cleanUntrusted(b.receipt.firstName, 40)}` : "Booking in progress";
    case "ESCALATED": return b.escalation ? escalationLines(b, b.escalation.reason).headline : "Needs you";
    case "HANDED_OFF": return "Handed to a person";
    // Covered stopping the calls itself (a Try it run's limit, a restart) is not a call-out called off (ruling R23).
    case "CANCELLED": return coveredStoppedCalls(b) ? "Calls stopped" : "Called off";
    case "UNFILLED": return "Not covered: the shift started";
    default: {
      const unreachable: never = b.status;
      return unreachable;
    }
  }
}

/**
 * What a cancel means for the shift, from who ended it (review I2). Only the caller taking the call-out back leaves the
 * shift covered (the shift goes back to them), so only that is good news; the others, and a cancel that does not say
 * who ended it, say what happened and claim nothing.
 */
export function cancelLine(b: BoardState): { text: string; good: boolean; uncovered: boolean } | null {
  if (b.status !== "CANCELLED") return null;
  // No cancel record, or one that does not say who stopped it: unknown, so neutral and never good news.
  const c = b.cancel ?? { by: null, reason: null };
  if (c.by === null) return { text: "This call-out was stopped.", good: false, uncovered: false };
  if (c.by === "caller") return { text: "No open shifts", good: true, uncovered: false };
  if (c.by === "scheduler") return { text: "You cancelled this call-out.", good: false, uncovered: false };
  if (c.reason === SYSTEM_CANCEL_SHIFT_ENDED) return { text: "The shift ended before anyone was booked.", good: false, uncovered: true };
  return { text: c.reason ? `Covered stopped the calls: ${cleanUntrusted(c.reason, 160)}.` : "Covered stopped the calls.", good: false, uncovered: false };
}

/**
 * "Next" (spec §3.5 gallery): computed only from the engine's own timer, `escalateAt` (the only timer the snapshot has;
 * there is no "next wave at", so it never promises more calls). Not while a yes waits for you (Needs you says that
 * deadline), and not once the time has passed.
 */
function nextLine(b: BoardState, now: Date): string | null {
  if (!b.escalateAt || b.escalation || isTerminal(b.status)) return null;
  if (b.status === "PENDING_APPROVAL" || b.status === "PARTIAL_PENDING") return null;
  if (now.getTime() >= Date.parse(b.escalateAt)) return null;
  return `Next: if nobody says yes by ${clockTime(b.escalateAt, b.tz)}, Covered passes it to you.`;
}

/**
 * The shift card (spec §3.5): the page's one h1. The header row holds what the data is (the source label) beside the
 * clock; then the client and hours, who can't make it, and the status in words. "Covered by …" comes only with the
 * receipt (shiftStatusLine's FILLED case). An uncovered shift is a hatched block that says so in words.
 */
export function ShiftCard({ board, now, source, sourceLabel, connection }: { board: BoardState; now: Date; source: RunSource; sourceLabel?: string; connection?: ReactNode }) {
  const covered = board.status === "FILLED" && board.receipt !== null;
  const look = board.status === "FILLED" && !covered ? CAMPAIGN_STATUS.PENDING_APPROVAL : CAMPAIGN_STATUS[board.status];
  const sh = board.shift;
  const next = nextLine(board, now);
  const cancel = cancelLine(board);
  return (
    <section className={s.shift} aria-label="Shift" data-state={board.status}>
      <div className={s.meta}>
        <SourceLabel source={source} label={sourceLabel} className={s.sourceTag} />
        {connection}
        <MonoTimer board={board} now={now} size="compact" />
      </div>
      <p className="eyebrow">{isTerminal(board.status) ? "Call-out" : "One open shift"}</p>
      <h1>
        {sh ? (
          <><UntrustedText text={sh.clientName} max={60} />{` · ${weekday(sh.startAt, board.tz)} ${clockTime(sh.startAt, board.tz)}–${clockTime(sh.endAt, board.tz)}`}</>
        ) : "Shift"}
      </h1>
      {board.callout ? (
        <p className={s.callout}><UntrustedText text={board.callout.firstName} max={40} />{` can't make it · ${REASON_WORD[board.callout.reason]}`}</p>
      ) : null}
      {/* The status in words with its glyph; green only when covered. It is the stamp the moment of covering settles. */}
      <p className={s.stamp} data-tone={look.tone} data-state={covered ? "covered" : "open"}>
        <Glyph name={look.glyph} size={20} />{shiftStatusLine(board)}
      </p>
      {cancel?.good ? (
        <p className={s.goodNews}><Glyph name="check" size={20} />{cancel.text}</p>
      ) : cancel ? (
        <>
          <p className={s.cancelled}>{cancel.text}</p>
          {cancel.uncovered ? <p className={s.uncovered} data-covered="false">Not covered</p> : null}
        </>
      ) : !covered && board.status !== "HANDED_OFF" && board.status !== "PENDING_APPROVAL" && board.status !== "PARTIAL_PENDING" ? (
        // While a yes waits for you, the stamp above already says so ("Waiting for you to confirm Minh"): the block
        // would say "not covered" a third time and push Needs you, with its hold control, below a phone's first screen.
        <p className={s.uncovered} data-covered="false">{board.status === "UNFILLED" ? "Not covered" : "Not covered yet"}</p>
      ) : null}
      {next ? <p className={s.next}>{next}</p> : null}
      {/* The stamp says the status in words: the strip draws it without repeating the word. */}
      <div className={s.roster}><RosterStrip board={board} word={false} /></div>
    </section>
  );
}
