import type { Dialer, DialerHandlers, DialRequest, DialResult } from "./dialer.js";

/**
 * One engine, two kinds of sandbox (spec 2026-12-12 §3.4): a judge run's calls never reach the carrier, except the one phone
 * leg of a phone run (Minh's, try-it phone spec 3.2). The dialer that placed a leg also ends it.
 */
export class RoutingDialer implements Dialer {
  private readonly owner = new Map<string, Dialer>();
  constructor(private readonly o: {
    judge: Dialer; other: Dialer; isJudge: (sandboxId: string) => boolean;
    /** The sandbox of an attempt this process did not dial (one dialed before a restart); null when unknown. */
    sandboxOf?: (attemptId: string) => string | null;
    /** Try it phone mode (spec 2026-12-13 §3.2): the one leg of a judge sandbox that goes to the carrier. */
    isPhoneLeg?: (attemptId: string) => boolean;
    /** A phone leg the carrier refused to place (its error, e.g. twilio_21216), so the run can say why. */
    onPhoneLegRefused?: (attemptId: string, error: string) => void;
  }) {}

  setHandlers(h: DialerHandlers): void {
    this.o.judge.setHandlers(h);
    this.o.other.setHandlers(h);
  }

  async dial(r: DialRequest): Promise<DialResult> {
    const d = this.toJudge(r.sandboxId, r.attemptId) ? this.o.judge : this.o.other;
    this.owner.set(r.attemptId, d);
    try {
      const res = await d.dial(r);
      if (!res.ok) {
        this.owner.delete(r.attemptId); // never rang: no ended callback will come to forget it
        if (d === this.o.other && this.o.isJudge(r.sandboxId)) this.o.onPhoneLegRefused?.(r.attemptId, res.error);
      }
      return res;
    } catch (err) {
      this.owner.delete(r.attemptId);
      throw err;
    }
  }

  async hangup(attemptId: string): Promise<void> {
    await (this.owner.get(attemptId) ?? this.byAttempt(attemptId)).hangup(attemptId);
  }

  private toJudge(sandboxId: string, attemptId: string): boolean {
    return this.o.isJudge(sandboxId) && !(this.o.isPhoneLeg?.(attemptId) ?? false);
  }

  /** Drops what it remembers of a leg once it has ended (the coordinator's onLaneEnded). */
  forget(attemptId: string): void { this.owner.delete(attemptId); }

  /** A leg this process never dialed goes by its sandbox, so a judge leg from before a restart still never reaches the carrier. */
  private byAttempt(attemptId: string): Dialer {
    const sandboxId = this.o.sandboxOf?.(attemptId) ?? null;
    return sandboxId !== null && this.toJudge(sandboxId, attemptId) ? this.o.judge : this.o.other;
  }
}
