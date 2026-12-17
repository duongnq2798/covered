import type { FastifyInstance } from "fastify";
import type { Config } from "../config.js";
import type { SpendGovernor } from "../ops/spend.js";
import { followupKey, type TwilioDialer } from "./twilio-dialer.js";
import { twilioRequestOk } from "./verify.js";

/** What the callbacks need from storage; structural, so telephony stays free of the domain layer (spec §6.1). `Repo` satisfies it. */
export interface CallbackStore {
  recordTwilioEvent(callSid: string, event: string, at: Date): boolean;
  hasTwilioEvent(callSid: string, event: string): boolean;
  hasTwilioEvents(callSid: string): boolean;
  meterOnce(callSid: string, at: Date, write: () => void): boolean;
  callSpendOwner(callSid: string): { sandboxId: string; campaignId: string | null } | null;
  findCallBySid(callSid: string): { id: string } | null;
  endCall(id: string, reason: string, now: Date): boolean;
}

const FINAL = new Set(["completed", "busy", "no-answer", "failed", "canceled"]);

/** ?attempt=<id> or ?followup=<n>: which leg a callback is about (the dialer put it in the URL it gave Twilio). */
export function legKeyOf(query: unknown): string | null {
  const q = (query ?? {}) as Record<string, string | undefined>;
  if (q.attempt && /^[\w-]{1,80}$/.test(q.attempt)) return q.attempt;
  if (q.followup && /^\d{1,12}$/.test(q.followup)) return followupKey(Number(q.followup));
  return null;
}

/**
 * Status and async-AMD callbacks (spec §2.4). Signed, idempotent per (CallSid, event) through twilio_events, and 204 on success.
 * A replay changes nothing. An unknown leg, or a CallSid that is not the leg's, answers 404.
 * A callback's key is recorded only after it was accepted and handled (ruling PF7), so a refused or failed request is retried by Twilio and processed.
 * A signed callback for a leg that already ended (late, after a watchdog or cancel end) is valid: it is recorded and answered 204,
 * when Twilio has already told us about that CallSid; a CallSid we never heard of is a 404.
 */
export function registerTwilioCallbacks(app: FastifyInstance, deps: { config: Config; repo: CallbackStore; dialer: TwilioDialer; spend?: SpendGovernor; now?: () => Date }): void {
  const now = deps.now ?? (() => new Date());

  app.post("/twilio/status", async (req, reply) => {
    if (!twilioRequestOk(deps.config, req)) return reply.code(403).send("invalid signature");
    const key = legKeyOf(req.query);
    const p = (req.body ?? {}) as Record<string, string>;
    if (!key || !p.CallSid || !p.CallStatus) return reply.code(400).send("missing leg or fields");
    const event = `status:${p.CallStatus}`;
    if (deps.repo.hasTwilioEvent(p.CallSid, event)) return reply.code(204).send();
    const out = await deps.dialer.onStatus(key, { callSid: p.CallSid, status: p.CallStatus, durationSec: Number(p.CallDuration ?? 0) || 0 });
    const durationSec = Number(p.CallDuration ?? 0) || 0;
    const sid = p.CallSid;
    // Metered at most once per CallSid, whichever path reaches it first (the dialer's end, or a final callback it no longer knew).
    const meter = (owner: { sandboxId: string; campaignId: string | null }, answered: boolean, secs: number) => {
      if (deps.spend) {
        const spend = deps.spend;
        deps.repo.meterOnce(sid, now(), () => { spend.recordCall({ ...owner, durationSec: secs, answered }); });
      }
    };
    if (!out.known) {
      if (FINAL.has(p.CallStatus)) {
        // The dialer already forgot this leg (watchdog or cancel end, or a retry after a failure): bill from the callback itself.
        const owner = deps.repo.callSpendOwner(p.CallSid);
        if (!owner) return reply.code(404).send("unknown leg");
        meter(owner, p.CallStatus === "completed", durationSec);
        const call = deps.repo.findCallBySid(p.CallSid);
        if (call) deps.repo.endCall(call.id, p.CallStatus, now());
      } else if (!deps.repo.hasTwilioEvents(p.CallSid)) return reply.code(404).send("unknown leg");
      deps.repo.recordTwilioEvent(p.CallSid, event, now()); // a late callback for a leg that already ended
      return reply.code(204).send();
    }
    if (out.ended) {
      meter({ sandboxId: out.ended.sandboxId, campaignId: out.ended.campaignId }, out.ended.answered, out.ended.durationSec);
      const call = deps.repo.findCallBySid(p.CallSid);
      if (call) deps.repo.endCall(call.id, p.CallStatus, now());
    }
    deps.repo.recordTwilioEvent(p.CallSid, event, now());
    return reply.code(204).send();
  });

  app.post("/twilio/amd", async (req, reply) => {
    if (!twilioRequestOk(deps.config, req)) return reply.code(403).send("invalid signature");
    const key = legKeyOf(req.query);
    const p = (req.body ?? {}) as Record<string, string>;
    if (!key || !p.CallSid || !p.AnsweredBy) return reply.code(400).send("missing leg or fields");
    if (deps.repo.hasTwilioEvent(p.CallSid, "amd")) return reply.code(204).send();
    const handled = await deps.dialer.onAmd(key, { callSid: p.CallSid, answeredBy: p.AnsweredBy });
    // false: the leg already ended or already answered. Valid and late when we know this CallSid; otherwise not ours.
    if (!handled && !deps.repo.hasTwilioEvents(p.CallSid)) return reply.code(404).send("unknown leg");
    deps.repo.recordTwilioEvent(p.CallSid, "amd", now());
    return reply.code(204).send();
  });
}
