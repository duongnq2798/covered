import { LIVE_LANE_STATES, type BoardState } from "@shared/board-reducer";
import { cx } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { cleanUntrusted } from "../ui/untrusted-text";
import { ROSTER_LOOK, ROSTER_STATES, rosterGeometry, rosterLabel, rosterState, type RosterState } from "./roster";
import s from "./roster-strip.module.css";
import { bookedNames } from "./booking-facts";

const TONE: Partial<Record<RosterState, string>> = { covered: "covered", open: "open", dialing: "open", partial: "open", escalated: "escalated" };

/**
 * The gap in the roster (spec §2.1): this shift on its hour axis, drawn in its state, with glyph and word beside it.
 * `word={false}` leaves the word out where the status is already said in words right above (the Board's shift card).
 */
export function RosterStrip({ board, compact = false, word = true }: { board: BoardState; compact?: boolean; word?: boolean }) {
  const g = rosterGeometry(board);
  if (!g) return null;
  const state = rosterState(board);
  const look = ROSTER_LOOK[state];
  const live = board.lanes.filter((l) => LIVE_LANE_STATES.includes(l.state)).length;
  const raw = state === "covered" ? board.receipt && bookedNames(board.receipt) : state === "dialing" ? `Calling ${live}` : board.shift?.clientName;
  const inBlock = raw ? cleanUntrusted(raw, state === "covered" ? 85 : 60) : undefined;
  return (
    <figure className={cx(s.strip, compact && s.compact, !word && s.bare)} role="img" aria-label={rosterLabel(board)} data-snap-target="roster">
      <div className={s.track} aria-hidden="true">
        {g.ticks.map((t, i) => (
          <span key={i} className={s.tick} data-tick="" data-first={i === 0 ? "" : undefined} data-last={i === g.ticks.length - 1 ? "" : undefined} style={{ left: `${t.leftPct}%` }}>{t.label}</span>
        ))}
        <span key={state} className={s.block} data-roster-state={state} data-state={state} title={inBlock} style={{ left: `${g.block.leftPct}%`, width: `${g.block.widthPct}%` }}>
          {state === "covered" ? <Glyph name="check" /> : null}
          {/* Cut with an ellipsis where the block is narrow (a short shift, a big font); the whole words are the block's title. */}
          <span className={s.blockLabel} data-ellipsis="">{inBlock}</span>
        </span>
        {g.partial.map((p, i) => <span key={i} className={s.hatch} data-roster-hatch="" style={{ left: `${p.leftPct}%`, width: `${p.widthPct}%` }} />)}
      </div>
      {word ? (
        <span key={state} className={s.word} data-state={state} data-tone={TONE[state]} aria-hidden="true">
          <Glyph name={look.glyph} />
          {look.word}
        </span>
      ) : null}
    </figure>
  );
}

export function RosterLegend() {
  return (
    <ul className={s.legend} aria-label="Roster states">
      {ROSTER_STATES.map((state) => (
        <li key={state}>
          <span className={s.swatch} data-roster-state={state} aria-hidden="true" />
          <Glyph name={ROSTER_LOOK[state].glyph} />
          {ROSTER_LOOK[state].word}
        </li>
      ))}
    </ul>
  );
}