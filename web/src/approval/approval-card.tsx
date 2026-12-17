import type { BoardState, Receipt } from "@shared/board-reducer";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { paths } from "@shared/routes";
import { clockTime, cx } from "../lib/format";
import { Link } from "../router";
import { Glyph } from "../ui/glyph";
import { cleanUntrusted } from "../ui/untrusted-text";
import s from "./approval.module.css";
import { useApproval, type ApprovalPhase } from "./use-approval";
import { useHold } from "./use-hold";

const OFF_REASON = "This server can't book from the Board yet: approvals need the call-out coordinator, which arrives with live calls.";
/** "…at 5:03:41 a.m." already ends the sentence: never print "a.m..". */
const sentence = (t: string) => (t.endsWith(".") ? t : `${t}.`);

/** The card's phases are the hook's plus what the hand only knows: `holding`, and `confirming` (the server said won, the Board has not shown the booking). */
type CardPhase = ApprovalPhase | "holding" | "confirming";
/** The hold the scheduler approved, kept for after the Board's own hold is gone. */
interface Held { attemptId: string | null; caregiverId: string; firstName: string }

/** After the server said won, how long the Board gets to show the receipt before the card says what it knows. */
export const CONFIRM_WAIT_MS = 5_000;
/** What the hold says as it goes, by third (the words carry the progress where nothing may move). */
const HOLD_WORDS = ["Keep holding…", "Still holding…", "Almost…"] as const;

/** The receipt is this approval's only when it names the very call that was held. A hold without a call id is never approved. */
function isThisBooking(receipt: Receipt | null, held: Held | null): receipt is Receipt {
  return receipt !== null && held !== null && held.attemptId !== null && receipt.attemptId === held.attemptId;
}

const Mono = ({ children }: { children: ReactNode }) => <span className="voice-machine">{children}</span>;

/**
 * The signature interaction (spec §2.2), shown while a caregiver is held for approval. The phases follow the real
 * system: "Booked" appears only after the Board shows this call's receipt. The approval names the call it was shown
 * for, and the control is locked while the stream is not live, so it cannot book a hold the scheduler never saw.
 */
export function ApprovalCard({ board, campaignId, canApprove, streamLive, fetchImpl }: {
  board: BoardState; campaignId: string; canApprove: boolean; streamLive: boolean; fetchImpl?: typeof fetch;
}) {
  const approval = useApproval(campaignId, fetchImpl);
  const pending = board.pending;
  const held = useRef<Held | null>(null);
  const confirm = () => {
    if (!pending?.attemptId) return;
    held.current = { attemptId: pending.attemptId, caregiverId: pending.caregiverId, firstName: pending.firstName };
    void approval.confirm(pending.attemptId);
  };
  // A request that failed in a way that may still have booked (network, timeout, server error) is settled by the Board's receipt.
  const mayHaveBooked = approval.phase === "done" || approval.phase === "notifying" || (approval.phase === "failed" && !approval.final);
  const receipt = mayHaveBooked && isThisBooking(board.receipt, held.current) ? board.receipt : null;
  const sent = approval.phase === "done" || approval.phase === "notifying";
  const confirming = sent && !receipt;
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    if (!confirming) return;
    const t = setTimeout(() => setWaited(true), CONFIRM_WAIT_MS);
    return () => clearTimeout(t);
  }, [confirming]);

  const finished = approval.final || receipt !== null;
  const locked = !canApprove || !streamLive || !pending || pending.attemptId === null || approval.phase === "booking" || finished;
  const hold = useHold({ onConfirm: confirm, disabled: locked });
  if (!pending && approval.phase === "idle") return null;

  const name = cleanUntrusted(pending?.firstName ?? held.current?.firstName ?? "the caregiver", 40);
  const phase: CardPhase = hold.holding ? "holding" : receipt ? (approval.response?.notifying ? "notifying" : "done") : confirming ? "confirming" : approval.phase;
  const booked = receipt ? (
    <>Booked {name} at <Mono>{clockTime(receipt.bookedAt, board.tz, { seconds: true })}</Mono></>
  ) : null;
  const won = approval.response?.result.kind === "won" ? approval.response : null;
  let confirmingText: ReactNode = "Approved. Waiting for the Board to show the booking…";
  if (board.receipt) confirmingText = "Approved, but the Board's booking is for a different call than this approval. Check the receipt below.";
  else if ((waited || !streamLive) && won && won.result.kind === "won") {
    confirmingText = (
      <>Approved and recorded{won.bookedAt ? <> at <Mono>{clockTime(won.bookedAt, board.tz, { seconds: true })}</Mono></> : "."} The Board will show it when it reconnects.</>
    );
  }
  const status: Record<CardPhase, ReactNode> = {
    idle: hold.releasedEarly > 0 ? "Hold a little longer to confirm." : "",
    holding: HOLD_WORDS[hold.step],
    booking: `Booking ${name}…`,
    confirming: confirmingText,
    notifying: <>{booked} Calling {name} to confirm…</>,
    done: booked,
    failed: approval.message ?? "",
  };
  // The booking's id is a machine word: it lives behind "Technical details", never in the sentence above, and only once
  // the Board shows the receipt (while "confirming", the booking is not shown yet, so its id is not either).
  const bookingId = receipt?.bookingId ?? null;
  let hint = "Press and hold, or press Enter.";
  if (!canApprove) hint = OFF_REASON;
  else if (finished) hint = "This approval is finished.";
  else if (approval.phase === "booking") hint = "Booking in progress.";
  else if (!streamLive) hint = "Reconnecting to the Board…";
  else if (!pending) hint = "Nobody is waiting for approval now.";
  else if (pending.attemptId === null) hint = "This hold can't be approved from the Board.";
  const label = receipt ? <><Glyph name="check" /> Booked {name}</> : phase === "confirming" ? "Approval sent" : `Hold to confirm ${name}`;

  return (
    <section className={s.card} data-phase={phase} aria-labelledby="approval-heading">
      <h2 id="approval-heading">{name} said yes</h2>
      {pending && board.shift ? (
        <p className={s.when}>
          Approve to book {name} for {cleanUntrusted(board.shift.clientName, 60)}. If nobody approves by {clockTime(pending.holdUntil, board.tz)},{" "}
          {pending.onTimeout === "book" ? `Covered books ${name} if the rules still allow it.` : "Covered keeps waiting."}
        </p>
      ) : null}
      <button
        type="button"
        className={cx(s.hold, !canApprove && s.off)}
        aria-disabled={locked ? "true" : undefined}
        aria-describedby="approval-hint"
        data-released={hold.releasedEarly === 0 ? undefined : hold.releasedEarly % 2 ? "odd" : "even"}
        {...hold.props}
      >
        <span className={s.label}>{label}</span>
        {/* The same words again in the colour that reads on the fill; the fill's window reveals them as it grows. */}
        <span className={s.wipe} aria-hidden="true"><span className={s.wipeLabel}>{label}</span></span>
      </button>
      <div className={s.notes}>
        <p id="approval-hint" className={s.hint} data-covered={status[phase] !== "" ? "true" : undefined}>{hint}</p>
        <p className={s.status} role="status" aria-live="polite">{status[phase]}</p>
        {approval.signIn ? <p className={s.signIn}><Link href={paths.signIn(window.location.pathname)}>Sign in</Link></p> : null}
      </div>
      {bookingId ? (
        <details className={s.technical} data-technical="">
          <summary>Technical details</summary>
          <p>Booking id <Mono>{bookingId}</Mono></p>
        </details>
      ) : null}
    </section>
  );
}
