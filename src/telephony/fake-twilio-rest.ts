import type { CallUpdate, CreateCallParams, TwilioRest } from "./twilio-dialer.js";

/** A real-looking Call SID ("CA" + 32 hex), so status-page and index code treat fake calls like real ones in tests. */
export const fakeSid = (n: number): string => `CA${n.toString(16).padStart(32, "0")}`;

/** Twilio's REST API, in memory: records every create and update; never touches the network. */
export class FakeTwilioRest implements TwilioRest {
  readonly created: (CreateCallParams & { sid: string })[] = [];
  readonly updates: { sid: string; update: CallUpdate }[] = [];
  /** The next createCall rejects with this error (Twilio's errors carry a numeric `code`). */
  failNext: (Error & { code?: number }) | null = null;
  /** While set, createCall waits for it: lets a test hang up while the create request is still in flight. */
  gate: Promise<void> | null = null;
  updateFails = false;
  private n = 0;

  async createCall(p: CreateCallParams): Promise<{ sid: string }> {
    if (this.gate) await this.gate;
    if (this.failNext) { const e = this.failNext; this.failNext = null; throw e; }
    const sid = fakeSid(++this.n);
    this.created.push({ ...p, sid });
    return { sid };
  }

  async updateCall(sid: string, update: CallUpdate): Promise<void> {
    this.updates.push({ sid, update });
    if (this.updateFails) throw Object.assign(new Error("Call is not in-progress. Cannot redirect."), { code: 21220 });
  }

  /** The SID of the call created for an attempt (or "fu:<id>" follow-up), from its TwiML URL. */
  sidFor(key: string): string {
    const q = key.startsWith("fu:") ? `followup=${key.slice(3)}` : `attempt=${encodeURIComponent(key)}`;
    const c = this.created.find((x) => x.url.endsWith(q));
    if (!c) throw new Error(`no call created for ${key}`);
    return c.sid;
  }
}
