import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { useEffect, useRef, useState } from "react";
import { formatDuration, isoDuration } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { SourceLabel } from "../ui/source-label";
import { UntrustedText } from "../ui/untrusted-text";
import { railEventText } from "../words/vocabulary";
import { frameCast, heroFrame } from "./hero-frame";
import s from "./receipt.module.css";

type Tone = "yes" | "booked" | "off" | "rule" | undefined;

/** How a step reads on the receipt, from the event that wrote it: the booking in moss, a no or a voicemail in grey. */
function toneOf(run: RecordedRun, eventId: number): Tone {
  const e = run.events.find((x) => x.id === eventId);
  if (!e) return undefined;
  if (e.type === "shift.filled") return "booked";
  if (e.type === "rule.proposed") return "rule";
  if (e.type === "attempt.outcome") return e.outcome === "accepted" ? "yes" : e.outcome === "pending_approval" ? undefined : "off";
  if (e.type === "attempt.answered" && e.by !== "human") return "off";
  return undefined;
}

/** The screens that read the same log: each is a page of this app, folded by the one reducer. */
export const READ_BY = ["Board", "Replay", "Receipt"] as const;

/**
 * The receipt of the recorded run: every line the engine wrote, timed from the call-out, in the order it wrote them.
 * Nothing is typed by hand; the times, the names and the "Covered in" come from the run's events. Under the steps, the
 * same log is ticked off by the three screens that read it (the hero's one moment, played once; at rest without motion).
 */
export function Receipt({ run }: { run: RecordedRun }) {
  const b = foldEvents(run.events);
  const end = heroFrame(b, frameCast(b));
  const t0 = b.openedAt ? Date.parse(b.openedAt) : Date.parse(run.events[0]?.at ?? "");
  const since = (iso: string) => Math.max(0, Date.parse(iso) - t0);
  const fill = b.receipt?.timeToFillMs ?? null;
  const sim = run.source === "sim";
  // The one moment: the three screens tick the receipt off, once, the first time it is on screen. The page arrives with
  // the ticks waiting ("off"); without motion they simply rest ticked once the state is "on".
  const box = useRef<HTMLElement>(null);
  const [read, setRead] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") { setRead(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setRead(true); io.disconnect(); }
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <article className={s.receipt} aria-labelledby="receipt-title" ref={box}>
      <header className={s.head}>
        <div>
          <h2 className={s.title} id="receipt-title">Receipt</h2>
          {end.shift ? <p className={s.shift}><UntrustedText text={end.shift.client} max={60} />{`, ${end.shift.hours}`}</p> : null}
        </div>
        <div className={s.ids}>
          <SourceLabel source={run.source} className={s.tag} />
          <code className={s.id} data-technical="">{run.campaignId}</code>
        </div>
      </header>

      <ol className={s.steps} aria-label="Every step, in minutes and seconds from the call-out">
        {b.timeline.map((e) => {
          const tone = toneOf(run, e.eventId);
          return (
            <li key={e.eventId} data-tone={tone}>
              <time className={s.t} data-duration="" dateTime={isoDuration(since(e.at))}>{formatDuration(since(e.at))}</time>
              <bdi>{railEventText(e.text)}</bdi>
              {tone === "booked" && b.receipt ? <code className={s.id} data-technical="">{b.receipt.bookingId}</code> : null}
            </li>
          );
        })}
      </ol>

      <footer className={s.foot}>
        {fill !== null ? (
          <p className={s.coveredIn}>
            <span>Covered in</span> <strong><time data-duration="" dateTime={isoDuration(fill)}>{formatDuration(fill)}</time></strong>
            {sim ? <span className={s.clock}>on the simulated clock</span> : null}
          </p>
        ) : <p className={s.coveredIn}>Not covered in this run.</p>}
        <p className={s.ripple} data-moment="ripple" data-read={read ? "on" : "off"}>
          <span className={s.rippleLead}>Read by</span>
          {READ_BY.map((name, i) => (
            <span key={name} className={s.chip} style={{ ["--i" as string]: i }}><Glyph name="check" size={14} />{name}</span>
          ))}
        </p>
      </footer>
    </article>
  );
}
