import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import type { TimelineEntry } from "@shared/board-reducer";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { clockTime, cx } from "../lib/format";
import { railEventText } from "../words/vocabulary";
import { useMedia, usePageVisible } from "../lib/use-media";
import { Scrubber } from "../replay/scrubber";
import { isSnapping, replayFrame, replayTimeline } from "../replay/timeline";
import { usePlayback } from "../replay/use-playback";
import { currentPhase, frameCast, frameLabel, frameWords, heroFrame, phaseTabs } from "./hero-frame";
import s from "./run-stage.module.css";
import { ProductFrame } from "./product-frame";

const REDUCED = "(prefers-reduced-motion: reduce)";

/**
 * Every row of the run is always in the list, so its height never changes. Rows the playhead has not reached are
 * invisible and hidden from assistive technology: nothing is claimed before the run gets there.
 */
function EventRows({ rows, reached, tz }: { rows: readonly TimelineEntry[]; reached: number; tz: string }) {
  return (
    <ol className={s.rows}>
      {rows.map((e, i) => (
        <li key={e.eventId} data-reached={i < reached} aria-hidden={i < reached ? undefined : true}>
          <time className="voice-machine" dateTime={e.at}>{clockTime(e.at, tz, { seconds: true })}</time>
          <bdi>{railEventText(e.text)}</bdi>
        </li>
      ))}
    </ol>
  );
}

/**
 * The frame and everything that moves with the run. The first render (the server's, and the client's before effects)
 * is the first frame; nothing reads the window, the media queries or the clock while rendering (W18).
 */
export function RunStage({ run }: { run: RecordedRun }) {
  const labelId = useId();
  const t = useMemo(() => replayTimeline(run.events), [run]);
  const final = useMemo(() => foldEvents(run.events), [run]);
  const cast = useMemo(() => frameCast(final), [final]);
  const tabs = useMemo(() => phaseTabs(run.events, t.startMs), [run, t.startMs]);
  const words = useMemo(() => frameWords(run.events, cast), [run, cast]);
  const sim = run.source === "sim";
  const reduced = useMedia(REDUCED);
  const visible = usePageVisible();
  const pb = usePlayback({ durationMs: t.durationMs });
  // The run sits below the fold: it starts the first time it is mostly on screen, so nobody scrolls down to a finished run.
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const { seek, play, pause } = pb;

  const live = useRef({ playing: pb.playing, positionMs: pb.positionMs, reduced });
  live.current = { playing: pb.playing, positionMs: pb.positionMs, reduced };
  // Where this stretch of playback started: the band warms slowly only for a booking that playback crosses (ruling M7).
  const playedFrom = useRef(0);
  const autoplayed = useRef(false);
  const pausedByHide = useRef(false);

  // After hydration the real preference decides: the run plays once if motion is allowed and the tab is showing, or
  // jumps to its last frame (W18). The query is read here, in an effect, so the first render stays the first frame.
  useEffect(() => {
    if (window.matchMedia(REDUCED).matches) {
      autoplayed.current = true;
      seek(t.durationMs);
    } else if (seen && !autoplayed.current && !document.hidden) {
      autoplayed.current = true;
      play();
    }
  }, [reduced, seen, seek, play, t.durationMs]);
  // A hidden tab pauses the run, and showing it again carries on; a tab that opened hidden starts when first shown. Never a loop.
  useEffect(() => {
    if (!visible) {
      if (live.current.playing) {
        pausedByHide.current = true;
        pause();
      }
    } else if (live.current.reduced) {
      pausedByHide.current = false;
    } else if (pausedByHide.current) {
      pausedByHide.current = false;
      playedFrom.current = live.current.positionMs;
      play();
    } else if (seen && !autoplayed.current) {
      autoplayed.current = true;
      play();
    }
  }, [visible, seen, pause, play]);

  const { board, now } = replayFrame(run.events, t, pb.positionMs);
  const frame = heroFrame(board, cast);
  // The frame's sentence is stamped with the last event, so it changes only when the run does.
  const label = frameLabel(frame, clockTime(board.asOf ?? now.toISOString(), run.tz, { seconds: true }));
  const clock = clockTime(now.toISOString(), run.tz, { seconds: true });
  // Derived from the run: "Every event" only once the playhead has reached them all (the list holds all rows, hidden until reached).
  const reachedCount = board.timeline.length;
  const eventsLabel = reachedCount >= final.timeline.length ? "Every event in this run" : `Events so far · ${reachedCount} of ${final.timeline.length}`;
  // The slow warming is for motion only: under reduced motion the band always warms as the 120 ms crossfade.
  const snapping = !reduced && isSnapping(t, pb.positionMs, pb.playing, playedFrom.current);
  const phase = currentPhase(tabs, pb.positionMs);
  const onToggle = () => {
    if (!pb.playing) playedFrom.current = pb.positionMs >= t.durationMs ? 0 : pb.positionMs;
    pb.toggle();
  };

  return (
    <div className={s.stage} ref={box}>
      <div className={s.frame} role="group" aria-label="The run, as it happens" aria-describedby={`${labelId}-now`}>
        <p className="sr-only" id={`${labelId}-now`}>{label}</p>
        <ProductFrame
          frame={frame} playing={pb.playing} warmMotion={snapping ? "slow" : "quick"} source={sim ? "sim" : "live"} words={words}
          // Spec §3.5 gallery: phase tabs in the frame's header, times from the run; a tab is a jump, like the slider.
          toolbar={(
            <div className={s.phases} role="group" aria-label="Jump to a moment in the run">
              {tabs.map((p) => (
                <button key={p.key} type="button" className={s.phase} aria-current={phase === p.key ? "step" : undefined}
                  onClick={() => { pause(); seek(p.ms); }}>
                  <span className={s.phaseWord}>{p.label}</span>
                  <time dateTime={p.at}>{clockTime(p.at, run.tz, { seconds: true })}</time>
                </button>
              ))}
            </div>
          )}
        />
      </div>
      <Scrubber
        positionMs={pb.positionMs} durationMs={t.durationMs} playing={pb.playing} onToggle={onToggle}
        // Moving the thumb takes over from playback, so neither the warming nor the ring plays under a hand on the slider.
        onSeek={(ms) => { pause(); seek(ms); }}
        clock={clock} label={sim ? "Position in the simulated run" : "Position in the real run"}
      />
      {/* What this run is, as the caption under its slider: the frame's header already says "Simulated run". */}
      <p className={cx("run-label", s.caption)} id={labelId}>{run.label}</p>
      {/* Closed by default; under reduced motion the same list is simply open (chosen by CSS, so the first paint is final). */}
      <details className={s.events}>
        <summary>{eventsLabel}</summary>
        <EventRows rows={final.timeline} reached={board.timeline.length} tz={run.tz} />
      </details>
      <div className={s.eventsOpen} role="group" aria-label={eventsLabel}>
        <p className="run-label" aria-hidden="true">The run, event by event</p>
        <EventRows rows={final.timeline} reached={board.timeline.length} tz={run.tz} />
      </div>
    </div>
  );
}
