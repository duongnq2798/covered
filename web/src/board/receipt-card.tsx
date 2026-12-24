import type { BoardState } from "@shared/board-reducer";
import type { FilledVia, FollowupKind } from "@shared/events";
import type { Ref } from "react";
import { clockTime } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import { humanDuration, keepNumberWithUnit } from "../words/vocabulary";
import s from "./panels.module.css";
import { bookedNames } from "./booking-facts";

/** "…at 5:02 a.m." already ends the sentence: never print "a.m..". */
const sentence = (t: string) => (t.endsWith(".") ? t : `${t}.`);

const VIA: Record<FilledVia, string> = {
  auto: "Booked automatically on the first yes",
  approval: "You confirmed it",
  timeout: "Booked when the time to confirm ran out, as your rule says",
};

/** What the scheduler is told we will do, per kind of follow-up. A Record, so a new engine kind fails the build here. */
export const FOLLOWUP_LABEL: Record<FollowupKind, (to: string) => string> = {
  family: (to) => `Let ${to} know`,
  callback: (to) => `Call ${to} back`,
  replacement: (to) => `Call ${to} back to confirm`,
  hold_released: (to) => `Tell ${to} the hold ended`,
};

/**
 * Appears only once shift.filled is stored: the booking row exists (spec §2.2 "done"). The booking in words: when, how
 * long after the call-out, and how; then what Covered does next, with the words it will say. The booking id is a machine
 * word and lives in Technical details.
 */
export function ReceiptCard({ board, headingRef }: { board: BoardState; headingRef?: Ref<HTMLHeadingElement> }) {
  const r = board.receipt;
  if (!r || !board.shift) return null;
  const caller = board.callout ? cleanUntrusted(board.callout.firstName, 40) : null;
  const after = r.timeToFillMs !== null ? `, ${humanDuration(r.timeToFillMs)} after ${caller ?? "the call-out"}${caller ? " called" : ""}` : "";
  return (
    <section className={s.receipt} aria-labelledby="receipt-heading" data-receipt="">
      <h2 id="receipt-heading" tabIndex={-1} ref={headingRef}>
        <Glyph name="check" size={20} />{`Booked: ${bookedNames(r)} for ${cleanUntrusted(board.shift.clientName, 60)}`}
      </h2>
      <p className={s.lead}>{keepNumberWithUnit(sentence(`Booked at ${clockTime(r.bookedAt, board.tz)}${after}`))}</p>
      {r.parts ? (
        <ul className={s.sub} aria-label="Who does which hours">
          {r.parts.map((p) => <li key={p.attemptId}>{`${cleanUntrusted(p.firstName, 40)}, ${clockTime(p.startAt, board.tz)}–${clockTime(p.endAt, board.tz)}`}</li>)}
        </ul>
      ) : null}
      <p className={s.sub}>{r.parts ? "Booked automatically: their hours cover the whole shift." : `${VIA[r.via]}.`}</p>
      {board.followups.length > 0 ? (
        <>
          <h3>Next</h3>
          <ul className={s.followups} aria-label="Next">
            {/* Index keys: two follow-ups of one kind can share a timestamp. */}
            {board.followups.map((f, i) => (
              <li key={i}>
                <strong><UntrustedText text={FOLLOWUP_LABEL[f.kind](cleanUntrusted(f.to, 40))} max={80} /></strong>
                <q><bdi>{keepNumberWithUnit(cleanUntrusted(f.line, 200))}</bdi></q>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
