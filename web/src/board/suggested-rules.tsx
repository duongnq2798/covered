import type { BoardState } from "@shared/board-reducer";
import { cleanUntrusted } from "../ui/untrusted-text";
import { keepNumberWithUnit, plainRule, SUGGESTION_STATUS } from "../words/vocabulary";
import s from "./panels.module.css";


/**
 * A rule the engine suggested after a call (review I3). Not in "Needs you": nobody can act on it here, so it is a
 * neutral card that says what it is, who it came from, and plainly that it is not in use, with no control that
 * pretends otherwise.
 */
export function SuggestedRules({ board }: { board: BoardState }) {
  if (board.proposals.length === 0) return null;
  const heading = board.proposals.length === 1 ? "Suggested rule" : "Suggested rules";
  return (
    <section className={s.panel} aria-labelledby="suggested-heading" data-suggestions="">
      <h2 id="suggested-heading">{heading}</h2>
      {board.proposals.map((p) => (
        <div key={p.proposalId} className={s.proposal}>
          <p className={s.sub}>{`Suggested after ${cleanUntrusted(p.firstName, 40)}'s call.`}</p>
          {/* plainRule cleans the engine's sentence; cleaning again would fold the no-break spaces in its times. */}
          <p className={s.rule}><bdi>{keepNumberWithUnit(plainRule(p.sentence))}</bdi></p>
        </div>
      ))}
      <p className={s.sub}>{SUGGESTION_STATUS}</p>
    </section>
  );
}
