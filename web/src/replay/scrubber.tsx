import { cx, formatDuration } from "../lib/format";
import { Glyph } from "../ui/glyph";
import s from "./scrubber.module.css";

/**
 * Play/pause and a native range slider in whole seconds (arrow keys step 1 s, the position is spoken as "0:12 of 0:28").
 * Nothing here is a live region: a ticking position must never be announced. The marks are decoration for sighted
 * readers (the Board's own status line names every state change), so they are hidden and never focusable.
 */
type Anchor = "start" | "centre" | "end";
interface MarkGroup { pct: number; anchor: Anchor; label: string; row: 0 | 1; maxPct: number }
const MERGE_WITHIN_PCT = 8;
const ROW_REM = 1.25;

/**
 * Marks sit under the track as text. Near the ends a label hangs inward (left-anchored below 10%, right-anchored above
 * 90%) so it never runs into the readout or the Play button; marks that share an instant or fall within 8% of the
 * group's first merge into one label (ruling M3). Neighbours alternate between two rows, and a label may take at most
 * half the gap to its neighbour in the same row (the rest is cut with an ellipsis), so labels never overlap.
 */
function groupMarks(marks: { atMs: number; label: string }[], durationMs: number): MarkGroup[] {
  const pct = (ms: number) => (durationMs > 0 ? Math.min(100, Math.max(0, (ms / durationMs) * 100)) : 0);
  const groups: { pct: number; labels: string[] }[] = [];
  for (const m of [...marks].sort((a, b) => a.atMs - b.atMs)) {
    const p = pct(m.atMs);
    const last = groups.at(-1);
    if (last && p - last.pct <= MERGE_WITHIN_PCT) last.labels.push(m.label);
    else groups.push({ pct: p, labels: [m.label] });
  }
  return groups.map((g, i) => {
    const anchor: Anchor = g.pct < 10 ? "start" : g.pct > 90 ? "end" : "centre";
    const row = groups.length > 1 ? ((i % 2) as 0 | 1) : 0;
    const before = groups[i - 2] ? (g.pct - groups[i - 2]!.pct) / 2 : Infinity; // same row, previous
    const after = groups[i + 2] ? (groups[i + 2]!.pct - g.pct) / 2 : Infinity;
    const maxPct = anchor === "start" ? Math.min(100 - g.pct, after)
      : anchor === "end" ? Math.min(g.pct, before)
      : 2 * Math.min(g.pct, 100 - g.pct, before, after);
    return { pct: g.pct, anchor, row, maxPct, label: g.labels.join(" · ") };
  });
}

export function Scrubber({ positionMs, durationMs, playing, onToggle, onSeek, marks = [], clock, label = "Position in the run" }: {
  positionMs: number; durationMs: number; playing: boolean; onToggle: () => void; onSeek: (ms: number) => void;
  marks?: { atMs: number; label: string }[]; clock?: string; label?: string;
}) {
  const max = Math.ceil(durationMs / 1000);
  const groups = groupMarks(marks, durationMs);
  // At the very end the thumb rests at the far right, not one step short of it.
  const value = positionMs >= durationMs ? max : Math.floor(positionMs / 1000);
  return (
    <div className={s.bar}>
      <button type="button" className={s.toggle} onClick={onToggle} aria-label={playing ? "Pause" : "Play"}>
        <Glyph name={playing ? "pause" : "play"} />
      </button>
      <div className={s.track}>
        <input
          type="range" min={0} max={max} step={1} value={value} aria-label={label}
          aria-valuetext={`${formatDuration(positionMs)} of ${formatDuration(durationMs)}`}
          onChange={(e) => onSeek(Number(e.currentTarget.value) * 1000)}
        />
        {marks.length ? (
          <ul className={s.marks} aria-hidden="true" style={{ height: `${(groups.some((g) => g.row === 1) ? 2 : 1) * ROW_REM}rem` }}>
            {/* Keyed by index: two groups can share a position (ruling D12). */}
            {groups.map((g, i) => {
              const side = g.anchor === "end" ? { right: `${100 - g.pct}%` } : { left: `${g.pct}%` };
              return <li key={i} data-anchor={g.anchor} data-row={g.row} style={{ ...side, top: `${g.row * ROW_REM}rem`, maxWidth: `${g.maxPct}%` }}>{g.label}</li>;
            })}
          </ul>
        ) : null}
      </div>
      <p className={s.readout}>
        <span className="voice-machine" data-duration>{formatDuration(positionMs)} / {formatDuration(durationMs)}</span>
        {clock ? <span className={cx("voice-machine", s.clock)} data-clock>{clock}</span> : null}
      </p>
    </div>
  );
}
