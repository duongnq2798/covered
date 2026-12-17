import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { BoardState } from "@shared/board-reducer";
import { useEffect, useMemo, useRef, useState } from "react";
import { BoardView } from "../board/board-view";
import { clockTime } from "../lib/format";
import { useDocumentTitle } from "../lib/use-document-title";
import { loadReplayRun, recordedRun, type LoadErrorCause, type LoadResult, type ReplayRun } from "../replay/run-source";
import { Scrubber } from "../replay/scrubber";
import { isSnapping, replayFrame, replayTimeline } from "../replay/timeline";
import { usePlayback } from "../replay/use-playback";
import { NotYours, SignedOutBoard } from "../board/signed-out";
import { SOURCE_LABEL, type RunSource } from "../ui/source-label";
import { ErrorBoundary } from "../ui/error-boundary";
import { PageFrame } from "../ui/page-frame";
import { hasServer } from "../site";
import { StaffChip } from "../staff/staff-chip";
import { PillLink } from "../ui/pill";
import { EmptyState, ErrorBox, Skeleton } from "../ui/states";

/**
 * The Board at the scrubber's second. A replay passes BoardView no `approval` and no `connection`: nothing here can
 * approve a booking, and a recording is not a connection. BoardView's single polite status line changes only with the
 * campaign's status, so a playing replay does not chatter and needs no quieter variant. The page's one h1 is BoardView's.
 */
function Replay({ run }: { run: ReplayRun }) {
  const t = useMemo(() => replayTimeline(run.events), [run]);
  const pb = usePlayback({ durationMs: t.durationMs });
  // A frame that cannot be built (hostile data) leaves the scrubber alive: the Board slot shows the error, other seconds still work.
  const frame = useMemo(() => {
    try { return replayFrame(run.events, t, pb.positionMs); } catch { return null; }
  }, [run, t, pb.positionMs]);
  const scrubbable = t.durationMs > 0;
  const { pause, seek, toggle } = pb;
  // Where this stretch of playback started: the Snap plays only for a booking that playback crosses (ruling M7).
  const playedFrom = useRef(0);
  const onToggle = () => {
    if (!pb.playing) playedFrom.current = pb.positionMs >= t.durationMs ? 0 : pb.positionMs;
    toggle();
  };
  let clock: string | undefined;
  try { clock = frame ? clockTime(frame.now.toISOString(), frame.board.tz, { seconds: true }) : undefined; } catch { clock = undefined; }
  return (
    <>
      <div className="frame" style={{ paddingBlock: "var(--space-5)", display: "grid", gap: "var(--space-3)" }}>
        <p className="run-label">{run.label}</p>
        {/* The page is prerendered at its first second; without JavaScript it stays there, and says so. */}
        <noscript><p>Playing the run needs JavaScript. Without it, this page shows the run's first second.</p></noscript>
        {scrubbable ? (
          <Scrubber
            positionMs={pb.positionMs} durationMs={t.durationMs} playing={pb.playing} onToggle={onToggle}
            // Moving the thumb takes over from playback, so the Snap never plays under a hand on the slider.
            onSeek={(ms) => { pause(); seek(ms); }}
            marks={t.marks} clock={clock}
          />
        ) : (
          <p className="voice-machine">This log holds a single moment, so there is nothing to scrub. The Board shows it as recorded.</p>
        )}
      </div>
      <ErrorBoundary heading="Replay" title="This moment can't be drawn" hint="The log holds data the Board can't show here. Move the slider to another second." code="replay_frame_failed" resetKey={pb.positionMs}>
        <ReplayBoard frame={frame} source={run.source} campaignId={run.campaignId} snapping={isSnapping(t, pb.positionMs, pb.playing, playedFrom.current)} />
      </ErrorBoundary>
    </>
  );
}

/** Throws for a missing frame so the boundary shows the one designed error, whatever went wrong. */
function ReplayBoard({ frame, snapping, source, campaignId }: { frame: { board: BoardState; now: Date } | null; snapping: boolean; source: RunSource; campaignId: string }) {
  if (!frame) throw new Error("replay frame unavailable");
  return <BoardView board={frame.board} now={frame.now} snapping={snapping} source={source} campaignId={campaignId} />;
}

const ERROR_COPY: Record<LoadErrorCause, { hint: string; code: string; retry: boolean }> = {
  network: { hint: "The event log didn't arrive. Check your connection, then try again.", code: "events_unavailable", retry: true },
  server: { hint: "The server hit an error reading this log. Try again.", code: "events_unavailable", retry: true },
  unusable: { hint: "This event log can't be replayed.", code: "events_unusable", retry: false },
  times: { hint: "This event log's times aren't usable for a replay.", code: "events_unusable", retry: false },
};


export function ReplayPage({ campaignId, fetchImpl }: { campaignId: string; fetchImpl?: typeof fetch }) {
  // The recorded run is ready in the first render (no skeleton), so its prerendered HTML is the replay itself.
  const [result, setResult] = useState<LoadResult | null>(() => recordedRun(campaignId));
  const [attempt, setAttempt] = useState(0);
  useDocumentTitle(result?.kind === "ready" ? `Replay · ${SOURCE_LABEL[result.run.source]} · Covered` : "Replay · Covered");
  useEffect(() => {
    let gone = false;
    setResult(recordedRun(campaignId));
    loadReplayRun(campaignId, fetchImpl).then((r) => { if (!gone) setResult(r); });
    return () => { gone = true; };
    // fetchImpl is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, attempt]);

  let body;
  if (!result) body = <div className="page-narrow"><h1 className="sr-only">Replay</h1><Skeleton label="Loading the replay" lines={6} /></div>;
  else if (result.kind === "missing") {
    body = (
      <div className="page-narrow">
        <EmptyState level={1} title="We can't find this call-out" action={<PillLink href={paths.replay(DEMO_RUN_ID)}>Watch the simulated run</PillLink>}>
          Nothing was recorded under this id. The link may be old, or it was a practice run that has been cleared.
        </EmptyState>
      </div>
    );
  } else if (result.kind === "signed_out") {
    body = <SignedOutBoard what="replay" next={paths.replay(campaignId)} />;
  } else if (result.kind === "forbidden") {
    body = <NotYours what="replay" />;
  } else if (result.kind === "error") {
    body = (
      <div className="page-narrow">
        <h1 className="sr-only">Replay</h1>
        <ErrorBox title="Couldn't load the replay" hint={ERROR_COPY[result.cause].hint} code={ERROR_COPY[result.cause].code} onRetry={ERROR_COPY[result.cause].retry ? () => setAttempt((a) => a + 1) : undefined} />
      </div>
    );
  } else body = <Replay key={result.run.campaignId} run={result.run} />;
  return <PageFrame account={hasServer() ? <StaffChip /> : undefined} loading={!result}>{body}</PageFrame>;
}
