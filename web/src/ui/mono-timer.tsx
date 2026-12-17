import { timeOpenMs, type BoardState } from "@shared/board-reducer";
import { cx, formatDuration, isoDuration } from "../lib/format";
import { humanDuration } from "../words/vocabulary";
import s from "./mono-timer.module.css";
import { coveredStoppedCalls } from "./state-words";

export interface TimerReading { label: string; ms: number; frozen: boolean }

/** "Time open 0:38" while the shift is open; it freezes into "Covered in 0:41" (spec §3.1) or names how it ended. */
export function timerReading(b: BoardState, now: Date): TimerReading {
  // Clamped: a clock that reads before the start (skew, replay scrubbing) shows 0:00, never a negative time.
  const ms = Math.max(0, timeOpenMs(b, now));
  const status = b.status;
  switch (status) {
    case "FILLED": return { label: "Covered in", ms: Math.max(0, b.receipt?.timeToFillMs ?? ms), frozen: true };
    case "CANCELLED": return { label: coveredStoppedCalls(b) ? "Calls stopped after" : "Called off after", ms, frozen: true };
    case "UNFILLED": return { label: "Not covered after", ms, frozen: true };
    case "HANDED_OFF": return { label: "Handed to a person after", ms, frozen: true };
    case "CREATED": case "RANKING": case "DIALING": case "PENDING_APPROVAL": case "PARTIAL_PENDING": case "ESCALATED":
      return { label: "Open for", ms, frozen: false };
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

export function MonoTimer({ board, now, size = "hero" }: { board: BoardState; now: Date; size?: "hero" | "compact" }) {
  const r = timerReading(board, now);
  return (
    <p className={cx(s.timer, size === "compact" && s.compact)} data-frozen={r.frozen} data-status={board.status}>
      <span className={s.label}>{r.label}</span>
      {/* The clock face gets its unit from CSS ("min", "h"); a screen reader reads the duration in words instead. */}
      <time className={cx("voice-machine", s.value)} dateTime={isoDuration(r.ms)} title={humanDuration(r.ms)} aria-label={humanDuration(r.ms)} data-unit={r.ms >= 3_600_000 ? "h" : "min"}>{formatDuration(r.ms)}</time>
    </p>
  );
}
