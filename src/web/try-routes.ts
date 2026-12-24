import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Config } from "../config.js";
import type { EventStore } from "../coordination/events.js";
import type { Repo } from "../domain/repo.js";
import type { ApiError, TryErrorBody, TryOptions, TryReceiptFound, TryRefusalBody, TryRefusalReason, TryRunCreated, TryRunStatus } from "../shared/api.js";
import { foldEvents } from "../shared/board-reducer.js";
import { RUN_ID } from "../shared/routes.js";
import type { JudgeLanes } from "../tryit/judge-lanes.js";
import { buildReceipt } from "../tryit/receipt.js";
import type { PhoneRequest, RunService } from "../tryit/runs.js";
import type { RunRow, RunsRepo } from "../tryit/runs-repo.js";
import { callInNumber } from "../tryit/call-in.js";
import { callMeCountries } from "../tryit/phone.js";
import { summarize } from "./campaigns.js";
import type { ConcurrencyCap } from "./rate-limit.js";
import { registerScopedStream, type StreamDeps } from "./sse.js";

export const runNotFound = (): ApiError => ({ error: "not_found", message: "No run with this id." });

/** Exact words, shared with the web (spec 3.3). Never carries the access code or the number. */
export function tryRefusalMessage(reason: TryRefusalReason, c: Config): { code: 400 | 403 | 429 | 503; message: string } {
  switch (reason) {
    case "phone_off": return { code: 503, message: "Phone mode is off right now. Try text mode." };
    case "bad_code": return { code: 403, message: "That access code isn't right." };
    case "code_tries": return { code: 429, message: "Too many wrong access codes today. Try text mode, or come back tomorrow." };
    case "consent": return { code: 400, message: "Tick the box to confirm this is your phone." };
    case "bad_number": return { code: 400, message: "That number can't be called. Check it, or try text mode." };
    case "country": return { code: 400, message: `Phone mode can call only these countries: ${c.TRY_PHONE_COUNTRIES.join(", ")}.` };
    case "daily_budget": return { code: 503, message: "Today's live demo budget is used up. Watch a recorded run, or come back after midnight UTC." };
    case "ip_limit": return { code: 429, message: "You've tried it a few times today. Watch a recorded run, or come back tomorrow." };
    case "number_limit": return { code: 429, message: `Phone mode is limited to ${c.TRY_PHONE_CALLS_PER_NUMBER_PER_DAY} calls per number per day. Try text mode, or come back tomorrow.` };
    case "phone_daily_limit": return { code: 503, message: "Today's phone calls are used up. Try text mode, or come back after midnight UTC." };
    case "busy": return { code: 503, message: "A few people are trying it right now. Try again in a minute." };
  }
}

/** The phone part of a start, or "malformed" (refused as bad_number); undefined starts a text run. */
function phonePart(body: unknown): PhoneRequest | "malformed" | undefined {
  const p = (body as { phone?: unknown } | null)?.phone;
  if (p === undefined) return undefined;
  if (p === null || typeof p !== "object") return "malformed";
  const { accessCode, number, country, consent } = p as Record<string, unknown>;
  if (typeof accessCode !== "string" || typeof number !== "string" || typeof country !== "string" || typeof consent !== "boolean") return "malformed";
  if (accessCode.length > 200 || number.length > 50 || country.length > 8) return "malformed";
  return { accessCode, number, country, consent };
}

const PHONE_RUN: TryErrorBody = { error: "phone_run", message: "This run is on your phone: talk to Covered there." };

const SAY_STATUS = { empty: 400, too_long: 400, too_many: 409, not_open: 409, ended: 409, spend_cap: 409 } as const;
const SAY_WORDS: Record<keyof typeof SAY_STATUS, string> = {
  empty: "Type something to say.", too_long: "That message is too long.", too_many: "You have used all your messages for this run.",
  not_open: "Answer the call first.", ended: "This run has ended.", spend_cap: "This run has reached its spending limit.",
};
const ANSWER_WORDS = { not_ringing: "Nobody is ringing right now.", already_answered: "The call was already answered." };
const RECEIPT_CODE_WORDS = {
  bad_receipt_code: "No receipt has that code. Check the six digits; receipts are kept for 7 days.",
  receipt_code_tries: "Too many wrong receipt codes today. Try again tomorrow.",
} as const;
const KEY_NEEDED: TryErrorBody = { error: "key_required", message: "This run's key is missing or wrong." };

export interface TryRouteDeps {
  runs: RunService; runsRepo: RunsRepo; lanes: JudgeLanes; events: EventStore; repo: Repo; config: Config; tz: string;
  streams?: ConcurrencyCap;
  stream: Omit<StreamDeps, "events" | "sandboxId" | "canApprove" | "gate" | "streams">;
}

/**
 * Try it's HTTP face (spec §3). The run id is the read capability; the write key (header x-try-key, never a URL or cookie)
 * is the write one. An unknown, malformed and purged id answer the same 404 on every route.
 */
export function registerTryRoutes(app: FastifyInstance, deps: TryRouteDeps): void {
  const readable = (id: unknown): RunRow | null => (typeof id === "string" && RUN_ID.test(id) ? deps.runsRepo.find(id) : null);
  // A call-in run (the judge called Covered) has a receipt and its summary, opened with the code said on the call. It is played
  // on the phone only, so its live page, stream and write routes answer 404.
  const known = (id: unknown): RunRow | null => {
    const run = readable(id);
    return run && run.mode !== "call_in" ? run : null;
  };
  const missing = (reply: FastifyReply) => reply.code(404).send(runNotFound());
  const idOf = (req: FastifyRequest) => (req.params as { id?: string }).id;

  /** Read routes: 404 or the run. Write routes: 404, then 401 without the exact key. */
  const writable = (req: FastifyRequest, reply: FastifyReply): RunRow | null => {
    const run = known(idOf(req));
    if (!run) { void missing(reply); return null; }
    const key = req.headers["x-try-key"];
    const ok = deps.runs.checkWrite(run.id, typeof key === "string" ? key : undefined);
    if (!ok) { void reply.code(401).send(KEY_NEEDED); return null; }
    return ok;
  };

  app.post("/api/try/runs", async (req, reply) => {
    const phone = phonePart(req.body);
    const r = phone === "malformed" ? { ok: false as const, reason: "bad_number" as const } : await deps.runs.create(req.ip, phone);
    if (!r.ok) {
      const refusal = tryRefusalMessage(r.reason, deps.config);
      return reply.code(refusal.code).send({ error: r.reason, message: refusal.message } satisfies TryRefusalBody);
    }
    return reply.code(201).send({ runId: r.runId, writeKey: r.writeKey } satisfies TryRunCreated);
  });

  app.get("/api/try/options", async () => {
    const countries = callMeCountries(deps.config);
    return { phone: countries.length > 0 ? { countries } : null, callIn: callInNumber(deps.config) } satisfies TryOptions;
  });

  app.post("/api/try/receipt-code", async (req, reply) => {
    const r = deps.runs.receiptRun(req.ip, (req.body as { code?: unknown } | null)?.code);
    if (r.ok) return { runId: r.runId } satisfies TryReceiptFound;
    return reply.code(r.reason === "receipt_code_tries" ? 429 : 404).send({ error: r.reason, message: RECEIPT_CODE_WORDS[r.reason] } satisfies TryErrorBody);
  });

  app.get("/api/try/runs/:id", async (req, reply) => {
    const run = readable(idOf(req));
    const summary = run ? summarize(foldEvents(deps.events.forCampaign(run.campaignId))) : null;
    return summary ?? missing(reply);
  });

  app.get("/api/try/runs/:id/status", async (req, reply): Promise<TryRunStatus | FastifyReply> => {
    const run = known(idOf(req));
    if (!run) return missing(reply);
    return {
      mode: run.mode === "phone" ? "phone" : "text", endedAt: run.endedAt, endReason: run.endReason,
      messagesLeft: run.endedAt ? 0 : deps.runs.messagesLeft(run.id), maxMinutes: deps.config.TRY_RUN_MAX_MINUTES,
      callError: run.dialError === "twilio_21216" ? "us_calls_blocked" : null,
    };
  });

  app.get("/api/try/runs/:id/receipt", async (req, reply) => {
    const run = readable(idOf(req));
    if (!run) return missing(reply);
    const minh = run.mode === "call_in" ? null : deps.runs.minhAttempt(run);
    const callId = run.mode === "call_in" ? deps.repo.inboundCallOf(run.sandboxId) : minh ? deps.repo.callIdForAttempt(minh) : null;
    return buildReceipt({
      run, events: deps.events.forCampaign(run.campaignId), turns: callId ? deps.repo.turnTimings(callId) : [], tz: deps.tz,
      words: run.mode === "call_in" && callId ? deps.repo.callWords(run.sandboxId, callId) : undefined,
    });
  });

  app.post("/api/try/runs/:id/answer", async (req, reply) => {
    const run = writable(req, reply);
    if (!run) return reply;
    if (run.mode === "phone") return reply.code(409).send(PHONE_RUN);
    const attemptId = deps.runs.minhAttempt(run);
    const r = attemptId && !run.endedAt ? await deps.lanes.answer({ sandboxId: run.sandboxId, attemptId }) : { ok: false as const, reason: "not_ringing" as const };
    if (!r.ok) return reply.code(409).send({ error: r.reason, message: ANSWER_WORDS[r.reason] } satisfies TryErrorBody);
    return reply.code(204).send();
  });

  app.post("/api/try/runs/:id/say", async (req, reply) => {
    const run = writable(req, reply);
    if (!run) return reply;
    if (run.mode === "phone") return reply.code(409).send(PHONE_RUN);
    const text = (req.body as { text?: unknown } | null)?.text;
    const r = deps.runs.say(run, typeof text === "string" ? text : "");
    if (!r.ok) return reply.code(SAY_STATUS[r.reason]).send({ error: r.reason, message: SAY_WORDS[r.reason] } satisfies TryErrorBody);
    return reply.code(204).send();
  });

  app.post("/api/try/runs/:id/hang-up", async (req, reply) => {
    const run = writable(req, reply);
    if (!run) return reply;
    if (run.mode === "phone") return reply.code(204).send(); // the judge hangs up their own phone
    const attemptId = deps.runs.minhAttempt(run);
    if (attemptId) await deps.lanes.hangUp(attemptId);
    return reply.code(204).send();
  });

  registerScopedStream(app, {
    ...deps.stream, events: deps.events, streams: deps.streams, canApprove: () => false, gate: { reader: () => "masked", signedIn: () => false }, path: "/api/try/runs/:id/stream", notFound: runNotFound,
    resolve: (id) => { const run = known(id); return run ? { campaignId: run.campaignId, sandboxId: run.sandboxId } : null; },
  });
}
