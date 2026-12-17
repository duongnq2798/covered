import type { ApproveResponse, ApproveResult } from "@shared/api";
import type { CampaignStatus } from "@shared/events";
import { useCallback, useEffect, useRef, useState } from "react";
import { CAMPAIGN_STATUS } from "../ui/state-words";
import { cleanUntrusted } from "../ui/untrusted-text";

/**
 * What the server has said, nothing more: `done` and `notifying` mean the server returned "won". Whether the Board
 * shows the booking yet is the card's question, so "Booked" is never decided here.
 */
export type ApprovalPhase = "idle" | "booking" | "notifying" | "done" | "failed";

/** The server only compares and sets a row, so a request that takes this long has been lost, not slow. */
export const APPROVE_TIMEOUT_MS = 15_000;

interface State { phase: ApprovalPhase; response: ApproveResponse | null; message: string | null; final: boolean; /** The refusal was "nobody is signed in": the card offers the way back to sign-in. */ signIn: boolean }
const IDLE: State = { phase: "idle", response: null, message: null, final: false, signIn: false };
const failed = (message: string, final = false, response: ApproveResponse | null = null, signIn = false): State => ({ phase: "failed", response, message, final, signIn });
const CHECK_BOARD = "Check the Board, then try again.";

function refusal(r: Exclude<ApproveResult, { kind: "won" }>): string {
  switch (r.kind) {
    case "lost": return `Not booked: ${cleanUntrusted(r.winnerFirstName ?? "", 40) || "someone else"} took the shift first.`;
    case "ineligible": {
      const why = r.reasons.map((x) => cleanUntrusted(x, 80)).filter(Boolean).join("; ");
      return `Not booked: the rules no longer allow it${why ? ` (${why})` : ""}.`;
    }
    case "closed": return `Not booked: this call-out is ${CAMPAIGN_STATUS[r.status].word.toLowerCase()}.`;
    case "no_hold": return "Nobody is waiting for approval now, so nothing new was booked. Check the Board for the result.";
    case "pending_approval": return "Not booked yet: the call-out is still waiting for approval. Try again.";
    case "hold_changed": return "The hold changed before your approval arrived. Nothing was booked. Check the Board.";
    default: {
      const unreachable: never = r;
      return unreachable;
    }
  }
}
/** A refusal the scheduler can retry: the call-out is still waiting. Every other refusal ends this approval. */
const retryable = (r: ApproveResult) => r.kind === "pending_approval";

const UNREADABLE_REQUEST = { message: "Covered couldn't read this approval. Reload the Board.", final: true };
const HTTP: Record<number, { message: string; final: boolean; signIn?: boolean }> = {
  400: UNREADABLE_REQUEST,
  413: UNREADABLE_REQUEST,
  415: UNREADABLE_REQUEST,
  401: { message: "Sign in to confirm. Nothing was booked.", final: true, signIn: true },
  403: { message: "Confirmations must come from this site. Nothing was booked.", final: true },
  404: { message: "This call-out no longer exists.", final: true },
  501: { message: "This server can't book from the Board yet.", final: true },
};

function readResult(r: unknown): ApproveResult | null {
  if (typeof r !== "object" || r === null) return null;
  const o = r as Record<string, unknown>;
  const kind = o.kind as ApproveResult["kind"] | undefined; // unchecked at run time: the default branch below rejects anything else
  switch (kind) {
    case "won": return typeof o.bookingId === "string" ? { kind, bookingId: o.bookingId } : null;
    case "lost": return o.winnerFirstName === null || typeof o.winnerFirstName === "string" ? { kind, winnerFirstName: o.winnerFirstName } : null;
    case "ineligible": return Array.isArray(o.reasons) && o.reasons.every((x) => typeof x === "string") ? { kind, reasons: o.reasons as string[] } : null;
    case "closed": return typeof o.status === "string" && Object.hasOwn(CAMPAIGN_STATUS, o.status) ? { kind, status: o.status as CampaignStatus } : null;
    case "no_hold": case "pending_approval": case "hold_changed": return { kind };
    case undefined: return null;
    default: {
      const unreachable: never = kind;
      void unreachable;
      return null;
    }
  }
}
function readResponse(body: unknown): ApproveResponse | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const result = readResult(b.result);
  if (!result || typeof b.notifying !== "boolean" || !(b.bookedAt === null || typeof b.bookedAt === "string")) return null;
  return { result, notifying: b.notifying, bookedAt: b.bookedAt };
}

const UNREADABLE = failed(`The server's answer was not understood, so the booking isn't confirmed. ${CHECK_BOARD}`);
const NETWORK = failed(`Couldn't reach the server, so the booking isn't confirmed. ${CHECK_BOARD}`);
const TIMEOUT = failed(`The server took too long to answer, so the booking isn't confirmed. ${CHECK_BOARD}`);
const SERVER_ERROR = failed(`The server hit an error, so the approval isn't confirmed. ${CHECK_BOARD}`);

async function send(campaignId: string, attemptId: string, fetchImpl: typeof fetch, signal: AbortSignal): Promise<State> {
  try {
    const res = await fetchImpl(`/api/campaigns/${encodeURIComponent(campaignId)}/approve`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ attemptId }), signal,
    });
    if (!res.ok) {
      const known = HTTP[res.status];
      return known ? failed(known.message, known.final, null, known.signIn) : SERVER_ERROR;
    }
    const body = readResponse(await res.json().catch(() => null));
    if (!body) return UNREADABLE;
    if (body.result.kind === "won") return { phase: body.notifying ? "notifying" : "done", response: body, message: null, final: true, signIn: false };
    return failed(refusal(body.result), !retryable(body.result), body);
  } catch {
    return signal.aborted ? TIMEOUT : NETWORK;
  }
}

/**
 * One request at a time; after a won or a final refusal nothing more is sent (Review Focus 3). A request that gets no
 * answer in APPROVE_TIMEOUT_MS is given up on and reported as unconfirmed; its late answer is never applied.
 */
export function useApproval(campaignId: string, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const [state, setState] = useState<State>(IDLE);
  const busy = useRef(false);
  const live = useRef<{ ctl: AbortController; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => () => {
    if (live.current) { clearTimeout(live.current.timer); live.current.ctl.abort(); }
  }, []);

  /** `attemptId` is the call of the hold the scheduler is looking at: the server refuses if the Board has moved on. */
  const confirm = useCallback(async (attemptId: string) => {
    if (busy.current) return;
    busy.current = true;
    setState({ ...IDLE, phase: "booking" });
    const ctl = new AbortController();
    let timer!: ReturnType<typeof setTimeout>;
    const gaveUp = new Promise<State>((resolve) => { timer = setTimeout(() => { ctl.abort(); resolve(TIMEOUT); }, APPROVE_TIMEOUT_MS); });
    live.current = { ctl, timer };
    const next = await Promise.race([send(campaignId, attemptId, fetchImpl, ctl.signal), gaveUp]);
    clearTimeout(timer);
    live.current = null;
    busy.current = next.final;
    setState(next);
  }, [campaignId, fetchImpl]);

  return { ...state, confirm };
}
