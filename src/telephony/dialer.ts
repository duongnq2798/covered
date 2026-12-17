/** One outbound candidate call (spec §6.3). The Twilio adapter (Plan 2b) and FakeDialer both implement Dialer. */
export interface DialRequest {
  attemptId: string;
  campaignId: string;
  sandboxId: string;
  caregiverId: string;
  to: string;
  ringTimeoutSeconds: number;
  playedByAi: boolean;
  /** Most concurrent legs this campaign may hold (twice its wave size: a full wave plus the previous one still wrapping up); the dialer refuses more with error "cap" (spec §2.2). */
  legCap?: number;
}

/** How a leg ended, already mapped from the carrier's words (Twilio "canceled" → "cancelled", "no-answer" → "no_answer"). */
export type DialEndResult = "completed" | "no_answer" | "busy" | "failed" | "cancelled";

/** Callbacks may arrive late, twice, or not at all; the coordinator must tolerate all three. */
export interface DialerHandlers {
  ringing(attemptId: string): void | Promise<void>;
  answered(attemptId: string, by: "human" | "machine"): void | Promise<void>;
  ended(attemptId: string, result: DialEndResult): void | Promise<void>;
}

export type DialResult = { ok: true; callSid: string } | { ok: false; error: string };

export interface Dialer {
  setHandlers(h: DialerHandlers): void;
  dial(r: DialRequest): Promise<DialResult>;
  /** Ends the leg if it is still up; a no-op otherwise. The `ended` callback still follows. */
  hangup(attemptId: string): Promise<void>;
}
