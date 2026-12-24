import type { BoardState } from "@shared/board-reducer";
import type { ReactNode } from "react";
import type { RunSource } from "../ui/source-label";
import { CAMPAIGN_STATUS } from "../ui/state-words";
import { cleanUntrusted } from "../ui/untrusted-text";
import s from "./board.module.css";
import { CallerHears } from "./caller-hears";
import { SuggestedRules } from "./suggested-rules";
import { NeedsYou } from "./needs-you";
import { People } from "./people";
import { ReceiptCard } from "./receipt-card";
import { ShiftCard } from "./shift-card";
import { TechnicalDetails } from "./technical-details";
import { Timeline } from "./timeline";
import { WhyPanel } from "./why-panel";
import { bookedNames } from "./booking-facts";

/** One sentence per status for the polite live region: it changes only when the status does, so it never chatters. */
export function statusSentence(b: BoardState): string {
  const word = CAMPAIGN_STATUS[b.status].word;
  if (b.status === "FILLED" && b.receipt && b.shift) return `${word}. ${bookedNames(b.receipt)} ${b.receipt.parts ? "are" : "is"} booked for ${cleanUntrusted(b.shift.clientName, 60)}.`;
  if (b.status === "PENDING_APPROVAL" && b.pending) return `${word}. ${cleanUntrusted(b.pending.firstName, 40)} said yes.`;
  return `${word}.`;
}

/**
 * The Board (spec §3.5). The DOM order is the reading order at every width: the shift card, Needs you, the receipt,
 * Who we're calling, What happened, Why these people, Technical details. The grid only places blocks, at 1440.
 * `now` is the server's clock (device clock plus the snapshot's offset). Used live and by Replay.
 */
export function BoardView({ board, now, snapping, approval, connection, source, sourceLabel, campaignId, rawEvents = true }: {
  board: BoardState; now: Date; snapping: boolean; approval?: ReactNode; connection?: ReactNode; source: RunSource; campaignId: string;
  /** The shift card's source words, when the page knows more than `source` (a Try it phone run). Lane tags keep `source`. */
  sourceLabel?: string;
  /** Technical details' raw-events link (demo sandbox only); false on a Try it run's Board. */
  rawEvents?: boolean;
}) {
  return (
    <div className={s.board} data-snap={snapping ? "on" : "off"}>
      {/* The one polite live region on the Board. The caller ticker, timers and the connection badge are deliberately not announced. */}
      <p className="sr-only" role="status" aria-live="polite">{statusSentence(board)}</p>
      <div className={s.shiftArea}><ShiftCard board={board} now={now} source={source} sourceLabel={sourceLabel} connection={connection} /></div>
      <div className={s.needsArea}><NeedsYou board={board} approval={approval} /></div>
      <div className={s.mainArea}>
        <ReceiptCard board={board} />
        <People board={board} source={source} snapping={snapping} />
      </div>
      <div className={s.sideArea}>
        <Timeline board={board} now={now} />
        <CallerHears board={board} />
        <SuggestedRules board={board} />
      </div>
      <div className={s.whyArea}><WhyPanel board={board} /></div>
      <div className={s.techArea}><TechnicalDetails board={board} campaignId={campaignId} source={source} rawEvents={rawEvents} /></div>
    </div>
  );
}
