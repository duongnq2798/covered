import type { Clock, Timer } from "../shared/clock.js";
import type { Dialer, DialerHandlers, DialRequest, DialResult } from "./dialer.js";

/** What a fake phone does when called. Times are milliseconds after dialing. */
export type FakeScript =
  | { kind: "answer"; by: "human" | "machine"; ringMs?: number; hangupAfterMs?: number }
  | { kind: "no_answer"; ringMs?: number }
  | { kind: "busy" }
  | { kind: "failed" }
  | { kind: "dial_error"; error: string }
  /** Rings, then never sends another callback (backstop timers must catch it). */
  | { kind: "silent" };

interface Leg { req: DialRequest; state: "ringing" | "answered" | "ended"; timers: Timer[] }

/**
 * A Dialer driven by the injected clock: no network, deterministic. `echo` delivers every callback twice
 * (duplicate webhooks); `deliver` injects a callback by hand (late webhooks).
 */
export class FakeDialer implements Dialer {
  readonly dialed: DialRequest[] = [];
  readonly hungUp: string[] = [];
  private handlers: DialerHandlers | null = null;
  private readonly legs = new Map<string, Leg>();
  private n = 0;

  constructor(private readonly o: {
    clock: Clock;
    script?: (r: DialRequest) => FakeScript;
    echo?: boolean;
  }) {}

  setHandlers(h: DialerHandlers): void {
    this.handlers = h;
  }

  async dial(req: DialRequest): Promise<DialResult> {
    if (!this.handlers) throw new Error("FakeDialer: setHandlers before dial");
    this.dialed.push(req);
    const script = this.o.script?.(req) ?? { kind: "no_answer" };
    if (script.kind === "dial_error") return { ok: false, error: script.error };
    const leg: Leg = { req, state: "ringing", timers: [] };
    this.legs.set(req.attemptId, leg);
    const id = req.attemptId;
    const ring = "ringMs" in script && script.ringMs !== undefined ? script.ringMs : 2_000;
    this.at(leg, 0, () => this.fire("ringing", id));
    switch (script.kind) {
      case "answer":
        this.at(leg, ring, () => { leg.state = "answered"; return this.fire("answered", id, script.by); });
        if (script.hangupAfterMs !== undefined) this.at(leg, ring + script.hangupAfterMs, () => this.end(leg, "completed"));
        break;
      case "no_answer":
        this.at(leg, "ringMs" in script && script.ringMs !== undefined ? script.ringMs : req.ringTimeoutSeconds * 1000, () => this.end(leg, "no_answer"));
        break;
      case "busy":
        this.at(leg, 500, () => this.end(leg, "busy"));
        break;
      case "failed":
        this.at(leg, 500, () => this.end(leg, "failed"));
        break;
      case "silent":
        break;
    }
    return { ok: true, callSid: `FAKE${String(++this.n).padStart(6, "0")}` };
  }

  async hangup(attemptId: string): Promise<void> {
    this.hungUp.push(attemptId);
    const leg = this.legs.get(attemptId);
    if (!leg || leg.state === "ended") return;
    for (const t of leg.timers) t.cancel();
    leg.timers = [];
    const result = leg.state === "answered" ? "completed" : "cancelled";
    this.at(leg, 0, () => this.end(leg, result));
  }

  /** A person picks up by hand (Try it's Answer button): only while the leg still rings; its scripted timers are cancelled. */
  async pickUp(attemptId: string, by: "human" | "machine"): Promise<boolean> {
    const leg = this.legs.get(attemptId);
    if (!leg || leg.state !== "ringing") return false;
    for (const t of leg.timers) t.cancel();
    leg.timers = [];
    leg.state = "answered";
    await this.fire("answered", attemptId, by);
    return true;
  }

  /** Injects a callback as if the carrier had sent it now (late or duplicate webhooks). */
  async deliver(attemptId: string, cb: { kind: "ringing" } | { kind: "answered"; by: "human" | "machine" } | { kind: "ended"; result: "completed" | "no_answer" | "busy" | "failed" | "cancelled" }): Promise<void> {
    const h = this.handlers!;
    if (cb.kind === "ringing") await h.ringing(attemptId);
    else if (cb.kind === "answered") await h.answered(attemptId, cb.by);
    else await h.ended(attemptId, cb.result);
  }

  /** Legs dialed but not yet ended. */
  live(): string[] {
    return [...this.legs.values()].filter((l) => l.state !== "ended").map((l) => l.req.attemptId);
  }

  private at(leg: Leg, ms: number, fn: () => void | Promise<void>): void {
    leg.timers.push(this.o.clock.setTimer(new Date(this.o.clock.now().getTime() + ms), fn));
  }

  private async end(leg: Leg, result: "completed" | "no_answer" | "busy" | "failed" | "cancelled"): Promise<void> {
    if (leg.state === "ended") return;
    leg.state = "ended";
    for (const t of leg.timers) t.cancel();
    await this.fire("ended", leg.req.attemptId, result);
  }

  private async fire(kind: "ringing" | "answered" | "ended", id: string, arg?: string): Promise<void> {
    const times = this.o.echo ? 2 : 1;
    for (let i = 0; i < times; i++) {
      if (kind === "ringing") await this.handlers!.ringing(id);
      else if (kind === "answered") await this.handlers!.answered(id, arg as "human" | "machine");
      else await this.handlers!.ended(id, arg as "completed");
    }
  }
}
