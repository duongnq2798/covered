import { boardAt, type BoardState } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import { DURATION } from "../motion";
import { cleanUntrusted } from "../ui/untrusted-text";

export interface ReplayTimeline { startMs: number; durationMs: number; fillAtMs: number | null; marks: { atMs: number; label: string }[] }

/**
 * The run's span is the earliest to the latest instant any event names (ruling P11), not the first and last event by
 * id: a log whose later id carries an earlier time still ends with its last event reached. Times that cannot be read
 * are ignored. With no readable event, or all at one instant, the duration is 0 and the page shows no slider.
 * Plain loops, never spreads into Math.min/max: a log of 130k events would overflow the stack.
 */
export function replayTimeline(events: readonly CampaignEvent[]): ReplayTimeline {
  let startMs = Infinity;
  let endMs = -Infinity;
  for (const e of events) {
    const ms = Date.parse(e.at);
    if (!Number.isFinite(ms)) continue;
    if (ms < startMs) startMs = ms;
    if (ms > endMs) endMs = ms;
  }
  if (startMs === Infinity) return { startMs: 0, durationMs: 0, fillAtMs: null, marks: [] };
  const marks: ReplayTimeline["marks"] = [];
  let fillAtMs: number | null = null;
  for (const e of events) {
    const ms = Date.parse(e.at);
    if (!Number.isFinite(ms)) continue;
    const atMs = ms - startMs;
    if (e.type === "shift.filled") {
      fillAtMs = fillAtMs === null ? atMs : Math.min(fillAtMs, atMs);
      marks.push({ atMs, label: `Booked ${cleanUntrusted(String(e.firstName), 40)}` });
    } else if (e.type === "campaign.escalated") {
      marks.push({ atMs, label: "Needs you" });
    }
  }
  marks.sort((a, b) => a.atMs - b.atMs);
  return { startMs, durationMs: endMs - startMs, fillAtMs, marks };
}

/** The Board at `positionMs` into the run: the same reducer and components as live (spec §3.5). `now` is the replayed instant, never the device clock. */
export function replayFrame(events: readonly CampaignEvent[], t: ReplayTimeline, positionMs: number): { board: BoardState; now: Date } {
  const now = new Date(t.startMs + positionMs);
  return { board: boardAt(events, now.toISOString()), now };
}

/**
 * The Snap plays for a booking that playback crosses: playing, inside the 1.2 s after it, and (when `playedFromMs` is
 * given) started before the booking, so pressing Play inside the window shows no truncated Snap (ruling M7).
 */
export function isSnapping(t: ReplayTimeline, positionMs: number, playing: boolean, playedFromMs?: number): boolean {
  if (!playing || t.fillAtMs === null) return false;
  if (playedFromMs !== undefined && playedFromMs >= t.fillAtMs) return false;
  return positionMs >= t.fillAtMs && positionMs < t.fillAtMs + DURATION.snap;
}
