import { callLang, waitLine } from "../relay/voices.js";
import type { Config } from "../config.js";
import { buildCalloutContext, calloutGreeting } from "../conversation/context.js";
import { ConversationEngine } from "../conversation/engine.js";
import type { Repo } from "../domain/repo.js";
import { calloutSystemPrompt } from "../llm/prompts/callout.js";
import type { Role } from "../domain/types.js";
import type { LlmAdapter } from "../llm/types.js";
import type { EngineFactory, MiniLog, SessionControl } from "../relay/session.js";
import type { CallRecord } from "../domain/types.js";
import { calloutTools, type CalloutToolDeps } from "../tools/callout.js";
import { ToolRegistry } from "../tools/registry.js";
import type { RoleKits, UsageSink } from "./role-kits.js";

export function makeEngineFactory(deps: {
  repo: Repo; config: Config; llm: LlmAdapter; log: MiniLog; calloutDeps?: CalloutToolDeps;
  kits?: RoleKits; llmFor?: (role: Role) => LlmAdapter; onUsage?: UsageSink;
  /** Opt-in (Try it): a turn failed and its fallback line was said. Unset, a call goes on exactly as before. */
  onTurnError?: (i: { callId: string; attemptId: string | null }) => void;
  /**
   * Opt-in (Try it, call-in): a caller's call-out session has its engine. What it returns runs when the engine is disposed.
   * Unset, a call-out goes on exactly as before.
   */
  onCalloutSession?: (i: { call: CallRecord; engine: ConversationEngine; control: SessionControl }) => (() => void) | void;
}): EngineFactory {
  const registry = new ToolRegistry(calloutTools(deps.calloutDeps));
  const systems = { en: calloutSystemPrompt(deps.config.AGENCY_NAME, "en"), vi: calloutSystemPrompt(deps.config.AGENCY_NAME, "vi") };
  const live = new Set<string>();

  return async (setup, speaker, requestEnd, control) => {
    const callId = setup.customParameters?.callId;
    const call = callId ? deps.repo.getCall(callId) : null;
    if (!call) return null;
    const refuse = (reason: string): null => {
      deps.log.warn({ callId: call.id, reason }, "refused relay session");
      return null;
    };
    if (!setup.callSid || setup.callSid !== call.callSid) return refuse("callsid_mismatch");
    if (deps.repo.isCallEnded(call.id)) return refuse("call_ended");
    if (live.has(call.id)) return refuse("already_bound");

    if (call.role !== "callout") {
      const kit = deps.kits?.[call.role];
      const s = kit?.open(call, control) ?? null;
      if (!kit || !s) return refuse("no_session_for_role");
      const engine = new ConversationEngine({
        llm: deps.llmFor?.(call.role) ?? deps.llm, system: s.system, greeting: s.greeting, tools: kit.tools, speaker,
        terminalTools: s.terminalTools,
        fillerLine: s.fillerLine,
        toolContext: {
          sandboxId: call.sandboxId, callId: call.id, role: call.role, personId: s.personId, attemptId: s.attemptId, campaignId: s.campaignId,
          now: () => new Date(), repo: deps.repo, requestEnd,
        },
        ...s.hooks,
        onTurn: (t) => { deps.repo.recordTurn(call.id, t); s.onAgentTurn?.(t); },
        onUsage: (u) => deps.onUsage?.({ sandboxId: call.sandboxId, campaignId: s.campaignId ?? null }, u),
        onError: (err) => deps.log.error({ err, callId: call.id, role: call.role }, "conversation turn failed"),
        onTurnFailed: deps.onTurnError ? () => deps.onTurnError?.({ callId: call.id, attemptId: s.attemptId ?? null }) : undefined,
      });
      const dispose = engine.dispose.bind(engine);
      engine.dispose = () => { live.delete(call.id); s.closed?.(); dispose(); };
      engine.seed([{ kind: "user", text: s.context }, { kind: "assistant", spoken: s.greeting, toolCalls: [] }]);
      live.add(call.id);
      try {
        await s.bound?.(engine, speaker);
      } catch (err) {
        deps.log.error({ err, callId: call.id, role: call.role }, "role session setup failed");
        engine.dispose(); // frees live and the kit's own state
        return null;
      }
      return engine;
    }

    const now = new Date();
    const caller = call.personId ? deps.repo.getPerson(call.personId) : null;
    const shifts = caller ? deps.repo.upcomingShifts(caller.id, now, 36) : [];

    const lang = callLang(caller?.preferredLanguage);
    const greeting = calloutGreeting(deps.config.AGENCY_NAME, caller, lang);
    const engine = new ConversationEngine({
      llm: deps.llmFor?.("callout") ?? deps.llm,
      system: systems[lang],
      greeting,
      fillerLine: waitLine(lang),
      tools: registry,
      speaker,
      toolContext: {
        sandboxId: call.sandboxId, callId: call.id, role: "callout", personId: caller?.id ?? null,
        now: () => new Date(), repo: deps.repo, requestEnd,
      },
      onTurn: (t) => deps.repo.recordTurn(call.id, t),
      onUsage: (u) => deps.onUsage?.({ sandboxId: call.sandboxId, campaignId: null }, u),
      onError: (err) => deps.log.error({ err, callId: call.id }, "conversation turn failed"),
      onTurnFailed: deps.onTurnError ? () => deps.onTurnError?.({ callId: call.id, attemptId: null }) : undefined,
    });
    const dispose = engine.dispose.bind(engine);
    let detach: (() => void) | void = undefined;
    engine.dispose = () => {
      live.delete(call.id);
      try { detach?.(); } catch (err) { deps.log.error({ err, callId: call.id }, "call-out session detach failed"); }
      dispose();
    };
    engine.seed([
      { kind: "user", text: buildCalloutContext({ agencyName: deps.config.AGENCY_NAME, now, tz: deps.config.AGENCY_TZ, caller, shifts }) },
      { kind: "assistant", spoken: greeting, toolCalls: [] },
    ]);
    live.add(call.id); // after everything that can throw; no await since the check above
    try {
      detach = deps.onCalloutSession?.({ call, engine, control });
    } catch (err) { deps.log.error({ err, callId: call.id }, "call-out session hook failed"); }
    return engine;
  };
}
