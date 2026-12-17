import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { TimelineEntry } from "@shared/board-reducer";
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import { clockTime, cx } from "../lib/format";
import { railEventText } from "../words/vocabulary";
import { useMedia, usePageVisible } from "../lib/use-media";
import { Scrubber } from "../replay/scrubber";
import { isSnapping, replayFrame, replayTimeline } from "../replay/timeline";
import { usePlayback } from "../replay/use-playback";
import { tryHref } from "../site";
import { ErrorBoundary } from "../ui/error-boundary";
import { DisabledPill, PillLink } from "../ui/pill";
import { countWord, firstWaveSize } from "./call-path";
import { currentPhase, frameCast, frameLabel, frameWords, heroFrame, phaseTabs } from "./hero-frame";
import s from "./hero.module.css";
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
function Stage({ run }: { run: RecordedRun }) {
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
    } else if (!autoplayed.current && !document.hidden) {
      autoplayed.current = true;
      play();
    }
  }, [reduced, seek, play, t.durationMs]);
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
    } else if (!autoplayed.current) {
      autoplayed.current = true;
      play();
    }
  }, [visible, pause, play]);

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
    <div className={s.stage}>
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

/** Spec §3.3: on the light canvas, the copy, then the product frame playing the recorded run; reduced motion gets the end and the list. */
export function Hero({ run, liveLine }: { run: RecordedRun; liveLine?: ReactNode }) {
  const n = firstWaveSize(run);
  const take = tryHref();
  return (
    <section className={s.hero} aria-labelledby="hero-heading">
      <div className={cx("frame", s.grid)}>
        <div className={s.copy}>
          <p className="eyebrow">For home-care agencies</p>
          <h1 id="hero-heading"><span className={s.line}>Call in sick.</span> <span className={cx(s.line, "accent")}>Go back to bed.</span></h1>
          {/* The count is the run's first call (P14): never typed. */}
          <p className={s.lead}>{n > 1
            ? `When a caregiver calls in sick, Covered phones ${countWord(n)} of the right people at once and books the first one who says yes.`
            : "When a caregiver calls in sick, Covered phones the right people and books the first one who says yes."}</p>
          <div className={s.actions}>
            <PillLink href={paths.replay(run.campaignId)} glyph="play">See a morning, start to finish</PillLink>
            {take
              ? <PillLink href={take} variant="secondary">Take the call yourself</PillLink>
              : <DisabledPill reason="Opens once Covered has a public phone number.">Take the call yourself</DisabledPill>}
          </div>
          {/* Spec §3.3 item 5 (1619e97): claims only what is built. "Real phone calls over Twilio" replaces it only after an owner-approved real run. */}
          <div className={s.meta}>
            <p className={s.honest}>{"Built on Twilio Voice · an AI that says it’s an AI"}</p>
            <div className={s.live}>{liveLine}</div>
          </div>
        </div>
        {/* A run that cannot be drawn replaces the frame only; the page keeps its words, its actions and its one h1. */}
        <ErrorBoundary title="The run can't be drawn" hint="The recorded run holds data the frame can't show. The replay still works." code="scene_unavailable">
          <Stage run={run} />
        </ErrorBoundary>
      </div>
    </section>
  );
}
