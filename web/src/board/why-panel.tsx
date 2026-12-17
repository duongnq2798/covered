import { isTerminal, type BoardState } from "@shared/board-reducer";
import type { CandidateView } from "@shared/events";
import { UntrustedText } from "../ui/untrusted-text";
import { keepNumberWithUnit, notCalledLine, plainReason } from "../words/vocabulary";
import s from "./panels.module.css";
import { ESCALATION_WORD } from "./words";

export { RULE_LABEL } from "./words";

const SHOWN = 6;

function Ranked({ list, called, label }: { list: CandidateView[]; called: ReadonlySet<string>; label: string }) {
  return (
    <ol className={s.ranked} aria-label={label}>
      {list.map((c) => (
        <li key={c.caregiverId}>
          <span className={s.rank}>{c.rank}</span>
          <span>
            <strong><UntrustedText text={c.firstName} max={40} /></strong>
            {/* plainReason cleans each reason; it is not cleaned again, which would fold its no-break spaces ("8:00 a.m."). */}
            {c.reasons.length > 0 ? <bdi className={s.why}>{`: ${c.reasons.map((r) => keepNumberWithUnit(plainReason(r))).join(", ")}`}</bdi> : null}
            {called.has(c.caregiverId) ? <span className={s.called}> · called</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * "Why these people" (spec §3.5): who Covered would call first and why, who needs your OK before a call, and who was
 * not called, each as a sentence ("Tuan: would reach 42 hours"). The rule's engine name stays in Technical details.
 */
export function WhyPanel({ board }: { board: BoardState }) {
  const called = new Set(board.lanes.map((l) => l.caregiverId));
  const ranked = [...board.candidates].sort((a, b) => a.rank - b.rank);
  const ranking = ranked.length > 0 || board.excluded.length > 0 || board.needsApproval.length > 0;
  // No list and no call: nothing shows a ranking happened. A late call-out (shift_already_started) or a campaign that
  // ended with nobody called must not show lists that were never computed.
  const nobodyCalled = !ranking && board.lanes.length === 0 && (board.escalation?.reason === "shift_already_started" || isTerminal(board.status));
  return (
    <section className={s.panel} aria-labelledby="why-heading">
      <h2 id="why-heading">Why these people</h2>
      {nobodyCalled ? (
        <>
          <p className={s.sub}>Nobody was called.</p>
          {board.escalation ? <p className={s.sub}>{`${ESCALATION_WORD[board.escalation.reason]}.`}</p> : null}
        </>
      ) : !ranking ? <p className={s.sub}>Covered is still checking who can go.</p> : (
        <>
          <h3>Best first</h3>
          {ranked.length === 0 ? <p className={s.sub}>Nobody can be called under your rules.</p> : (
            <Ranked list={ranked.slice(0, SHOWN)} called={called} label="Best first" />
          )}
          {ranked.length > SHOWN ? (
            <details className={s.more}>
              <summary>{`Show the other ${ranked.length - SHOWN}`}</summary>
              <Ranked list={ranked.slice(SHOWN)} called={called} label="The others who can go" />
            </details>
          ) : null}
          {board.needsApproval.length > 0 ? (
            <>
              <h3>Needs your OK first</h3>
              <ul className={s.sentences} aria-label="Needs your OK first">
                {board.needsApproval.map((n) => <li key={n.caregiverId}><bdi>{keepNumberWithUnit(notCalledLine(n.firstName, n.reasons.join(", ")))}</bdi></li>)}
              </ul>
            </>
          ) : null}
          {board.excluded.length > 0 ? (
            <>
              <h3>Not called</h3>
              <ul className={s.sentences} aria-label="Not called">
                {board.excluded.map((e) => <li key={e.caregiverId}><bdi>{keepNumberWithUnit(notCalledLine(e.firstName, e.reason))}</bdi></li>)}
              </ul>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
