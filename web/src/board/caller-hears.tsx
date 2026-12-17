import type { BoardState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import { callerLine } from "../words/vocabulary";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./panels.module.css";

/** The "Lan hears" ticker: the latest line the caller hears (spec §3.1). Fixed height, so the column never jumps. */
export function CallerHears({ board }: { board: BoardState }) {
  const who = board.callout ? cleanUntrusted(board.callout.firstName, 40) : "The caller";
  // A callback that is only planned is what the caller WILL hear, and has no time yet (L2).
  const line = callerLine(board);
  return (
    <section className={s.ticker} aria-labelledby="hears-heading">
      <h2 id="hears-heading" className={s.sub}>{line?.planned ? `${who} will hear` : `${who} hears`}</h2>
      {line ? (
        <>
          <p><UntrustedText text={line.text} max={200} glue /></p>
          {line.planned ? null : <time dateTime={line.at}>{clockTime(line.at, board.tz)}</time>}
        </>
      ) : <p>Nothing yet.</p>}
    </section>
  );
}
