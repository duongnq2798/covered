import type { AnsweredLane, CampaignCoordinator } from "../coordination/campaign.js";
import { voicemailLine } from "../conversation/lane-lines.js";
import type { RelayLane } from "../relay/relay-lane.js";
import type { MiniLog } from "../relay/session.js";
import type { RelayVoice } from "../relay/voices.js";
import { sayTwiml } from "../telephony/twiml.js";
import type { TwilioDialer } from "../telephony/twilio-dialer.js";

export type HubCoordinator = Pick<CampaignCoordinator, "attachLane" | "laneTurn" | "hangUpLane">;

/**
 * Joins the two halves of a candidate leg that arrive in either order (Review Focus 1): the relay session (setup) and
 * the AMD answer. Attaches each lane to the coordinator exactly once and records the opening once; a machine gets the
 * voicemail once and any later relay is refused.
 */
export class LaneHub {
  private coordinator: HubCoordinator | null = null;
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly d: { dialer: Pick<TwilioDialer, "leaveMessage" | "hangup"> & Partial<Pick<TwilioDialer, "assumeHuman">>; agency: string; voice: RelayVoice; log: MiniLog; graceMs?: number;
    /** A judge's own phone: a machine there gets no message, only a hang-up. */
    silentOnMachine?: (attemptId: string) => boolean;
  }) {}

  bindCoordinator(c: HubCoordinator): void { this.coordinator = c; }

  /** Attempts the hub is still tracking (a test hook: every path must bring this back to 0). */
  get size(): number { return this.entries.size; }

  async register(attemptId: string, lane: RelayLane, greeting: string): Promise<boolean> {
    const c = this.coordinator;
    const e = this.entries.get(attemptId);
    if (!c || e?.by === "machine" || e?.lane) return false;
    const entry = e ?? { lane: null, by: null };
    if (!e) this.entries.set(attemptId, entry);
    clearTimeout(entry.timer);
    entry.timer = undefined;
    entry.lane = lane;
    c.attachLane(attemptId, lane);
    const opened = lane.opened(greeting); // the greeting is on the Board first, before anything said after the verdict
    if (entry.by === "human") lane.answered("human"); // the verdict beat the relay
    await opened;
    return true;
  }

  async onAnswered(lane: AnsweredLane): Promise<void> {
    const c = this.coordinator;
    if (!c) return;
    let e = this.entries.get(lane.attemptId);
    if (e?.by) return; // a duplicate verdict
    if (!e) { e = { lane: null, by: null }; this.entries.set(lane.attemptId, e); }
    e.by = lane.by;
    e.lane?.answered(lane.by); // a human releases what the lane held; a machine discards it
    if (lane.by === "human") {
      if (!e.lane) this.expireSoon(lane.attemptId, e); // no relay yet; do not wait for one forever
      return;
    }
    if (this.d.silentOnMachine?.(lane.attemptId)) {
      // A judge's voicemail gets no message: it would ask them to call back a line that does not know them (spec §3.3).
      try { await this.d.dialer.hangup(lane.attemptId); } finally { this.expireSoon(lane.attemptId, e); }
      return;
    }
    try {
      const line = voicemailLine(this.d.agency);
      await c.laneTurn(lane.attemptId, { speaker: "agent", text: line });
      // Replaces the ConversationRelay session with <Say>...<Hangup/>; the status callback then ends the leg.
      await this.d.dialer.leaveMessage(lane.attemptId, sayTwiml(line, this.d.voice));
    } finally {
      // Kept a while so a relay that connects late is still refused; the dialer's end (forget) normally removes it first.
      this.expireSoon(lane.attemptId, e);
    }
  }

  /** The person answered with a short greeting before AMD decided: the dialer takes the leg as a person's. */
  greeted(attemptId: string): void {
    void this.d.dialer.assumeHuman?.(attemptId);
  }

  forget(attemptId: string): void {
    const e = this.entries.get(attemptId);
    clearTimeout(e?.timer);
    this.entries.delete(attemptId);
  }

  private expireSoon(attemptId: string, e: Entry): void {
    clearTimeout(e.timer);
    e.timer = setTimeout(() => { if (this.entries.get(attemptId) === e) this.entries.delete(attemptId); }, this.d.graceMs ?? 120_000);
    e.timer.unref();
  }
}

interface Entry { lane: RelayLane | null; by: "human" | "machine" | null; timer?: NodeJS.Timeout }
