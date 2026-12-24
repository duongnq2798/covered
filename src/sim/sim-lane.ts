import { candidateOffer, openingGreeting, voicemailLine, wrapUpLine, type WrapReason } from "../conversation/lane-lines.js";
import type { AnsweredLane, CampaignCoordinator, LaneConversation } from "../coordination/campaign.js";
import type { Clock } from "../coordination/clock.js";
import { dayWord, spokenTime } from "../coordination/lines.js";
import type { Repo } from "../domain/repo.js";
import type { ToolRegistry, ToolResult } from "../tools/registry.js";
import type { Persona } from "./persona.js";

export interface SimLaneDeps {
  lane: AnsweredLane;
  persona: Persona;
  coordinator: CampaignCoordinator;
  registry: ToolRegistry;
  repo: Repo;
  clock: Clock;
  agencyName: string;
  tz: string;
  /** Simulated time between turns. Default 2 s. */
  turnMs?: number;
  /** Registers real-time work (a model call) so the simulated clock waits for it. Default: untracked. */
  track?: <T>(work: Promise<T>) => Promise<T>;
}

/**
 * Covered's side of a candidate call in SIM (ruling R10): a deterministic stand-in for the candidate prompt of
 * Plan 2b. It speaks fixed lines, acts on the persona's scripted goal through the real candidate tools, and
 * reports turns and tool chips to the Board. It never says "booked" unless accept_shift returned won.
 */
export class SimLane implements LaneConversation {
  private done = false;
  private spoke = false;

  constructor(private readonly d: SimLaneDeps) {}

  async run(): Promise<void> {
    const { lane, persona, coordinator } = this.d;
    const board = coordinator.board(lane.campaignId);
    const shift = board.shift!;
    const reasons = board.candidates.find((c) => c.caregiverId === lane.caregiverId)?.reasons ?? [];
    const when = `${dayWord(shift.startAt, this.d.clock.now(), this.d.tz)} at ${spokenTime(shift.startAt, this.d.tz)}`;
    // The words a real call says (ruling I2): the greeting that plays on connect names nobody, then, with a person on the
    // line (a SIM lane is always one), the offer. One turn here: the SIM's timing is per turn.
    const reoffer = board.lanes.find((l) => l.attemptId === lane.attemptId)?.reoffer ?? false;
    const opening = `${openingGreeting(this.d.agencyName)} ${candidateOffer({ firstName: lane.firstName, client: shift.clientName, when, reasons, reoffer })}`;
    if (!(await this.agent(opening))) return;
    const reply = persona.reply(opening);
    const answer = await (this.d.track ? this.d.track(reply) : reply);
    if (!(await this.person(answer))) return;

    const g = persona.goal;
    let result: ToolResult | null = null;
    if (g.kind === "accept") {
      result = await this.tool("accept_shift", {});
      if (this.done) return;
      const data = result.ok ? (result.data as { result: string; booking?: { address: string } | null }) : null;
      if (!(await this.agent(result.say ?? "Thanks for picking up."))) return;
      // The address only after a confirmed booking (commitment 5), in its own turn (commitment 3: two sentences at most).
      if (data?.result === "won" && data.booking && !(await this.agent(`It's at ${data.booking.address}.`))) return;
    } else if (g.kind === "decline") {
      const change = g.availabilityChange ? { unavailable_windows: g.availabilityChange.windows, until: g.availabilityChange.until } : null;
      result = await this.tool("decline_shift", { reason: g.reason, availability_change: change });
      if (!(await this.agent(result.say ?? "Thanks anyway."))) return;
    } else if (g.kind === "partial") {
      result = await this.tool("offer_partial", { start: g.startAt, end: g.endAt });
      if (!(await this.agent(result.say ?? "Thanks."))) return;
      let data = result.ok ? (result.data as { result: string; needed?: { start: string; end: string }; booking?: { address: string } | null }) : null;
      if (data?.result === "needs_other_hours" && data.needed) {
        if (!(await this.person(g.flexible ? "Yes, I can do that." : "No, that's all I can do."))) return;
        if (g.flexible) {
          result = await this.tool("offer_partial", data.needed);
          data = result.ok ? (result.data as NonNullable<typeof data>) : null;
        }
        if (!(await this.agent(g.flexible ? result.say ?? "Thanks." : "No problem, I've noted what you can do."))) return;
      }
      if (data?.result === "won" && data.booking && !(await this.agent(`It's at ${data.booking.address}.`))) return;
    } else if (g.kind === "opt_out") {
      const confirm = "Just to confirm, you'd like us to stop calling you about open shifts?";
      if (!(await this.agent(confirm))) return;
      if (!(await this.person("Yes, please."))) return;
      result = await this.tool("opt_out_of_calls", {});
      if (!(await this.agent(result.say ?? "Okay."))) return;
    }
    if (!(await this.agent("Bye for now."))) return;
    await this.hangUp();
  }

  async wrapUp(reason: WrapReason): Promise<void> {
    if (this.done) return;
    this.done = true;
    // Never "covered" or "taken" while it is only held (commitment 2); disclose AI if nothing was said yet (commitment 1).
    const line = wrapUpLine({ firstName: this.d.lane.firstName, agency: this.d.agencyName, spoke: this.spoke, reason });
    await this.d.coordinator.laneTurn(this.d.lane.attemptId, { speaker: "agent", text: line });
    await this.d.coordinator.hangUpLane(this.d.lane.attemptId);
  }

  private async agent(text: string): Promise<boolean> {
    if (this.done) return false;
    this.spoke = true;
    await this.d.coordinator.laneTurn(this.d.lane.attemptId, { speaker: "agent", text });
    await this.pause();
    return !this.done;
  }

  private async person(text: string): Promise<boolean> {
    if (this.done) return false;
    await this.d.coordinator.laneTurn(this.d.lane.attemptId, { speaker: "person", text });
    await this.pause();
    return !this.done;
  }

  private async tool(name: string, input: unknown): Promise<ToolResult> {
    const t0 = this.d.clock.now().getTime();
    const r = await this.d.registry.execute(name, input, {
      sandboxId: this.d.lane.sandboxId, callId: `sim_${this.d.lane.attemptId}`, role: "candidate", personId: this.d.lane.caregiverId,
      attemptId: this.d.lane.attemptId, now: () => this.d.clock.now(), repo: this.d.repo, requestEnd: () => {},
    });
    const summary = r.ok ? String((r.data as { result?: string } | null)?.result ?? "ok") : r.error;
    await this.d.coordinator.laneTool(this.d.lane.attemptId, { name, ok: r.ok, ms: this.d.clock.now().getTime() - t0, summary });
    return r;
  }

  private async hangUp(): Promise<void> {
    this.done = true;
    await this.d.coordinator.hangUpLane(this.d.lane.attemptId);
  }

  private pause(): Promise<void> {
    const ms = this.d.turnMs ?? 2000;
    return new Promise((resolve) => { this.d.clock.setTimer(new Date(this.d.clock.now().getTime() + ms), resolve); });
  }
}

/** A voicemail that names no client or shift detail and invites a call back (spec §4.4). */
export async function leaveVoicemail(i: { lane: AnsweredLane; coordinator: CampaignCoordinator; agencyName: string }): Promise<void> {
  await i.coordinator.laneTurn(i.lane.attemptId, {
    speaker: "agent",
    text: voicemailLine(i.agencyName),
  });
  await i.coordinator.hangUpLane(i.lane.attemptId);
}
