import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { ApprovalCard } from "../approval/approval-card";
import { NotYours, SignedOutBoard } from "../board/signed-out";
import { BoardView } from "../board/board-view";
import s from "../board/board.module.css";
import type { StreamStatus } from "../board/stream";
import { useCampaignStream, type StreamDeps } from "../board/use-campaign-stream";
import { useSnap } from "../board/use-snap";
import { clockTime } from "../lib/format";
import { useDocumentTitle } from "../lib/use-document-title";
import { useServerNow } from "../lib/use-server-now";
import { ErrorBoundary } from "../ui/error-boundary";
import { cleanUntrusted } from "../ui/untrusted-text";
import { Glyph } from "../ui/glyph";
import { PageFrame } from "../ui/page-frame";
import { StaffChip } from "../staff/staff-chip";
import { PillLink } from "../ui/pill";
import { EmptyState, ErrorBox, Skeleton } from "../ui/states";

/** Connection state only (the Simulated run tag says what the data is). "Closed": the stream is over and will not come back by itself. */
function connectionLabel(status: StreamStatus): string {
  switch (status) {
    case "live": return "Updating live";
    case "reconnecting": return "Reconnecting";
    case "connecting": case "missing": case "error": case "signed_out": case "forbidden": return "Closed";
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

/** The pages with no Board still need the page's h1; the layout stays as it is. */
const PageTitle = () => <h1 className="sr-only">The Board</h1>;

export function BoardPage({ campaignId, deps }: { campaignId: string; deps?: StreamDeps }) {
  const stream = useCampaignStream(campaignId, deps);
  const now = useServerNow(stream.clockOffsetMs);
  const snapping = useSnap(stream.liveFillId);
  const hero = stream.board?.shift;
  let shiftTitle = "";
  if (hero) {
    try { shiftTitle = `${cleanUntrusted(hero.clientName, 40)}, ${clockTime(hero.startAt, stream.board!.tz)} · `; } catch { shiftTitle = ""; }
  }
  useDocumentTitle(`Board · ${shiftTitle}Covered`);

  let body;
  // The skeleton's frame has no footer yet, so the Board that arrives never pushes one down (CLS 0).
  let loading = false;
  if (stream.status === "signed_out") {
    return <PageFrame account={<StaffChip />}><SignedOutBoard what="Board" next={paths.board(campaignId)} /></PageFrame>;
  }
  if (stream.status === "forbidden") {
    return <PageFrame account={<StaffChip />}><NotYours what="Board" /></PageFrame>;
  }
  if (stream.status === "missing") {
    // An unknown id and another sandbox's id answer alike (404): the same designed state, never someone else's campaign.
    body = (
      <div className="page-narrow">
        <EmptyState level={1} title="We can't find this call-out" action={<PillLink href={paths.replay(DEMO_RUN_ID)}>Watch the simulated run</PillLink>}>
          The link may be old, or it was a practice run that has been cleared.
        </EmptyState>
      </div>
    );
  } else if (stream.status === "error") {
    body = (
      <div className="page-narrow">
        <PageTitle />
        <ErrorBox title="The Board lost its connection" hint="The server closed the stream. Check that it is running, then try again." code="stream_closed" onRetry={stream.retry} />
      </div>
    );
  } else if (!stream.board && stream.unreachable) {
    loading = true; // still waiting for the Board: it arrives in this frame, so no footer yet either
    body = (
      <div className="page-narrow">
        <EmptyState level={1} title="Still trying to reach Covered">
          The connection has not come back yet. This page keeps trying, and the Board appears the moment it does.
        </EmptyState>
      </div>
    );
  } else if (!stream.board) {
    loading = true;
    body = <div className="page-narrow"><PageTitle /><Skeleton label="Loading the Board" lines={6} /></div>;
  } else {
    const connection = (
      <span className={s.connection} data-state={stream.status}>
        <Glyph name={stream.status === "live" ? "dot" : "clock"} size={12} />
        {connectionLabel(stream.status)}
      </span>
    );
    const approval = <ApprovalCard key={campaignId} board={stream.board} campaignId={campaignId} canApprove={stream.canApprove} streamLive={stream.status === "live"} />;
    // The snapshot is folded on the server, but its fields still come over the wire: a Board that cannot be drawn must not take the frame with it.
    // `?? "sim"` is never reached: the Board renders only after a snapshot, and the stream parser refuses any snapshot whose
    // source is not exactly "sim" or "live" (stream.ts), so `stream.source` is always set here. Were it ever missing, "sim"
    // is the honest default: it can only under-claim ("Simulated"), never call a run "Real calls" that was not one.
    body = (
      <ErrorBoundary heading="The Board" title="This Board can't be drawn" hint="Something in the call-out's data is unusable. The next update may fix it." code="board_render_failed" resetKey={stream.board} retry>
        <BoardView board={stream.board} now={now} snapping={snapping} source={stream.source ?? "sim"} campaignId={campaignId} connection={connection} approval={approval} />
      </ErrorBoundary>
    );
  }
  return <PageFrame account={<StaffChip />} loading={loading}>{body}</PageFrame>;
}
