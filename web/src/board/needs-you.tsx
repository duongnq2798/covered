import type { BoardState, PendingHold } from "@shared/board-reducer";
import type { ReactNode } from "react";
import { clockTime } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./panels.module.css";
import { escalationLines } from "./words";

/**
 * The deadline and what happens at it, in words (spec §3.5). True to the engine: a "book" hold books the person at the
 * deadline if the rules still allow it; a "keep_waiting" hold simply stays (src/coordination/campaign.ts holdTimedOut).
 */
export function holdSentence(p: PendingHold, tz: string): string {
  const name = cleanUntrusted(p.firstName, 40);
  const then = p.onTimeout === "book" ? `Covered books ${name} if your rules still allow it` : "Covered keeps waiting for you";
  return `Covered is holding the shift for ${name}. If nobody confirms by ${clockTime(p.holdUntil, tz)}, ${then}.`;
}

/**
 * Something needs the scheduler (ruling B9): a hold, an escalation or a flag. A suggested rule is not one: nothing on
 * this page can turn it on, so it is its own neutral card (SuggestedRules, review I3).
 */
export function needsSomeone(b: BoardState): boolean {
  return b.pending !== null || (b.status === "ESCALATED" && b.escalation !== null) || b.flags.length > 0;
}

/**
 * "Needs you" (spec §3.5): only when something needs the scheduler (ruling B9). The Board page passes its approval card,
 * which carries the hold's deadline itself; a replay passes none, so the deadline is said here instead. The card keeps
 * one place in the tree whether or not anything else is shown, so its confirmed state ("Booked Minh at …") survives the
 * hold ending; with nothing needed and no card to show, the section is empty and the Board hides it.
 */
export function NeedsYou({ board, approval }: { board: BoardState; approval?: ReactNode }) {
  const needed = needsSomeone(board);
  if (!needed && approval === undefined) return null;
  const escalated = board.status === "ESCALATED" ? board.escalation : null;
  return (
    // aria-labelledby comes last: it is the one attribute that comes and goes, and React appends an added attribute, so
    // a live Board and a reloaded one write the same markup.
    <section className={s.needs} data-state={board.pending ? "hold" : escalated ? "escalated" : needed ? "notes" : "none"}
      aria-labelledby={needed ? "needs-heading" : undefined}>
      {needed ? <h2 id="needs-heading"><Glyph name="person" size={20} />Needs you</h2> : null}
      {board.pending && approval === undefined ? <p className={s.deadline}>{holdSentence(board.pending, board.tz)}</p> : null}
      {approval ?? null}
      {escalated ? <p className={s.lead}>{escalationLines(board, escalated.reason).sentence}</p> : null}
      {board.flags.length > 0 ? (
        <ul className={s.notes} aria-label="Notes for you">
          {/* Index keys: two flags can share a time and a sentence. */}
          {board.flags.map((f, i) => <li key={i}><UntrustedText text={f.text} max={240} /></li>)}
        </ul>
      ) : null}
    </section>
  );
}
