import twilio from "twilio";
import type { MiniLog } from "../relay/session.js";
import type { Dialer, DialEndResult, DialerHandlers, DialRequest, DialResult } from "./dialer.js";

export interface CreateCallParams {
  to: string; from: string; url: string; method: "POST"; timeout: number; timeLimit: number;
  statusCallback: string; statusCallbackMethod: "POST"; statusCallbackEvent: string[];
  machineDetection: "DetectMessageEnd"; machineDetectionTimeout: number; asyncAmd: "true";
  asyncAmdStatusCallback: string; asyncAmdStatusCallbackMethod: "POST";
}
export type CallUpdate = { status: "canceled" | "completed" } | { twiml: string };

/** The two Twilio REST calls Covered makes (https://www.twilio.com/docs/voice/api/call-resource). Tests use FakeTwilioRest. */
export interface TwilioRest {
  createCall(p: CreateCallParams): Promise<{ sid: string }>;
  updateCall(sid: string, u: CallUpdate): Promise<void>;
}

export function twilioRest(accountSid: string, authToken: string): TwilioRest {
  const client = twilio(accountSid, authToken);
  return {
    async createCall(p) { const c = await client.calls.create(p); return { sid: c.sid }; },
    async updateCall(sid, u) { await client.calls(sid).update(u); },
  };
}

export const followupKey = (followupId: number): string => `fu:${followupId}`;

export interface FollowupLegHandlers {
  answered(followupId: number, by: "human" | "machine"): void | Promise<void>;
  ended(followupId: number, result: DialEndResult, durationSec: number): void | Promise<void>;
}

export type StatusOutcome =
  | { known: false }
  | { known: true; ended: null | { answered: boolean; durationSec: number; sandboxId: string; campaignId: string | null } };

interface Leg {
  key: string;
  sandboxId: string;
  campaignId: string | null;
  callSid: string | null;
  state: "creating" | "queued" | "ringing" | "in-progress";
  /** The coordinator asked to end this leg; if the call turns out to be answered, it is completed at once. */
  hangupRequested: boolean;
  /** Backstop for a lost final callback. */
  watchdog: NodeJS.Timeout | null;
  answered: boolean;
  amdSeen: boolean;
  amdTimer: NodeJS.Timeout | null;
}

const END: Record<string, DialEndResult> = { completed: "completed", busy: "busy", "no-answer": "no_answer", failed: "failed", canceled: "cancelled" };

/**
 * Real phone legs through Twilio (spec §2.2). Each leg is keyed by its attempt id, or "fu:<id>" for a follow-up call.
 * A slot is reserved before the create request is awaited, so two waves can never exceed the caps together.
 * Callbacks may be late, duplicated, out of order or missing: a leg ends once, answers once, and is forgotten when it ends.
 */
export class TwilioDialer implements Dialer {
  private handlers: DialerHandlers | null = null;
  private followupHandlers: FollowupLegHandlers | null = null;
  private readonly legs = new Map<string, Leg>();

  constructor(private readonly o: {
    rest: TwilioRest; from: string; baseUrl: string; maxLegs: number;
    /** Twilio TimeLimit, seconds. Default 300, the coordinator's maxTalk. */
    timeLimitSec?: number;
    /** MachineDetectionTimeout, seconds. Default 30. */
    amdTimeoutSec?: number;
    /** No AnsweredBy this long after in-progress: the leg counts as human (ruling: AMD fallback). Default 35 s, longer than the 30 s AMD timeout, because a machine verdict under DetectMessageEnd arrives only after the beep. */
    amdFallbackMs?: number;
    log: MiniLog;
  }) {}

  setHandlers(h: DialerHandlers): void { this.handlers = h; }
  setFollowupHandlers(h: FollowupLegHandlers): void { this.followupHandlers = h; }
  liveLegs(): number { return this.legs.size; }

  dial(r: DialRequest): Promise<DialResult> {
    if (this.legs.has(r.attemptId)) return Promise.resolve({ ok: false, error: "duplicate" });
    const ofCampaign = [...this.legs.values()].filter((l) => l.campaignId === r.campaignId).length;
    if (r.legCap !== undefined && ofCampaign >= r.legCap) return Promise.resolve({ ok: false, error: "cap" });
    return this.place(r.attemptId, { sandboxId: r.sandboxId, campaignId: r.campaignId, to: r.to, ringSec: r.ringTimeoutSeconds, query: `attempt=${encodeURIComponent(r.attemptId)}` });
  }

  placeFollowup(i: { followupId: number; sandboxId: string; campaignId: string; to: string }): Promise<DialResult> {
    return this.place(followupKey(i.followupId), { sandboxId: i.sandboxId, campaignId: i.campaignId, to: i.to, ringSec: 25, query: `followup=${i.followupId}` });
  }

  private async place(key: string, i: { sandboxId: string; campaignId: string | null; to: string; ringSec: number; query: string }): Promise<DialResult> {
    if (this.legs.has(key)) return { ok: false, error: "duplicate" };
    if (this.legs.size >= this.o.maxLegs) return { ok: false, error: "cap" };
    const leg: Leg = { key, sandboxId: i.sandboxId, campaignId: i.campaignId, callSid: null, state: "creating", hangupRequested: false, watchdog: null, answered: false, amdSeen: false, amdTimer: null };
    this.legs.set(key, leg);
    const base = this.o.baseUrl;
    try {
      const { sid } = await this.o.rest.createCall({
        to: i.to, from: this.o.from, url: `${base}/twiml/outbound?${i.query}`, method: "POST",
        timeout: i.ringSec, timeLimit: this.o.timeLimitSec ?? 300,
        statusCallback: `${base}/twilio/status?${i.query}`, statusCallbackMethod: "POST",
        statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
        machineDetection: "DetectMessageEnd", machineDetectionTimeout: this.o.amdTimeoutSec ?? 30, asyncAmd: "true",
        asyncAmdStatusCallback: `${base}/twilio/amd?${i.query}`, asyncAmdStatusCallbackMethod: "POST",
      });
      if (this.legs.get(key) !== leg) return { ok: true, callSid: sid }; // a final callback beat the create response
      leg.callSid = sid;
      if (leg.state === "creating") leg.state = "queued";
      // If no final callback ever arrives, give the slot back: ring time + time limit + a minute.
      leg.watchdog = setTimeout(() => { void this.expire(leg); }, (i.ringSec + (this.o.timeLimitSec ?? 300) + 60) * 1000);
      leg.watchdog.unref?.();
      if (leg.hangupRequested) await this.cancelUnrung(leg);
      return { ok: true, callSid: sid };
    } catch (err) {
      this.legs.delete(key);
      // Twilio's message can quote the phone number: only the numeric code leaves this function.
      const code = (err as { code?: unknown }).code;
      this.o.log.warn({ key, code: typeof code === "number" ? code : null }, "twilio call create failed");
      return { ok: false, error: typeof code === "number" ? `twilio_${code}` : "twilio_error" };
    }
  }

  hangup(attemptId: string): Promise<void> { return this.hangupKey(attemptId); }

  async hangupKey(key: string): Promise<void> {
    const leg = this.legs.get(key);
    if (!leg) return;
    leg.hangupRequested = true;
    if (!leg.callSid) return; // create still in flight: place() cancels it when the SID arrives
    if (leg.state === "creating" || leg.state === "queued") { await this.cancelUnrung(leg); return; }
    await this.update(leg, leg.state === "in-progress" ? { status: "completed" } : { status: "canceled" });
  }

  /** Twilio sends no status callback for a call cancelled while still queued, so the leg ends here, once. */
  private async cancelUnrung(leg: Leg): Promise<void> {
    if (!(await this.update(leg, { status: "canceled" }))) await this.update(leg, { status: "completed" });
    await this.finish(leg, "cancelled", 0);
  }

  /** The watchdog fired: no final callback came. Stop the call at Twilio if it still runs, then end the leg as failed. */
  private async expire(leg: Leg): Promise<void> {
    if (this.legs.get(leg.key) !== leg) return;
    this.o.log.warn({ key: leg.key }, "twilio call never reported its end; reclaiming the leg");
    await this.update(leg, { status: "completed" });
    await this.finish(leg, "failed", 0);
  }

  /** The one place a leg ends: forgets it, stops its timers, tells the coordinator once. A throwing handler is logged, never rethrown. */
  private async finish(leg: Leg, result: DialEndResult, durationSec: number): Promise<boolean> {
    if (this.legs.get(leg.key) !== leg) return false;
    this.legs.delete(leg.key);
    if (leg.amdTimer) clearTimeout(leg.amdTimer);
    if (leg.watchdog) clearTimeout(leg.watchdog);
    try {
      if (leg.key.startsWith("fu:")) await this.followupHandlers?.ended(Number(leg.key.slice(3)), result, durationSec);
      else await this.handlers?.ended(leg.key, result);
    } catch (err) {
      this.o.log.error({ key: leg.key, err: err instanceof Error ? err.message : "error" }, "ended handler failed");
    }
    return true;
  }

  async leaveMessage(key: string, twiml: string): Promise<void> {
    const leg = this.legs.get(key);
    if (leg?.callSid) await this.update(leg, { twiml });
  }

  /**
   * Ends a call this process never placed (a phone leg from before a restart, plan ruling P7). An error usually means the
   * call already ended; only its numeric code is logged.
   */
  async endStaleCall(callSid: string): Promise<void> {
    try { await this.o.rest.updateCall(callSid, { status: "completed" }); }
    catch (err) {
      const code = (err as { code?: unknown }).code;
      this.o.log.warn({ code: typeof code === "number" ? code : null }, "twilio stale call end failed");
    }
  }

  private async update(leg: Leg, u: CallUpdate): Promise<boolean> {
    try {
      await this.o.rest.updateCall(leg.callSid!, u);
      return true;
    } catch (err) {
      // Usually the call already ended or changed state; its status callback still arrives and ends the leg.
      const code = (err as { code?: unknown }).code;
      this.o.log.warn({ key: leg.key, code: typeof code === "number" ? code : null, update: "twiml" in u ? "twiml" : u.status }, "twilio call update failed");
      return false;
    }
  }

  async onStatus(key: string, p: { callSid: string; status: string; durationSec: number }): Promise<StatusOutcome> {
    const leg = this.legs.get(key);
    if (!leg || (leg.callSid !== null && leg.callSid !== p.callSid)) return { known: false };
    if (p.status === "ringing") {
      if (leg.state === "creating" || leg.state === "queued") {
        leg.state = "ringing";
        if (!key.startsWith("fu:")) await this.handlers?.ringing(key);
      }
      return { known: true, ended: null };
    }
    if (p.status === "in-progress") {
      if (leg.state !== "in-progress") {
        leg.state = "in-progress";
        leg.answered = true;
        if (leg.hangupRequested) { await this.update(leg, { status: "completed" }); return { known: true, ended: null }; }
        leg.amdTimer = setTimeout(() => { void this.answerSafely(leg, "human"); }, this.o.amdFallbackMs ?? 35_000);
        leg.amdTimer.unref?.();
      }
      return { known: true, ended: null };
    }
    const result = END[p.status];
    if (!result) return { known: true, ended: null }; // queued, initiated
    const answered = leg.answered || p.status === "completed";
    await this.finish(leg, result, p.durationSec);
    return { known: true, ended: { answered, durationSec: p.durationSec, sandboxId: leg.sandboxId, campaignId: leg.campaignId } };
  }

  async onAmd(key: string, p: { callSid: string; answeredBy: string }): Promise<boolean> {
    const leg = this.legs.get(key);
    if (!leg || leg.callSid !== p.callSid || leg.amdSeen) return false;
    if (leg.hangupRequested) return false; // the hangup (or the in-progress callback after it) already completes the call
    // AnsweredBy: human | unknown | machine_start | machine_end_beep | machine_end_silence | machine_end_other | fax.
    return this.answer(leg, /^(machine|fax)/.test(p.answeredBy) ? "machine" : "human");
  }

  /**
   * A person answered with a short greeting while AMD still listened (a noisy line keeps DetectMessageEnd from ever hearing
   * the silence after "Hello?", so it waited 30 s and said machine: live runs 2026-12-15 to 2026-12-17). The leg counts as
   * a person's now, and the late AMD verdict is ignored. False when a verdict already came.
   */
  async assumeHuman(key: string): Promise<boolean> {
    const leg = this.legs.get(key);
    if (!leg || leg.amdSeen || leg.hangupRequested || !leg.callSid) return false;
    this.o.log.info({ key }, "short greeting before the AMD verdict: the leg counts as a person");
    await this.answerSafely(leg, "human");
    return true;
  }

  private async answerSafely(leg: Leg, by: "human" | "machine"): Promise<void> {
    try {
      await this.answer(leg, by);
    } catch (err) {
      this.o.log.error({ key: leg.key, err: err instanceof Error ? err.message : "error" }, "answered handler failed; ending the leg");
      await this.update(leg, { status: "completed" });
      await this.finish(leg, "failed", 0);
    }
  }

  private async answer(leg: Leg, by: "human" | "machine"): Promise<boolean> {
    if (leg.amdSeen || leg.hangupRequested || this.legs.get(leg.key) !== leg) return false;
    leg.amdSeen = true;
    leg.answered = true;
    if (leg.amdTimer) clearTimeout(leg.amdTimer);
    if (leg.key.startsWith("fu:")) await this.followupHandlers?.answered(Number(leg.key.slice(3)), by);
    else await this.handlers?.answered(leg.key, by);
    return true;
  }
}
