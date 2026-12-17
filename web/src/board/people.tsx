import { isTerminal, LIVE_LANE_STATES, type BoardState, type Lane } from "@shared/board-reducer";
import { useRef } from "react";
import { Avatar } from "../ui/avatar";
import { CrossfadeWord } from "../ui/crossfade-word";
import type { RunSource } from "../ui/source-label";
import { UntrustedText } from "../ui/untrusted-text";
import { keepNumberWithUnit, personLook, personState, plainReason, REOFFER_REASON } from "../words/vocabulary";
import s from "./people.module.css";
import { useFlip } from "./use-flip";

/**
 * The words that decided a person's call: the engine's `Lane.decisiveLine` (their latest words while the call was still
 * undecided, frozen once it was decided, so a yes survives `turns` keeping only the last three) and `decisiveAt`, when
 * they said it (ruling C2). A voicemail greeting is never a decisive line (the reducer never sets one for it).
 */
export function saidLine(l: Lane): { text: string; at: string | null } | null {
  return l.decisiveLine ? { text: l.decisiveLine, at: l.decisiveAt ?? null } : null;
}

/** Present tense while a phone is ringing or a call is open; past tense once nothing is (filled, held, escalated, ended). */
export function peopleHeading(b: BoardState): string {
  // A phone still ringing or a call still open is present tense, even after an escalation (a re-offer, owner 2026-12-12).
  const live = b.lanes.some((l) => LIVE_LANE_STATES.includes(l.state));
  return isTerminal(b.status) || (b.status === "ESCALATED" && !live) || (b.lanes.length > 0 && !live) ? "Who Covered called" : "Who we're calling";
}

/** Winner first once the shift is covered (the moment of covering, Task 11); otherwise wave, then rank. */
export function orderLanes(b: BoardState): Lane[] {
  const byRank = [...b.lanes].sort((a, c) => a.wave - c.wave || a.rank - c.rank);
  const won = b.status === "FILLED" ? b.receipt?.attemptId : null;
  return won ? [...byRank.filter((l) => l.attemptId === won), ...byRank.filter((l) => l.attemptId !== won)] : byRank;
}

/**
 * "Who we're calling" (spec §3.5): people, not lanes. Each row is an initial, the name, the one reason they were
 * chosen, the status in words with its glyph, and their deciding words in their own voice. A row moves only when its
 * data-state changes.
 */
export function People({ board, source, snapping }: { board: BoardState; source: RunSource; snapping: boolean }) {
  const booking = { status: board.status, receipt: board.receipt };
  const lanes = orderLanes(board);
  const list = useRef<HTMLOListElement>(null);
  useFlip(list, lanes.map((l) => l.attemptId), snapping);
  const choosing = board.status === "CREATED" || board.status === "RANKING";
  return (
    <section className={s.people} aria-labelledby="people-heading">
      <h2 id="people-heading">{peopleHeading(board)}</h2>
      {lanes.length === 0 ? <p className={s.none}>{choosing ? "Choosing who to call…" : "Nobody was called."}</p> : (
        <ol ref={list} className={s.rows}>
          {lanes.map((l) => {
            const look = personLook(l, booking);
            const state = personState(l, booking);
            // A second call says why it is a second call, not the ranking reason the first row already shows.
            const reason = l.reoffer ? null : board.candidates.find((c) => c.caregiverId === l.caregiverId)?.reasons[0];
            const why = l.reoffer ? REOFFER_REASON : null;
            const said = saidLine(l);
            // Only words the person said are quoted. A decline's reason is the model's summary, never set in their voice (final review I4).
            const quote = said?.text ?? null;
            return (
              <li key={l.attemptId} className={s.row} data-state={state} data-key={l.attemptId}>
                <Avatar name={l.firstName} tone={look.tone} />
                <span className={s.who}>
                  <strong className={s.name}><UntrustedText text={l.firstName} max={40} /></strong>
                  {reason || why || (source === "sim" && l.playedByAi) ? (
                    <span className={s.reason}>
                      {/* plainReason cleans; cleaning again would fold its no-break spaces. */}
                      {reason ? <bdi>{keepNumberWithUnit(plainReason(reason))}</bdi> : why}
                      {(reason || why) && source === "sim" && l.playedByAi ? " · " : null}
                      {source === "sim" && l.playedByAi ? "Played by AI" : null}
                    </span>
                  ) : null}
                </span>
                <CrossfadeWord word={look.word} glyph={look.glyph} tone={look.tone} className={s.word} />
                {quote ? <q className={s.said}><UntrustedText text={quote} max={160} voice="human" glue /></q> : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
