import type { TryReceipt } from "../shared/api.js";
import { bookedOn, coveredBy, foldEvents } from "../shared/board-reducer.js";
import type { CampaignEvent } from "../shared/events.js";
import { maskEvent, maskPhonesInText } from "../web/redact.js";
import type { RunRow } from "./runs-repo.js";

export interface TurnTiming { tPrompt: number; tFirstSend: number | null }

/** Nearest rank: sort ascending, then `sorted[ceil(q × n) − 1]`. p50 and p95 only with at least 2 turns; one turn is its own value. */
export function percentiles(values: number[]): TryReceipt["latency"] {
  const n = values.length;
  if (n === 0) return { turns: 0, p50Ms: null, p95Ms: null, singleMs: null };
  if (n === 1) return { turns: 1, p50Ms: null, p95Ms: null, singleMs: values[0]! };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.ceil(q * n) - 1]!;
  return { turns: n, p50Ms: at(0.5), p95Ms: at(0.95), singleMs: null };
}

/**
 * A run's receipt (spec §3.5): a fold of the stored events and the stored turn timings, nothing invented. The transcript
 * comes from every stored turn event of Minh's call (the Board keeps only a lane's last three).
 */
export function buildReceipt(i: { run: RunRow; events: CampaignEvent[]; turns: TurnTiming[]; tz: string;
  /** A call-in run: the words of the judge's own call to Covered. */
  words?: { heard: string | null; spoken: string; at: string }[] }): TryReceipt {
  // Every step's sentence is masked as the demo's events are (a reason is free text that can carry a number).
  const board = foldEvents(i.events.map(maskEvent));
  const minh = board.lanes.find((l) => l.firstName === "Minh")?.attemptId ?? null;
  const callIn = i.run.mode === "call_in";
  const won = board.receipt && (callIn || (minh !== null && bookedOn(board.receipt, minh))) ? board.receipt : null;
  const transcript: TryReceipt["transcript"] = [];
  for (const w of callIn ? i.words ?? [] : []) {
    if (w.heard?.trim()) transcript.push({ speaker: "person", text: maskPhonesInText(w.heard), at: w.at });
    if (w.spoken.trim()) transcript.push({ speaker: "agent", text: maskPhonesInText(w.spoken), at: w.at });
  }
  if (!callIn) for (const e of i.events) {
    if (e.type === "attempt.turn" && minh !== null && e.attemptId === minh) transcript.push({ speaker: e.speaker, text: maskPhonesInText(e.text), at: e.at });
  }
  const timed = i.turns.flatMap((t) => (t.tFirstSend === null ? [] : [t.tFirstSend - t.tPrompt]));
  return {
    runId: i.run.id,
    mode: i.run.mode,
    campaignId: i.run.campaignId,
    status: board.status,
    startedAt: i.run.createdAt,
    endedAt: i.run.endedAt,
    endReason: i.run.endReason,
    steps: board.timeline.map((t) => ({ eventId: t.eventId, at: t.at, text: t.text })),
    booking: won ? {
      result: "won", firstName: coveredBy(won),
      ...(won.parts ? { parts: won.parts.map((p) => ({ firstName: p.firstName, startAt: p.startAt, endAt: p.endAt })) } : {}),
    } : null,
    latency: percentiles(timed),
    transcript,
    tz: i.tz,
  };
}
