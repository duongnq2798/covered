import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { EventStore } from "../coordination/events.js";
import type { ApproveOutcome } from "../domain/booking.js";
import type { ApiError, ApproveResponse, ApproveResult } from "../shared/api.js";
import { foldEvents } from "../shared/board-reducer.js";
import { campaignEventsInScope, notFound } from "./campaigns.js";
import { RATE_LIMITED, type TokenBuckets } from "./rate-limit.js";

/** Plan 2b (and the e2e server) pass `async (id) => toApproveResult(await coordinator.approve({ campaignId: id }))`. */
export type Approver = (campaignId: string) => Promise<ApproveResult>;

export function toApproveResult(o: ApproveOutcome): ApproveResult {
  switch (o.kind) {
    case "won": return { kind: "won", bookingId: o.bookingId };
    case "pending_approval": return { kind: "pending_approval" };
    case "lost": return { kind: "lost", winnerFirstName: o.winnerFirstName };
    case "ineligible": return { kind: "ineligible", reasons: o.reasons };
    case "closed": return { kind: "closed", status: o.status };
    case "no_hold": return { kind: "no_hold" };
    default: {
      const unreachable: never = o;
      return unreachable;
    }
  }
}

/**
 * Ruling W6: 2a has no accounts, so the only guard is that a browser approval comes from this site. Browsers send
 * Sec-Fetch-Site and Origin on every cross-site POST; requests without them (curl, tests) are not browsers.
 * With a configured public origin (PUBLIC_BASE_URL) the Origin must equal it, scheme included; without one the Origin's
 * host must equal the request's Host. X-Forwarded-Host is never read: a client can set it.
 */
export function isSameOrigin(req: FastifyRequest, publicOrigin?: string): boolean {
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    const o = new URL(origin);
    if (publicOrigin !== undefined) return o.origin === publicOrigin;
    return o.host === new URL(`${o.protocol}//${req.headers.host ?? ""}`).host;
  } catch {
    return false;
  }
}

const FORBIDDEN: ApiError = { error: "forbidden", message: "Approvals must come from this site." };
const UNAVAILABLE: ApiError = { error: "approval_unavailable", message: "This server does not run a campaign coordinator yet." };
const NOT_JSON: ApiError = { error: "bad_request", message: "Send the approval as application/json." };
const BAD_BODY: ApiError = { error: "bad_request", message: "The approval must name the hold it approves." };
const TOO_LARGE: ApiError = { error: "payload_too_large", message: "The approval body is too large." };
const INTERNAL: ApiError = { error: "internal_error", message: "The server could not process this approval." };
/** The campaign comes from the URL; the body names the call whose hold the scheduler saw. Anything else is refused. */
const BODY = z.object({ attemptId: z.string().min(1).max(80) }).strict();
const BODY_LIMIT = 256;
const JSON_TYPE = /^application\/json\s*(?:;|$)/i;

export function registerApproveRoute(app: FastifyInstance, deps: {
  events: EventStore; sandboxId: string; approve?: Approver; publicOrigin?: string;
  gate?: (req: FastifyRequest) => { code: 401 | 403; body: ApiError } | null;
  /** The approval budget, asked per request (an agency sandbox has none); spent only by a well-formed approval of a campaign that exists. */
  approvals?: Pick<TokenBuckets, "take">;
  /** True when the booked caregiver will get a call (a replacement follow-up is planned and live). */
  notifying?: (campaignId: string) => boolean;
}): void {
  app.post("/api/campaigns/:id/approve", {
    bodyLimit: BODY_LIMIT,
    // Before the body is read: another site learns nothing, and only JSON is ever parsed (no form or text bodies).
    onRequest: async (req, reply) => {
      if (!isSameOrigin(req, deps.publicOrigin)) return reply.code(403).send(FORBIDDEN);
      if (!JSON_TYPE.test(req.headers["content-type"] ?? "")) return reply.code(415).send(NOT_JSON);
      // Ruling PF10: sign-in (401/403) is settled before the body is read, so a malformed body never masks it.
      const denied = deps.gate?.(req);
      if (denied) return reply.code(denied.code).send(denied.body);
    },
    // Only the body parser's own errors blame the client. Anything else is ours: logged, and answered with fixed
    // text, so no engine message, path or status code reaches the browser (and a thrown non-Error is never a 200).
    errorHandler: (error: unknown, req: FastifyRequest, reply: FastifyReply) => {
      const code = (error as { code?: unknown } | null)?.code;
      if (code === "FST_ERR_CTP_BODY_TOO_LARGE") return reply.code(413).send(TOO_LARGE);
      if (typeof code === "string" && code.startsWith("FST_ERR_CTP_")) return reply.code(400).send(BAD_BODY);
      if (error instanceof SyntaxError) return reply.code(400).send(BAD_BODY);
      req.log.error({ err: error instanceof Error ? error : new Error(String(error)) }, "approval failed");
      return reply.code(500).send(INTERNAL);
    },
  }, async (req, reply) => {
    const body = BODY.safeParse(req.body);
    if (!body.success) return reply.code(400).send(BAD_BODY);
    // The same sandbox check as every read route: another sandbox's campaign is an unknown id, before any engine call.
    const { id } = req.params as { id?: string };
    const events = campaignEventsInScope(deps.events, deps.sandboxId, id);
    if (!events || typeof id !== "string") return reply.code(404).send(notFound());
    if (deps.approvals && !deps.approvals.take(req.ip)) return reply.code(429).send(RATE_LIMITED);
    if (!deps.approve) return reply.code(501).send(UNAVAILABLE);
    // The approval is for the hold the scheduler saw (the call it names). If the Board's hold is another one, or none, the
    // engine is not asked: approving would book whoever is held now. A booking of that same call still goes through, so a
    // repeated press gets the engine's honest answer. Residual race: the hold can still change between this fold and the
    // engine's compare-and-set, a window of milliseconds inside this one process; the engine re-validates what it books.
    const board = foldEvents(events);
    if (board.pending?.attemptId !== body.data.attemptId && board.receipt?.attemptId !== body.data.attemptId) {
      return { result: { kind: "hold_changed" }, notifying: false, bookedAt: null } satisfies ApproveResponse;
    }
    // The engine is the guard against double approval (compare-and-set on the shift row); this route only relays.
    // A failure in the engine is ours, whatever it is shaped like: a SyntaxError or a FST_ERR_CTP_* code from inside it must
    // not reach the error handler above, which would blame the client with a 400.
    let result: ApproveResult;
    try {
      result = await deps.approve(id);
    } catch (err) {
      req.log.error({ err: err instanceof Error ? err : new Error(String(err)) }, "approval failed");
      return reply.code(500).send(INTERNAL);
    }
    const filled = result.kind === "won" ? deps.events.forCampaign(id).find((e) => e.type === "shift.filled") : undefined;
    return { result, notifying: result.kind === "won" && (deps.notifying?.(id) ?? false), bookedAt: filled?.at ?? null } satisfies ApproveResponse;
  });
}
