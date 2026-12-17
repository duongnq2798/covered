import type { BoardState, LaneState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import { keepNumberWithUnit, railEventText } from "../words/vocabulary";
import { saidLine } from "./people";
import s from "./panels.module.css";

export type RailItem =
  | { kind: "event"; key: string; at: string; text: string }
  | { kind: "quote"; key: string; at: string; name: string; text: string; timed: boolean };

/** A call answered by a machine: what the "person" said there is a greeting, never quoted in a person's voice. */
const MACHINE: readonly LaneState[] = ["machine", "voicemail"];

/** "12 s ago" against the server's clock; nothing past an hour (the clock time says it). */
function ago(at: string, now: Date): string | null {
  const sec = Math.max(0, Math.round((now.getTime() - Date.parse(at)) / 1000));
  // In words, the number kept with its unit (review Minor 3): "41 seconds ago", "1 minute ago".
  const n = (k: number, w: string) => keepNumberWithUnit(`${k} ${w}${k === 1 ? "" : "s"} ago`);
  return sec < 5 ? "just now" : sec < 60 ? n(sec, "second") : sec < 3600 ? n(Math.floor(sec / 60), "minute") : null;
}

/**
 * Spec §3.5 gallery: "What happened" is one rail. Each event is one sentence with its time on the right; a person's own
 * words get their own small card: the turns the board still holds for that person, plus the engine's frozen
 * `decisiveLine` when it has rolled out of the last three (Minh's yes on the end Board), timed by `decisiveAt` (ruling
 * C2). A decisive line with no known time shows no time: the rail never shows a time it does not know. A decline's
 * reason is the model's summary, not the person's words: it stays in the event sentence, in Covered's voice, and never
 * gets a card (final review I4). Nothing is invented.
 */
export function railItems(b: BoardState): RailItem[] {
  const items: RailItem[] = b.timeline.map((t) => ({ kind: "event", key: `e${t.eventId}`, at: t.at, text: t.text }));
  for (const l of b.lanes) {
    const held = MACHINE.includes(l.state) ? [] : l.turns.filter((t) => t.speaker === "person");
    held.forEach((t, i) => items.push({ kind: "quote", key: `q${l.attemptId}-${i}-${t.at}`, at: t.at, name: l.firstName, text: t.text, timed: true }));
    const decisive = saidLine(l);
    if (decisive && !held.some((t) => t.text === decisive.text)) {
      items.push({ kind: "quote", key: `d${l.attemptId}`, at: decisive.at ?? l.endedAt ?? l.answeredAt ?? l.startedAt, name: l.firstName, text: decisive.text, timed: decisive.at !== null });
    }
  }
  // Time order; on a tie the sentence comes before the words (a stable sort keeps the reducer's own order).
  return items.sort((a, c) => Date.parse(a.at) - Date.parse(c.at) || (a.kind === c.kind ? 0 : a.kind === "event" ? -1 : 1));
}

export function Timeline({ board, now }: { board: BoardState; now: Date }) {
  const items = railItems(board);
  return (
    <section className={s.panel} aria-labelledby="timeline-heading">
      <h2 id="timeline-heading">What happened</h2>
      {items.length === 0 ? <p className={s.sub}>Nothing yet.</p> : (
        <ol className={s.timeline} aria-label="Events in order">
          {items.map((it) => {
            const when = ago(it.at, now);
            const time = <time dateTime={it.at}>{`${clockTime(it.at, board.tz)}${when ? ` · ${when}` : ""}`}</time>;
            return it.kind === "event" ? (
              // Cleaned, its times spelled and its numbers joined to their words: the same sentence as on the landing.
              <li key={it.key}><bdi>{railEventText(it.text)}</bdi>{time}</li>
            ) : (
              <li key={it.key} className={s.quoteRow}>
                <figure className={s.quote} aria-label={`${cleanUntrusted(it.name, 40)} said`}>
                  <q><UntrustedText text={it.text} max={200} voice="human" glue /></q>
                  <figcaption><UntrustedText text={it.name} max={40} /></figcaption>
                </figure>
                {it.timed ? time : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
