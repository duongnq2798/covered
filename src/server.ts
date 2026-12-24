import { join } from "node:path";
import formbody from "@fastify/formbody";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyBaseLogger, type FastifyInstance, type FastifyReply } from "fastify";
import { makeEngineFactory } from "./app/callout-engine.js";
import type { RoleKits, UsageSink } from "./app/role-kits.js";
import type { Person, Role } from "./domain/types.js";
import type { CalloutToolDeps } from "./tools/callout.js";
import { configWarnings, DEFAULT_BASE_URL, type Config } from "./config.js";
import { calloutGreeting, calloutHints } from "./conversation/context.js";
import type { Repo } from "./domain/repo.js";
import type { LlmAdapter } from "./llm/types.js";
import { maskPhone, type Logger } from "./observability/log.js";
import { latencySummary } from "./observability/metrics.js";
import { RelaySession, type SessionTiming } from "./relay/session.js";
import { registerTwilioCallbacks } from "./telephony/callbacks.js";
import { registerOutboundTwiml, type OutboundDeps } from "./telephony/outbound.js";
import { validateWsUpgrade } from "./telephony/signature.js";
import type { TwilioDialer } from "./telephony/twilio-dialer.js";
import { twilioRequestOk } from "./telephony/verify.js";
import { callLang, voiceFor } from "./relay/voices.js";
import { buildRelayTwiml, hangupTwiml } from "./telephony/twiml.js";
import type { ApiError } from "./shared/api.js";
import type { EventStore } from "./coordination/events.js";
import { registerApproveRoute, type Approver } from "./web/approve.js";
import { registerAuthRoutes, type PasskeyDeps } from "./web/auth-routes.js";
import { denial, registerCampaignRoutes, type ReadGate } from "./web/campaigns.js";
import { registerProtection, type ProtectionLimits } from "./web/protection.js";
import { canApprove, canReadTranscripts, noStaffAuth, type StaffAuth } from "./web/staff-auth.js";
import { registerCampaignStream } from "./web/sse.js";
import { registerTryRoutes } from "./web/try-routes.js";
import type { JudgeLanes } from "./tryit/judge-lanes.js";
import type { CallInResult, RunService } from "./tryit/runs.js";
import { CALL_IN_REFUSED, CALL_IN_ROLE, callInOn, codePromptTwiml, sayAndHangUpTwiml } from "./tryit/call-in.js";
import type { RunsRepo } from "./tryit/runs-repo.js";
import { phoneModeOn } from "./tryit/phone.js";
import { registerWebApp } from "./web/static.js";
import type { SpendGovernor } from "./ops/spend.js";
import { buildStatus, readVersion } from "./web/status.js";

export function isLookupablePhone(v: string | undefined): v is string {
  return typeof v === "string" && /^\+\d{8,15}$/.test(v);
}

export interface WebDeps {
  /** The process's one event store (the campaign coordinator must emit through this same instance). */
  events?: EventStore;
  /** The clock the Board measures against (snapshot `serverNow`); the e2e server passes its SIM clock. */
  now?: () => Date;
  /** Test hook: faster heartbeats and catch-up polls. */
  streamTiming?: { heartbeatMs?: number; pollMs?: number; maxBufferBytes?: number };
  /** The built web app (default dist/web under the working directory); null serves no web files. */
  webRoot?: string | null;
  /** Books the held caregiver; absent until a campaign coordinator runs in this process (Plan 2b). */
  approve?: Approver;
  /** Meters real-call spend; absent until Plan 2b wiring, so /status reports spend as unmeasured. */
  spend?: SpendGovernor;
  /** Who is signed in (the web track's passkey sessions); default none: agency sandboxes stay closed, demo stays open (masked). */
  staffAuth?: StaffAuth;
  /** Staff sign-in (Plan 2b web). The same PasskeyStaffAuth must also be passed as `staffAuth`, so the gates see its sessions. */
  passkeys?: PasskeyDeps;
  limits?: Partial<ProtectionLimits>;
  /** Real phone legs: when set, the signed status and AMD callbacks are served. */
  twilio?: { dialer: TwilioDialer };
  /** Real outbound legs: when set, POST /twiml/outbound (signed) answers each candidate or follow-up leg with its relay TwiML. */
  outbound?: Omit<OutboundDeps, "config" | "repo">;
  /** True when the booked caregiver will get a call (a replacement follow-up is planned and live). */
  notifying?: (campaignId: string) => boolean;
  /** Role kits, per-role LLMs and usage metering for the relay engine factory. */
  engine?: { calloutDeps?: CalloutToolDeps; kits?: RoleKits; llmFor?: (role: Role) => LlmAdapter; onUsage?: UsageSink; onCalloutSession?: Parameters<typeof makeEngineFactory>[0]["onCalloutSession"] };
  /**
   * Try it (text mode): when set, /api/try/runs is served. Needs `events`. `callIn` (phone mode on, 2026-12-18): an unknown
   * caller to the agency number is asked for the access code and, with it, plays Lan in a run of their own.
   */
  tryit?: {
    runs: RunService; lanes: JudgeLanes; runsRepo: RunsRepo;
    callIn?: { start(i: { from: string | undefined; digits?: string; speech?: string }): Promise<CallInResult>; ended(sandboxId: string): void };
  };
  /** Test hook: relay session timing overrides. */
  relayTiming?: Partial<SessionTiming>;
}

export type ServerDeps = { config: Config; repo: Repo; llm: LlmAdapter; log: Logger; version?: string } & WebDeps;

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const { config, repo, log } = deps;
  for (const warning of configWarnings(config)) log.warn(warning);
  const app = Fastify({
    loggerInstance: log as FastifyBaseLogger,
    // One proxy hop (Caddy on the VPS, deploy/vps; the typed form of trustProxy: 1), so req.ip is the client.
    trustProxy: config.NODE_ENV === "production" ? (_address: string, hop: number) => hop < 1 : false,
    // A malformed percent-escape in an /api URL answers in the API's own error shape; other paths keep Fastify's default.
    frameworkErrors: (error, req, res) => {
      const reply = res as FastifyReply; // the hook is typed with an unknown reply payload; narrow it to the plain reply
      if (error.code === "FST_ERR_BAD_URL" && req.url.startsWith("/api/")) {
        const body: ApiError = { error: "bad_request", message: "The request URL is malformed." };
        return reply.code(400).headers({ "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }).send(body);
      }
      return reply.send(error);
    },
  });
  await app.register(formbody);
  await app.register(websocket);

  const protection = registerProtection(app, { baseUrl: config.baseUrl, limits: deps.limits });
  const staffAuth = deps.staffAuth ?? noStaffAuth;
  const sandboxId = config.DEMO_SANDBOX_ID;
  // Read per request: a sandbox's kind can change while the server runs.
  const kind = () => repo.sandboxKind(sandboxId) ?? "demo";
  const gate: ReadGate = {
    reader: (req, o) => canReadTranscripts(kind(), staffAuth.sessionFor(req, o), sandboxId),
    signedIn: (req) => staffAuth.sessionFor(req) !== null,
  };

  app.get("/healthz", async () => ({ ok: true }));
  app.get("/api/metrics/latency", async () => latencySummary(repo.latencyRows()));
  const version = deps.version ?? readVersion();
  app.get("/api/status", async () => buildStatus(repo, deps.now?.() ?? new Date(), version, deps.spend ? { ceilingUsd: deps.spend.ceilingUsd } : undefined));
  if (deps.events) {
    registerCampaignRoutes(app, { repo, events: deps.events, sandboxId: config.DEMO_SANDBOX_ID, gate });
    registerCampaignStream(app, { events: deps.events, sandboxId: config.DEMO_SANDBOX_ID, now: deps.now, gate, streams: protection.streams,
      extraHeaders: protection.hsts ? { "strict-transport-security": "max-age=31536000; includeSubDomains" } : undefined,
      canApprove: (req) => deps.approve !== undefined && canApprove(kind(), staffAuth.sessionFor(req), sandboxId), ...deps.streamTiming });
    // A configured public URL fixes the one origin approvals may come from; the local default leaves the Host comparison.
    const publicOrigin = config.baseUrl === DEFAULT_BASE_URL ? undefined : new URL(config.baseUrl).origin;
    registerApproveRoute(app, { events: deps.events, sandboxId: config.DEMO_SANDBOX_ID, approve: deps.approve, publicOrigin,
      gate: (req) => (canApprove(kind(), staffAuth.sessionFor(req), sandboxId) ? null : denial({ ...gate, reader: () => "denied" }, req)),
      // The demo's approval budget; an agency's staff are not limited by it. Chosen per request: kind can change at runtime.
      approvals: { take: (key) => kind() === "agency" || protection.approvals.take(key) }, notifying: deps.notifying });
  }
  if (deps.tryit && deps.events) {
    registerTryRoutes(app, {
      ...deps.tryit, events: deps.events, repo, config, tz: config.AGENCY_TZ, streams: protection.streams,
      stream: { now: deps.now, extraHeaders: protection.hsts ? { "strict-transport-security": "max-age=31536000; includeSubDomains" } : undefined, ...deps.streamTiming },
    });
  }
  if (deps.passkeys) {
    const publicOrigin = config.baseUrl === DEFAULT_BASE_URL ? undefined : new URL(config.baseUrl).origin;
    registerAuthRoutes(app, { ...deps.passkeys, publicOrigin });
  }
  const webRoot = deps.webRoot === undefined ? join(process.cwd(), "dist", "web") : deps.webRoot;
  if (webRoot !== null) registerWebApp(app, { root: webRoot, tryPhone: phoneModeOn(config) });

  const callIn = deps.tryit?.callIn && callInOn(config) ? deps.tryit.callIn : null;
  const codeUrl = (n: number) => `${config.baseUrl}/twiml/try/code?n=${n}`;
  /** Prompts for the access code a caller gets: the first, then two more after a wrong or empty answer. */
  const CODE_PROMPTS = 3;

  const hintsFor = (caller: Person | null) => calloutHints(caller, caller ? repo.upcomingShifts(caller.id, new Date(), 36) : []);

  app.post("/twiml/inbound", async (req, reply) => {
    if (!twilioRequestOk(config, req)) return reply.code(403).send("invalid signature");
    const p = (req.body ?? {}) as Record<string, string>;
    const caller = isLookupablePhone(p.From) ? repo.findPersonByPhone(config.DEMO_SANDBOX_ID, p.From) : null;
    // Try it by calling in: a caller the demo roster does not know is asked for the access code; nothing is stored yet.
    if (!caller && callIn) {
      req.log.info({ from: maskPhone(p.From) }, "inbound call: asking for the Try it access code");
      return reply.type("text/xml").send(codePromptTwiml({ actionUrl: codeUrl(1), voice: voiceFor("callout", config), retry: false }));
    }
    const existing = p.CallSid ? repo.findCallBySid(p.CallSid) : null;
    const callId = existing?.id ?? repo.createCall({
      sandboxId: config.DEMO_SANDBOX_ID, callSid: p.CallSid ?? null, role: "callout", direction: "inbound",
      personId: caller?.id ?? null, from: p.From ?? null, to: p.To ?? null, now: new Date(),
    });
    req.log.info({ callId, from: maskPhone(p.From), known: Boolean(caller) }, "inbound call");
    const twiml = buildRelayTwiml({
      wsUrl: config.wsUrl,
      actionUrl: `${config.baseUrl}/relay/ended?callId=${encodeURIComponent(callId)}`,
      greeting: calloutGreeting(config.AGENCY_NAME, caller, callLang(caller?.preferredLanguage)),
      parameters: { callId, role: "callout" },
      voice: voiceFor("callout", config, callLang(caller?.preferredLanguage)),
      hints: hintsFor(caller),
    });
    return reply.type("text/xml").send(twiml);
  });

  // The access code, by keypad (Digits) or voice (SpeechResult). Right: the caller's own run starts and the call connects to
  // Covered as Lan. Wrong or empty: asked again, at most CODE_PROMPTS times. Any other refusal is said, then the call ends.
  app.post("/twiml/try/code", async (req, reply) => {
    if (!twilioRequestOk(config, req)) return reply.code(403).send("invalid signature");
    const voice = voiceFor("callout", config);
    if (!callIn) return reply.type("text/xml").send(sayAndHangUpTwiml(CALL_IN_REFUSED.phone_off, voice));
    const p = (req.body ?? {}) as Record<string, string>;
    const n = Math.min(CODE_PROMPTS, Math.max(1, Number.parseInt(String((req.query as Record<string, unknown>).n ?? "1"), 10) || 1));
    const r = await callIn.start({ from: p.From, digits: p.Digits, speech: p.SpeechResult });
    req.log.info({ from: maskPhone(p.From), prompt: n, result: r.ok ? "started" : r.reason }, "Try it call-in"); // never the code
    if (!r.ok) {
      if ((r.reason === "bad_code" || r.reason === "no_code") && n < CODE_PROMPTS) {
        return reply.type("text/xml").send(codePromptTwiml({ actionUrl: codeUrl(n + 1), voice, retry: r.reason === "bad_code" }));
      }
      return reply.type("text/xml").send(sayAndHangUpTwiml(CALL_IN_REFUSED[r.reason], voice));
    }
    const lan = repo.getPerson(r.callerId);
    // The judge's number is stored nowhere: the calls row names Lan, the person the judge plays.
    const callId = repo.createCall({
      sandboxId: r.sandboxId, callSid: p.CallSid ?? null, role: "callout", direction: "inbound", personId: r.callerId, from: null, to: null, now: new Date(),
    });
    return reply.type("text/xml").send(buildRelayTwiml({
      wsUrl: config.wsUrl,
      actionUrl: `${config.baseUrl}/relay/ended?callId=${encodeURIComponent(callId)}`,
      preamble: CALL_IN_ROLE,
      // The same greeting and voice the call-out engine takes for this caller (callout-engine.ts), so the two match.
      greeting: calloutGreeting(config.AGENCY_NAME, lan, callLang(lan?.preferredLanguage)),
      parameters: { callId, role: "callout" },
      voice: voiceFor("callout", config, callLang(lan?.preferredLanguage)),
      hints: hintsFor(lan),
    }));
  });

  /**
   * Ends a call row and, for an inbound call-out, meters it. The action callback and the socket close arrive in either order
   * (Twilio does not order them); endCall is idempotent (first reason wins), so only the path that ends the call meters it, once.
   */
  const endCallMetered = (callId: string, reason: string): void => {
    if (!repo.endCall(callId, reason, new Date())) return;
    const call = repo.getCall(callId);
    const startedAt = repo.callStartedAt(callId);
    if (deps.spend && call?.role === "callout" && call.direction === "inbound" && startedAt) {
      deps.spend.recordCall({ sandboxId: call.sandboxId, campaignId: null, durationSec: (Date.now() - startedAt.getTime()) / 1000, answered: false, inbound: true });
    }
    // A call-in judge hung up: a run with no call-out yet is over (its own check; any other call is ignored there).
    if (call?.role === "callout" && call.direction === "inbound" && call.sandboxId !== config.DEMO_SANDBOX_ID) deps.tryit?.callIn?.ended(call.sandboxId);
  };

  app.post("/relay/ended", async (req, reply) => {
    if (!twilioRequestOk(config, req)) return reply.code(403).send("invalid signature");
    const callId = (req.query as Record<string, string | undefined>).callId;
    const p = (req.body ?? {}) as Record<string, string>;
    if (callId) endCallMetered(callId, p.SessionStatus ?? "ended");
    req.log.info({ callId, status: p.SessionStatus, handoffPresent: Boolean(p.HandoffData), handoffLength: p.HandoffData?.length ?? 0, error: p.ErrorCode }, "relay session ended");
    return reply.type("text/xml").send(hangupTwiml());
  });

  // Signed by Twilio, not staff: outside /api (no per-IP budget) and ungated; the signature check always runs.
  if (deps.twilio) registerTwilioCallbacks(app, { config, repo, dialer: deps.twilio.dialer, spend: deps.spend, now: deps.now });
  if (deps.outbound) registerOutboundTwiml(app, { config, repo, ...deps.outbound });

  const createEngine = makeEngineFactory({ repo, config, llm: deps.llm, log, ...deps.engine });

  app.get("/relay", {
    websocket: true,
    preValidation: async (req, reply) => {
      if (!config.VALIDATE_TWILIO_SIGNATURE) return;
      const sig = req.headers["x-twilio-signature"];
      const check = validateWsUpgrade(config.TWILIO_AUTH_TOKEN, typeof sig === "string" ? sig : undefined, config.baseUrl, "/relay");
      if (!check.valid) {
        req.log.warn("refused relay websocket upgrade with invalid signature");
        return reply.code(403).send("invalid signature");
      }
      req.log.info({ variant: check.variant }, "relay websocket signature verified");
    },
  }, (socket, req) => {
    new RelaySession({
      socket, createEngine, log: req.log, timing: deps.relayTiming,
      // Twilio may never hit the action URL (e.g. the process restarts); endCall is idempotent, first reason wins.
      onClosed: (reason, callId) => { if (callId) endCallMetered(callId, reason); },
    });
  });

  return app;
}
