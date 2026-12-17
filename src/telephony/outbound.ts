import type { FastifyInstance } from "fastify";
import type { Config } from "../config.js";
import { openingGreeting } from "../conversation/lane-lines.js";
import type { Repo } from "../domain/repo.js";
import { maskPhone } from "../observability/log.js";
import { voiceFor, type CallLang } from "../relay/voices.js";
import { legKeyOf } from "./callbacks.js";
import { buildRelayTwiml, hangupTwiml, sayTwiml } from "./twiml.js";
import { twilioRequestOk } from "./verify.js";

export interface FollowupCallInfo {
  sandboxId: string; role: "followup" | "family" | "scheduler"; personId: string | null;
  /** What plays on connect, before the AMD verdict: the AI disclosure, naming nobody (ruling I2). */
  greeting: string;
  /** The call's language; unset means English. Only a callback to a Vietnamese caller is "vi" for now. */
  lang?: CallLang;
  /** The names, shift and news: said only once AMD says a person is there, never on a machine. */
  news: string;
}
export interface OutboundDeps {
  config: Config; repo: Repo; now?: () => Date;
  /** Board facts the candidate leg needs (the offer is spoken later, after AMD); null when the campaign is unknown. */
  shiftOf(campaignId: string): { clientName: string; startAt: string } | null;
  /** The follow-up this leg is for, still owed; null hangs up. */
  followupCall?(followupId: number): FollowupCallInfo | null;
  /** A follow-up leg that connected with nothing left to say: one polite line, then hang up (instead of a bare hang-up). */
  followupFarewell?(followupId: number): string | null;
  /** Try it: whether a judge sandbox's run is still live. Without it, no judge leg is served a call. */
  judgeRunLive?(sandboxId: string): boolean;
}

/** Attempts whose call may still go ahead: dialing (AMD pending) or already answered. */
const CALLABLE = new Set(["dialing", "talking"]);

/**
 * The URL Twilio fetches when an outbound leg connects (spec §2.3). Identity comes from the signed URL Covered gave Twilio,
 * never from a phone lookup. The calls row (role, attempt or follow-up, person) is written before the TwiML is returned,
 * so the relay's setup finds it. A replay of the same CallSid reuses the row.
 */
export function registerOutboundTwiml(app: FastifyInstance, deps: OutboundDeps): void {
  const { config, repo } = deps;
  const now = deps.now ?? (() => new Date());

  app.post("/twiml/outbound", async (req, reply) => {
    if (!twilioRequestOk(config, req)) return reply.code(403).send("invalid signature");
    const key = legKeyOf(req.query);
    const p = (req.body ?? {}) as Record<string, string>;
    const xml = (s: string) => reply.type("text/xml").send(s);
    if (!key || !p.CallSid) return xml(hangupTwiml());
    const existing = repo.findCallBySid(p.CallSid);

    if (key.startsWith("fu:")) {
      const followupId = Number(key.slice(3));
      const info = deps.followupCall?.(followupId) ?? null;
      if (!info) {
        const farewell = deps.followupFarewell?.(followupId) ?? null;
        return xml(farewell ? sayTwiml(farewell, voiceFor("scheduler", config)) : hangupTwiml());
      }
      const callId = existing?.id ?? repo.createCall({
        sandboxId: info.sandboxId, callSid: p.CallSid, role: info.role, direction: "outbound", personId: info.personId,
        from: p.From ?? null, to: p.To ?? null, followupId, now: now(),
      });
      req.log.info({ callId, role: info.role, to: maskPhone(p.To) }, "outbound follow-up connected");
      return xml(buildRelayTwiml({
        wsUrl: config.wsUrl, actionUrl: `${config.baseUrl}/relay/ended?callId=${encodeURIComponent(callId)}`,
        greeting: info.greeting, parameters: { callId, role: info.role, followupId: String(followupId) }, voice: voiceFor(info.role, config, info.lang ?? "en"),
      }));
    }

    // Any sandbox's leg (demo, judge, agency): the attempt id came from the signed URL Covered gave Twilio, and its campaign names the sandbox.
    const sandboxId = repo.sandboxOfAttempt(key);
    const a = sandboxId ? repo.attemptForCall(sandboxId, key) : null;
    const shift = a ? deps.shiftOf(a.campaignId) : null;
    if (!sandboxId || !a || !shift || !CALLABLE.has(a.status)) return xml(hangupTwiml());
    // A judge's number lives only on the live run's Minh (Try it phone spec §3.5): a leg of an ended run (the judge picked up
    // after a restart or the run's end) is hung up, and a judge sandbox's calls row never keeps From or To.
    const judge = repo.sandboxKind(sandboxId) === "judge";
    if (judge && !(deps.judgeRunLive?.(sandboxId) ?? false)) return xml(hangupTwiml());
    const callId = existing?.id ?? repo.createCall({
      sandboxId, callSid: p.CallSid, role: "candidate", direction: "outbound", personId: a.caregiverId,
      from: judge ? null : p.From ?? null, to: judge ? null : p.To ?? null, attemptId: a.attemptId, now: now(),
    });
    // Plays before the AMD verdict, so it names nobody; the relay session speaks the offer once a person is there (ruling I2).
    const greeting = openingGreeting(config.AGENCY_NAME);
    req.log.info({ callId, attemptId: a.attemptId, to: maskPhone(p.To) }, "outbound candidate leg connected");
    return xml(buildRelayTwiml({
      wsUrl: config.wsUrl, actionUrl: `${config.baseUrl}/relay/ended?callId=${encodeURIComponent(callId)}`,
      greeting, parameters: { callId, role: "candidate", attemptId: a.attemptId }, voice: voiceFor("candidate", config),
    }));
  });
}
