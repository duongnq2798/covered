import type { CampaignCoordinator, LaneConversation } from "../coordination/campaign.js";
import { wrapUpLine, type WrapReason } from "../conversation/lane-lines.js";
import type { SessionControl } from "./session.js";

export type LaneSink = Pick<CampaignCoordinator, "laneTurn" | "hangUpLane">;

/**
 * The coordinator's view of one real candidate call (spec §2.5). Turns go to the Board as they happen. wrapUp
 * (filled, held, closed) speaks one closing line through the live session and ends it within 3 s, or just hangs up when
 * the session is already gone.
 */
export class RelayLane implements LaneConversation {
  private spoke = false;
  private done = false;
  private sessionGone = false;
  /** AMD runs beside the relay (AsyncAmd), so the lane is "pending" until the verdict says who is on the line. */
  private verdict: "pending" | "human" | "machine" = "pending";
  private held: string[] = [];
  private waiters: ((v: "human" | "machine") => void)[] = [];
  private humanHooks: (() => void)[] = [];
  private readonly timer: NodeJS.Timeout;

  /** verdictMs: no verdict by then counts as human (the 35 s AMD fallback). */
  constructor(private readonly d: { attemptId: string; firstName: string; agency: string; coordinator: LaneSink; control: SessionControl; verdictMs?: number }) {
    this.timer = setTimeout(() => this.settle("human"), d.verdictMs ?? 35_000);
    this.timer.unref();
  }

  /** The AMD verdict. Human: what was held is recorded, in order. Machine: it is discarded and never recorded. */
  answered(by: "human" | "machine"): void {
    this.settle(by);
  }

  get verdictKnown(): boolean { return this.verdict !== "pending"; }

  /**
   * Runs `fn` the moment a person is confirmed (human, unknown or the fallback), or at once if one already is; never on a
   * machine. It runs before the words held during the wait are released, so the Board shows what Covered said first.
   */
  onHuman(fn: () => void): void {
    if (this.verdict === "human") fn();
    else if (this.verdict === "pending") this.humanHooks.push(fn);
  }

  /** Resolves with the verdict once known (immediately if it already is). */
  whenVerdict(): Promise<"human" | "machine"> {
    if (this.verdict !== "pending") return Promise.resolve(this.verdict);
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private settle(v: "human" | "machine"): void {
    if (this.verdict !== "pending") return;
    this.verdict = v;
    clearTimeout(this.timer);
    const held = this.held;
    this.held = [];
    const hooks = this.humanHooks.splice(0);
    if (v === "human" && !this.done) {
      for (const fn of hooks) fn();
      for (const text of held) void this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "person", text });
    }
    for (const w of this.waiters.splice(0)) w(v);
  }

  async opened(greeting: string): Promise<void> {
    this.spoke = true;
    await this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "agent", text: greeting });
  }

  personSaid(text: string): void {
    if (this.done || this.verdict === "machine") return;
    if (this.verdict === "pending") {
      this.held.push(text);
      return;
    }
    void this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "person", text });
  }

  agentSaid(text: string, interrupted: boolean): void {
    if (this.done || this.verdict === "machine" || !text.trim()) return;
    this.spoke = true;
    void this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "agent", text: text.trim(), interrupted });
  }

  async wrapUp(reason: WrapReason): Promise<void> {
    if (this.done) return;
    this.done = true;
    if (this.sessionGone || this.verdict === "machine") {
      await this.d.coordinator.hangUpLane(this.d.attemptId);
      return;
    }
    const line = wrapUpLine({ firstName: this.d.firstName, agency: this.d.agency, spoke: this.spoke, reason });
    await this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "agent", text: line });
    this.d.control.closeWith(line, reason === "closed" || reason === "stopped" ? "campaign_closed" : "lost_race");
  }

  /** The relay session closed (hang-up, voicemail TwiML, end sent). */
  closed(): void {
    this.sessionGone = true;
    this.settle("machine"); // nobody is waiting for a verdict on a dead session; held words are dropped
  }
}
