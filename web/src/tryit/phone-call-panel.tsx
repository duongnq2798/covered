import type { TryRunStatus } from "@shared/api";
import type { BoardState, Lane } from "@shared/board-reducer";
import { paths } from "@shared/routes";
import { useId } from "react";
import { Glyph } from "../ui/glyph";
import { PillLink } from "../ui/pill";
import { coachLine } from "./coach";
import { Chat, phoneState, timeLimitLine, type PhoneState } from "./phone-panel";
import s from "./tryit.module.css";
import type { ChatLine } from "./use-run";
import { PHONE_NOT_THROUGH, PHONE_STATES, PHONE_US_BLOCKED, PHONE_US_BLOCKED_ACTION } from "./words";

const SPEND_LIMIT = "This run has reached its limit.";

/**
 * The phone side of a phone-mode run: the judge is on a real call, so there is nothing to type, tap or answer here.
 * It names the call's state (from Minh's lane on the Board, the same BoardState the Board draws), shows the call's
 * lines and the coach line, and says why the run ended when the run's own limits ended it.
 */
export function PhoneCallPanel({ runId, board, minh, lines, status, isPageHeading }: {
  runId: string; board: BoardState | null; minh: Lane | null; lines: ChatLine[]; status: TryRunStatus | null;
  /** Below 1024 px with the phone's tab open, the Board (and its h1) is hidden: this heading is then the page's h1. */
  isPageHeading: boolean;
}) {
  const headingId = useId();
  const lane = phoneState(board, minh?.attemptId ?? null, false);
  // A server restart ends the run "dropped" and hangs the call up; the lane only says it ended (spec §3.6).
  const state: PhoneState = status?.endReason === "dropped" && lane !== "missed" ? "dropped" : lane;
  // A failed lane that was never answered never connected: nothing dropped (the create failed, or the line was at its cap).
  const notThrough = lane === "dropped" && minh?.state === "failed" && !minh.answeredAt;
  const heading = notThrough ? PHONE_NOT_THROUGH : PHONE_STATES[state];
  // The carrier's own reason, when it gave one this page can name (Twilio 21216: no calls to +1 from this account).
  const usBlocked = notThrough && status?.callError === "us_calls_blocked";
  const Heading = isPageHeading ? "h1" : "h2";
  const limit = status?.endReason === "time_limit" ? timeLimitLine(status) : status?.endReason === "spend_cap" ? SPEND_LIMIT : null;
  const coach = board && state === "talking" ? coachLine(board, minh) : null;
  // The receipt is offered only once the run itself has ended (status.endedAt): a missed call leaves the run going.
  const over = status?.endedAt != null;

  return (
    <section className={s.phone} aria-labelledby={headingId}>
      <div className={s.phoneTop}>
        <Heading id={headingId} className={s.phoneHeading}>{heading}</Heading>
        <p className={s.phoneWho}><Glyph name={state === "ringing" ? "ring" : "phone"} size={16} />Your phone</p>
      </div>
      {lines.length > 0 ? <Chat lines={lines} person={null} /> : null}
      {coach ? <p className={s.coach}><Glyph name="dot" size={12} />{coach}</p> : null}
      {limit ? <p className={s.phoneLine}>{limit}</p> : null}
      {usBlocked ? (
        <div className={s.notice}>
          <p>{PHONE_US_BLOCKED}</p>
          <PillLink href={paths.try()} variant="secondary">{PHONE_US_BLOCKED_ACTION}</PillLink>
        </div>
      ) : null}
      {over ? <PillLink href={paths.receipt(runId)} variant="secondary">See your receipt</PillLink> : null}
    </section>
  );
}
