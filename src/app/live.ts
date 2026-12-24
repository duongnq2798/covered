import Anthropic from "@anthropic-ai/sdk";
import type { FastifyInstance } from "fastify";
import { applyDemoPhones } from "../../db/demo-phones.js";
import { applyDemoCallerLanguage } from "../../db/demo-language.js";
import { seedSandbox } from "../../db/seed.js";
import { liveConfigProblems, type Config } from "../config.js";
import { CampaignCoordinator } from "../coordination/campaign.js";
import { createSystemClock, type Clock } from "../coordination/clock.js";
import { EventStore } from "../coordination/events.js";
import { recoverCampaigns } from "../coordination/recovery.js";
import { openDb, type Db } from "../domain/db.js";
import { Repo } from "../domain/repo.js";
import type { Role } from "../domain/types.js";
import { AnthropicAdapter } from "../llm/anthropic.js";
import type { LlmAdapter } from "../llm/types.js";
import { createLogger, type Logger } from "../observability/log.js";
import { pricesFrom, SpendGovernor } from "../ops/spend.js";
import type { SessionTiming } from "../relay/session.js";
import { voiceFor } from "../relay/voices.js";
import { buildServer, type ServerDeps } from "../server.js";
import type { Dialer } from "../telephony/dialer.js";
import { DEMO_CALL_LINE } from "../conversation/lane-lines.js";
import { FakeDialer } from "../telephony/fake-dialer.js";
import { RoutingDialer } from "../telephony/routing-dialer.js";
import { TwilioDialer, twilioRest, type TwilioRest } from "../telephony/twilio-dialer.js";
import type { JudgeLanes } from "../tryit/judge-lanes.js";
import { createTryitWiring } from "../tryit/wiring.js";
import { CALL_IN_LIMIT, CallInDesk } from "../tryit/call-in.js";
import type { CalloutToolDeps } from "../tools/callout.js";
import { RunService } from "../tryit/runs.js";
import { RunsRepo } from "../tryit/runs-repo.js";
import { toApproveResult } from "../web/approve.js";
import { calloutDepsFor, coordinatorOnError } from "./coordinator-deps.js";
import { FollowupDispatcher } from "./followups.js";
import { candidateKit } from "./kits/candidate-kit.js";
import { followupKit } from "./kits/followup-kit.js";
import { schedulerKit } from "./kits/scheduler-kit.js";
import { LaneHub } from "./lane-hub.js";
import type { UsageSink, RoleKits } from "./role-kits.js";

export interface LiveOptions {
  db?: Db; rest?: TwilioRest; clock?: Clock; llm?: LlmAdapter; llmFor?: (role: Role) => LlmAdapter; log?: Logger;
  relayTiming?: Partial<SessionTiming>; startWaitMs?: number; amdFallbackMs?: number;
  /** The web track passes staffAuth and its own route deps here, without editing this file. */
  serverDeps?: Partial<ServerDeps>;
}
export interface Live {
  app: FastifyInstance; coordinator: CampaignCoordinator; dispatcher: FollowupDispatcher | null; spend: SpendGovernor; db: Db; dialer: Dialer;
  /** Try it (spec 2026-12-12): judge runs, in both telephony modes, never on the carrier. */
  runs: RunService; tryit: { lanes: JudgeLanes; runsRepo: RunsRepo };
  stop(): Promise<void>;
}

const HOUR = 3_600_000;

/**
 * Everything the server process runs (spec §1). main.ts calls this; tests call it with fakes and no network.
 * TELEPHONY=fake is the free demo: nobody is really called, scripted personas play the caregivers, campaigns are "sim".
 * TELEPHONY=twilio places real calls through the Twilio REST seam, behind the spend gate, and labels campaigns "live".
 * The fake dialer and scripted personas are constructed only in fake mode; nothing paid runs there but the inbound call-out's LLM.
 */
export async function buildLive(config: Config, o: LiveOptions = {}): Promise<Live> {
  // Real calls only with every setting right, whoever starts the process; checked before anything is opened, seeded or dialed.
  if (config.telephony === "twilio") {
    const problems = liveConfigProblems(config);
    if (problems.length > 0) throw new Error(`refusing to start with TELEPHONY=twilio: ${problems.join(" ")}`);
  }
  const log = o.log ?? createLogger(config.LOG_LEVEL);
  const ownDb = !o.db;
  const db = o.db ?? openDb(config.DB_PATH);
  const repo = new Repo(db);
  const clock = o.clock ?? createSystemClock();
  if (!repo.sandboxExists(config.DEMO_SANDBOX_ID)) {
    seedSandbox(db, { sandboxId: config.DEMO_SANDBOX_ID, now: clock.now(), callerPhone: config.DEMO_CALLER_PHONE });
    log.info({ sandbox: config.DEMO_SANDBOX_ID }, "seeded demo sandbox");
  }
  // The owner's own phones on the demo people (DEMO_CALLER_PHONE, DEMO_PHONE_*), on every boot so the sandbox matches the
  // settings; unset means the fictional number. The log names the people, never a number.
  const onRealPhones = applyDemoPhones(db, { sandboxId: config.DEMO_SANDBOX_ID, phones: config, twilioNumber: config.TWILIO_PHONE_NUMBER });
  if (onRealPhones.length > 0) log.info({ people: onRealPhones }, "demo people on real phones");
  applyDemoCallerLanguage(db, { sandboxId: config.DEMO_SANDBOX_ID, language: config.DEMO_CALLER_LANGUAGE });
  // One event store per process: the Board's streams, the coordinator and the follow-up dispatcher share it.
  const events = new EventStore(db, (err) => log.error({ err }, "event listener failed"));
  const anthropic = (model: string) => new AnthropicAdapter(new Anthropic(), { model, effort: config.LLM_EFFORT, maxTokens: 2048, fallbacks: config.LLM_FALLBACKS });
  const llm = o.llm ?? anthropic(config.LLM_MODEL);
  // Live voice turns (every role, the call-out included) use VOICE_MODEL, which defaults to LLM_MODEL (spec §2.9).
  const voiceLlm = o.llm ?? (config.voiceModel === config.LLM_MODEL ? llm : anthropic(config.voiceModel));
  const llmFor = o.llmFor ?? (() => voiceLlm);
  const spend = new SpendGovernor({ repo, clock, prices: pricesFrom(config), dailyCeilingUsd: config.DAILY_SPEND_CEILING_USD, campaignCapUsd: config.CAMPAIGN_SPEND_CAP_USD });
  const onError = coordinatorOnError(log);
  // `runs` is built after the lanes that carry onUsage, so it is reached through a holder.
  const runsRef: { current: RunService | null } = { current: null };
  const onUsage: UsageSink = (s, u) => {
    spend.recordLlm({ sandboxId: s.sandboxId, campaignId: s.campaignId, inputTokens: u.inputTokens, outputTokens: u.outputTokens });
    if (repo.sandboxKind(s.sandboxId) === "judge") runsRef.current?.checkSpend(s.sandboxId);
  };

  let coordinator: CampaignCoordinator;
  /**
   * A call-in judge reported the call-out: the campaign becomes the run's (so the run ends when it settles), the caller is
   * asked to stay on the line, and from then on hears what the coordinator tells the caller. Any other caller: unchanged.
   */
  const callInAware = (base: CalloutToolDeps): CalloutToolDeps => ({
    ...base,
    startCampaign: async (campaignId, ctx) => {
      if (!wiring.isCallIn(ctx.sandboxId)) return base.startCampaign!(campaignId, ctx);
      runsRef.current?.bindCampaign(ctx.sandboxId, campaignId);
      const r = await base.startCampaign!(campaignId, ctx);
      desk.follow(ctx.sandboxId, campaignId); // after start: what start already decided is in the tool's own words
      return { ...r, stayOnLine: true };
    },
  });
  let dispatcher: FollowupDispatcher | null = null;
  let dialer: Dialer;
  let extra: Partial<ServerDeps>;

  // ── Try it, both modes: a judge sandbox's legs go to their own fake phone, never to the carrier (spec 2026-12-12 §3.4).
  const runsRepo = new RunsRepo(db);
  const now = () => clock.now();
  const wiring = createTryitWiring({ db, repo, config, clock, log, onError, coordinator: () => coordinator });
  const { isJudge, judgePlayedByAi, judgeFake, judgeAnswered, playLane, laneEnded: tryitLaneEnded } = wiring;
  const routed = (other: Dialer) => new RoutingDialer({
    judge: judgeFake, other, isJudge, isPhoneLeg: wiring.isPhoneLeg, sandboxOf: wiring.attemptSandbox,
    // The carrier refused a phone run's call (Twilio 21216: this account may not call +1): the run's page says so.
    onPhoneLegRefused: (attemptId, error) => runsRepo.noteDialError(attemptId, error),
  });
  // Try it by calling in (2026-12-18): what the coordinator tells the caller is said on the judge's own call.
  const desk = new CallInDesk({
    events, board: (id) => coordinator.board(id), onError,
    receiptCode: (sandboxId) => runsRepo.findBySandbox(sandboxId)?.receiptCode ?? null,
    onClosing: (sandboxId, spoken) => {
      const callId = repo.inboundCallOf(sandboxId);
      const t = Date.now();
      if (callId) repo.recordTurn(callId, { userText: "", spoken, interrupted: false, synthetic: true, tPrompt: t, tFirstDelta: null, tFirstSend: t, tDone: t, toolMs: {} });
    },
  });

  let td: TwilioDialer | null = null;
  if (config.telephony === "twilio") {
    // No AnsweredBy this long after the answer: the leg counts as human (ruling: AMD fallback).
    const amdFallbackMs = o.amdFallbackMs ?? 35_000;
    const twilioDialer = new TwilioDialer({
      rest: o.rest ?? twilioRest(config.TWILIO_ACCOUNT_SID, config.TWILIO_AUTH_TOKEN), from: config.TWILIO_PHONE_NUMBER,
      // MAX_LIVE_LEGS is the global cap across campaigns and follow-ups; the coordinator passes each campaign's legCap (2 × wave size).
      baseUrl: config.baseUrl, maxLegs: config.MAX_LIVE_LEGS, amdFallbackMs, log,
    });
    td = twilioDialer;
    dialer = twilioDialer;
    const router = routed(twilioDialer);
    const hub = new LaneHub({ dialer: twilioDialer, agency: config.AGENCY_NAME, voice: voiceFor("candidate", config), log, silentOnMachine: wiring.isPhoneLeg });
    const c = new CampaignCoordinator({
      db, events, dialer: router, clock, tz: config.AGENCY_TZ, onError, startWaitMs: o.startWaitMs,
      sourceFor: (sb) => (isJudge(sb) ? "sim" : "live"),
      turnText: wiring.turnText,
      playedByAi: (cg) => judgePlayedByAi(cg) ?? false,
      // The lane counts as answered only at the AMD verdict, which can come up to amdFallbackMs after a pick-up at the ring
      // timeout: the no-verdict backstop (from the ring timeout) waits past it, or it would cut answered calls (ruling I1).
      backstopMs: amdFallbackMs + 10_000,
      // A phone run's voicemail gets no message (the hub only hangs up): the event says so, so no surface claims one was left.
      machineNoMessage: wiring.isPhoneLeg,
      onAnswered: (lane) => (isJudge(lane.sandboxId) && !wiring.isPhoneLeg(lane.attemptId) ? judgeAnswered(lane) : hub.onAnswered(lane)),
      onLaneEnded: (attemptId) => { hub.forget(attemptId); tryitLaneEnded(router, attemptId); },
      // Every new wave must fit under the daily ceiling and the campaign cap; a refusal escalates and dials nobody.
      spendGate: ({ campaignId, legs }) => spend.admitWave({ campaignId, legs }),
    });
    coordinator = c;
    hub.bindCoordinator(c);
    // Follow-ups are metered (status callbacks) but never gated: they tell people what was already decided (PF8).
    // A judge run's follow-ups (its scheduler, family, callbacks) would be real calls: they are never planned or placed.
    const fd = new FollowupDispatcher({ db, repo, events, dialer: twilioDialer, config, clock, log, boardOf: (id) => c.board(id), skipSandbox: isJudge });
    dispatcher = fd;
    const kits: RoleKits = {
      candidate: candidateKit({ repo, config, coordinator: c, hub, now, demoLine: (a) => (wiring.isPhoneLeg(a) ? DEMO_CALL_LINE : null) }),
      followup: followupKit({ dispatcher: fd, config }),
      family: followupKit({ dispatcher: fd, config }),
      scheduler: schedulerKit({ dispatcher: fd, coordinator: c, repo, config, now }),
    };
    extra = {
      twilio: { dialer: twilioDialer },
      outbound: {
        now,
        shiftOf: (id) => { const s = c.board(id).shift; return s ? { clientName: s.clientName, startAt: s.startAt } : null; },
        // A replacement, callback or family leg has an opening; otherwise it is the scheduler's (computed once per leg).
        followupCall: (id) => fd.opening(id) ?? fd.schedulerCall(id),
        followupFarewell: (id) => fd.schedulerFarewell(id),
        judgeRunLive: wiring.judgeRunLive,
      },
      engine: {
        calloutDeps: callInAware(calloutDepsFor(c)), kits, llmFor, onUsage,
        onCalloutSession: ({ call, engine, control }) => (wiring.isCallIn(call.sandboxId) ? desk.attach(call.sandboxId, engine, control) : undefined),
      },
      notifying: (id) => fd.hasReplacement(id),
    };
  } else {
    // The free demo: nobody is really called. Every caregiver answers after 4 s and is played by a scripted persona that accepts.
    const fake = new FakeDialer({ clock, script: () => ({ kind: "answer", by: "human", ringMs: 4000 }) });
    dialer = fake;
    const router = routed(fake);
    const c = new CampaignCoordinator({
      db, events, dialer: router, clock, tz: config.AGENCY_TZ, sourceFor: () => "sim", turnText: wiring.turnText,
      playedByAi: (cg) => judgePlayedByAi(cg) ?? true, onError, startWaitMs: o.startWaitMs,
      onAnswered: (lane) => (isJudge(lane.sandboxId) ? judgeAnswered(lane) : playLane(lane, { kind: "accept" })),
      onLaneEnded: (attemptId) => tryitLaneEnded(router, attemptId),
    });
    coordinator = c;
    extra = { engine: { calloutDeps: calloutDepsFor(c), llmFor, onUsage } };
  }

  // ── The judge's session: the same candidate session a phone call gets, over a text socket (spec 2026-12-12 §3.2).
  const lanes = wiring.buildLanes({ llm, llmFor, onUsage });
  const runs = new RunService({
    db, repo, runs: runsRepo, coordinator, events, clock, spend, lanes, config, onError,
    onCallInEnd: (sandboxId, reason) => { if (reason === "time_limit" || reason === "spend_cap") desk.close(sandboxId, CALL_IN_LIMIT[reason]); },
  });
  runsRef.current = runs;

  const app = await buildServer({
    config, repo, llm, log, events, now: () => clock.now(), spend, relayTiming: o.relayTiming,
    approve: async (campaignId) => toApproveResult(await coordinator.approve({ campaignId })),
    tryit: { runs, lanes, runsRepo, callIn: { start: (i) => runs.callIn(i), ended: (sandboxId) => runs.callInEnded(sandboxId) } },
    ...extra, ...o.serverDeps,
  });
  await recoverCampaigns({ db, coordinator, onError });
  if (dispatcher) {
    dispatcher.start();
    await dispatcher.recover();
  }
  const staleTd = td;
  await dropRunsFromBeforeStart({
    runsRepo, runs, coordinator, judgeFake, onError, isPhoneLeg: wiring.isPhoneLeg, phoneLegSid: wiring.phoneLegSid,
    endStaleCall: staleTd ? (sid) => staleTd.endStaleCall(sid) : null,
  });
  runs.sweep();
  const sweep = setInterval(() => { try { runs.sweep(); } catch (err) { onError(err, "run sweep"); } }, HOUR);
  sweep.unref();
  return {
    app, coordinator, dispatcher, spend, db, dialer, runs, tryit: { lanes, runsRepo },
    async stop() {
      clearInterval(sweep);
      runs.stop();
      await runs.drain();
      dispatcher?.stop();
      coordinator.stop();
      await app.close();
      if (ownDb) db.close();
    },
  };
}

/**
 * A run still live at start lived in the process before: its judge's text session (and the judge's phone, the fake dialer)
 * went with it, and its message count was in memory. Each one ends "dropped" (its campaign is stopped by the system,
 * "Covered stopped the calls: the server restarted." (R23), and anything still up is hung up). The judge's phone knows none of the old legs, so no hang-up reaches them: each one still open is
 * reported ended here, as that phone's own hang-up would have (completed once answered, cancelled while ringing).
 * A phone run's Minh leg is the exception: it is a real call, so Twilio is asked to end it by its CallSid, and Twilio's own
 * callback (or the lane backstop) ends the lane, never a fake "ended" (plan ruling P7).
 */
export async function dropRunsFromBeforeStart(d: {
  runsRepo: RunsRepo; runs: RunService; coordinator: CampaignCoordinator; judgeFake: FakeDialer; onError: (err: unknown, where: string) => void;
  isPhoneLeg: (attemptId: string) => boolean; phoneLegSid: (attemptId: string) => string | null;
  endStaleCall: ((callSid: string) => Promise<void>) | null;
}): Promise<void> {
  for (const run of d.runsRepo.live()) {
    // Each step in its own try: a run whose end throws must still have its real call ended (final review I1).
    try { await d.runs.end(run.id, "dropped"); } catch (err) { d.onError(err, `drop of run ${run.id}`); }
    try {
      const known = new Set(d.judgeFake.live());
      for (const l of d.coordinator.board(run.campaignId).lanes) {
        if (l.endedAt || known.has(l.attemptId)) continue;
        if (d.isPhoneLeg(l.attemptId)) {
          const sid = d.phoneLegSid(l.attemptId);
          if (sid && d.endStaleCall) {
            try { await d.endStaleCall(sid); } catch (err) { d.onError(err, `stale call end of run ${run.id}`); }
          }
          continue;
        }
        await d.judgeFake.deliver(l.attemptId, { kind: "ended", result: l.answeredAt ? "completed" : "cancelled" });
      }
    } catch (err) { d.onError(err, `drop of run ${run.id} lanes`); }
  }
}
