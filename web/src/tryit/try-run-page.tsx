import { paths } from "@shared/routes";
import { useRef, useState, type KeyboardEvent } from "react";
import { BoardView } from "../board/board-view";
import boardStyles from "../board/board.module.css";
import type { StreamStatus } from "../board/stream";
import { useCampaignStream, type StreamDeps } from "../board/use-campaign-stream";
import { useSnap } from "../board/use-snap";
import { useDocumentTitle } from "../lib/use-document-title";
import { useMedia } from "../lib/use-media";
import { useServerNow } from "../lib/use-server-now";
import { ErrorBoundary } from "../ui/error-boundary";
import { Glyph } from "../ui/glyph";
import { PageFrame } from "../ui/page-frame";
import { PillLink } from "../ui/pill";
import { UntrustedText } from "../ui/untrusted-text";
import { EmptyState, ErrorBox, Skeleton } from "../ui/states";
import { PhoneCallPanel } from "./phone-call-panel";
import { PhonePanel } from "./phone-panel";
import s from "./tryit.module.css";
import { useReconnects, useRun, useTranscript } from "./use-run";
import { CARD_TITLE, PHONE_MODE, PHONE_SOURCE_LABEL, TEXT_MODE } from "./words";

const WIDE = "(min-width: 64rem)";
type Tab = "phone" | "board";
const TABS: { id: Tab; label: string }[] = [{ id: "phone", label: "Your phone" }, { id: "board", label: "See the Board" }];

const connectionLabel = (status: StreamStatus): string => (status === "live" ? "Updating live" : status === "reconnecting" ? "Reconnecting" : "Closed");

/**
 * /try/:runId (spec §4, §4.1): Minh's phone beside the live Board. Composition only: the stream, the run's actions and
 * the chat come from hooks, the phone's states from phone-panel.tsx. Both sides read one BoardState. Below 1024 px the
 * phone comes first and a tab switch shows one side at a time.
 */
export function TryRunPage({ runId, deps, fetchImpl }: { runId: string; deps?: StreamDeps; fetchImpl?: typeof fetch }) {
  useDocumentTitle("Your run · Covered");
  const stream = useCampaignStream(runId, deps, "/api/try/runs");
  const board = stream.board;
  const minh = board?.lanes.find((l) => l.firstName === "Minh") ?? null; // the server's Minh too (RunService.minhAttempt)
  const run = useRun(runId, fetchImpl, `${board?.status ?? ""}|${minh?.state ?? ""}|${minh?.endedAt ?? ""}`);
  const reconnects = useReconnects(stream.status);
  const lines = useTranscript(runId, minh, fetchImpl, reconnects);
  const now = useServerNow(stream.clockOffsetMs);
  const snapping = useSnap(stream.liveFillId);
  const wide = useMedia(WIDE);
  const [tab, setTab] = useState<Tab>("phone");
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ phone: null, board: null });

  if (stream.status === "missing") {
    return (
      <PageFrame>
        <div className="page-narrow">
          <EmptyState level={1} title="We can't find this run" action={<PillLink href={paths.try()}>{CARD_TITLE}</PillLink>}>
            Runs are kept for 7 days, so the link may be old. You can start a new one.
          </EmptyState>
        </div>
      </PageFrame>
    );
  }

  const phoneMode = run.status?.mode === "phone";
  const tabbed = !wide;
  const showPhone = !tabbed || tab === "phone";
  const showBoard = !tabbed || tab === "board";
  // The page's one h1: the Board's shift card while the Board shows, else the phone's heading.
  const phoneIsH1 = !board || !showBoard;
  const tabId = (t: Tab) => `try-tab-${t}`;
  const panelId = (t: Tab) => `try-panel-${t}`;

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>) {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length
      : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    const t = TABS[next]!.id;
    setTab(t);
    tabRefs.current[t]?.focus();
  }

  let boardBody;
  if (stream.status === "error" || stream.status === "signed_out" || stream.status === "forbidden") {
    boardBody = <ErrorBox title="The Board lost its connection" hint="The server closed the stream. Check your connection, then try again." code="stream_closed" onRetry={stream.retry} />;
  } else if (!board) {
    boardBody = stream.unreachable
      ? <EmptyState title="Still trying to reach Covered">The connection has not come back yet. This page keeps trying, and the Board appears the moment it does.</EmptyState>
      : <Skeleton label="Loading the Board" lines={6} />;
  } else {
    const connection = (
      <span className={boardStyles.connection} data-state={stream.status}>
        <Glyph name={stream.status === "live" ? "dot" : "clock"} size={12} />
        {connectionLabel(stream.status)}
      </span>
    );
    // A run's campaign is always "sim" (spec 2026-12-12 §3.4), so the Board never says "Real calls" here. A phone run's shift
    // card says which call is real; its lane tags keep "sim" (Rosa and Grace are played by AI).
    boardBody = (
      <ErrorBoundary heading={phoneIsH1 ? undefined : "The Board"} title="This Board can't be drawn" hint="Something in the run's data is unusable. The next update may fix it." code="board_render_failed" resetKey={board} retry>
        <BoardView board={board} now={now} snapping={snapping} source="sim" sourceLabel={phoneMode ? PHONE_SOURCE_LABEL : undefined} campaignId={board.campaignId ?? ""} connection={connection} rawEvents={false} />
      </ErrorBoundary>
    );
  }

  return (
    <PageFrame loading={!board}>
      <div className={s.run}>
        <div className={s.runHeader}>
          {run.status ? <p className={s.mode}><Glyph name="talk" size={16} />{phoneMode ? PHONE_MODE : TEXT_MODE}</p> : null}
          {/* The caller's name comes from the run's data; while the Board loads, no name is guessed. A watcher is not one of them. */}
          <p className={s.runNote}>
            {board?.callout ? <>Covered is calling caregivers for <UntrustedText text={board.callout.firstName} max={40} />'s shift.</> : "Covered is calling caregivers for an open shift."}
            {run.canSpeak ? " You're one of them." : null}
          </p>
        </div>
        {tabbed ? (
          <div className={s.tabs} role="tablist" aria-label="Your run">
            {TABS.map((t) => (
              <button key={t.id} ref={(el) => { tabRefs.current[t.id] = el; }} type="button" role="tab" id={tabId(t.id)}
                className={s.tab} aria-selected={tab === t.id} aria-controls={panelId(t.id)} tabIndex={tab === t.id ? 0 : -1}
                onClick={() => setTab(t.id)} onKeyDown={onTabKey}>
                {t.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className={s.columns}>
          <div className={s.phoneCol} id={panelId("phone")} role={tabbed ? "tabpanel" : undefined} aria-labelledby={tabbed ? tabId("phone") : undefined} hidden={!showPhone}>
            {!run.status
              ? <Skeleton label="Loading your run" lines={3} />
              : phoneMode
              ? <PhoneCallPanel runId={runId} board={board} minh={minh} lines={lines} status={run.status} isPageHeading={phoneIsH1} />
              : <PhonePanel runId={runId} board={board} minh={minh} run={run} lines={lines} now={now} isPageHeading={phoneIsH1} />}
          </div>
          <div className={s.boardCol} id={panelId("board")} role={tabbed ? "tabpanel" : undefined} aria-labelledby={tabbed ? tabId("board") : undefined} hidden={!showBoard}>
            {boardBody}
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
