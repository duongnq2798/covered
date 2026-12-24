import type { Config } from "../../config.js";
import type { CampaignCoordinator } from "../../coordination/campaign.js";
import { dayWord, spokenLength, spokenTime } from "../../coordination/lines.js";
import { candidateOffer, openingGreeting } from "../../conversation/lane-lines.js";
import type { Repo } from "../../domain/repo.js";
import { localIso } from "../../rules/time.js";
import { candidateContext, candidateSystemPrompt } from "../../llm/prompts/candidate.js";
import { RelayLane } from "../../relay/relay-lane.js";
import { candidateTools } from "../../tools/candidate.js";
import { endCallTool } from "../../tools/callout.js";
import { ToolRegistry } from "../../tools/registry.js";
import type { LaneHub } from "../lane-hub.js";
import type { RoleKit } from "../role-kits.js";
import { gateOnVerdict } from "./amd-gate.js";

const CALLABLE = new Set(["dialing", "talking"]);

export function candidateKit(d: { repo: Repo; config: Config; coordinator: CampaignCoordinator; hub: LaneHub; now: () => Date; verdictMs?: number; fillerAfterMs?: number;
  /** Try it phone mode: a sentence spoken before the offer, on a judge's own phone only. */
  demoLine?: (attemptId: string) => string | null }): RoleKit {
  const c = d.coordinator;
  const tools = new ToolRegistry([
    ...candidateTools({ tz: d.config.AGENCY_TZ, actions: { accept: (i) => c.accept(i), decline: (i) => c.decline(i), partial: (i) => c.partial(i), optOut: (i) => c.optOut(i) } }),
    endCallTool(),
  ]);
  const system = candidateSystemPrompt(d.config.AGENCY_NAME);
  return {
    tools,
    open(call, control) {
      if (!call.attemptId) return null;
      const a = d.repo.attemptForCall(call.sandboxId, call.attemptId);
      const shift = a ? c.board(a.campaignId).shift : null;
      if (!a || !shift || !CALLABLE.has(a.status)) return null;
      const tz = d.config.AGENCY_TZ;
      const when = `${dayWord(shift.startAt, d.now(), tz)} at ${spokenTime(shift.startAt, tz)}`;
      // The same words the outbound TwiML route gave Twilio as welcomeGreeting: they play before AMD, so they name nobody.
      const greeting = openingGreeting(d.config.AGENCY_NAME);
      // The offer names the caregiver, the client and the time: spoken only once AMD says a person is there (ruling I2).
      const offer = candidateOffer({ firstName: a.firstName, client: shift.clientName, when, reasons: a.rankReasons, reoffer: a.reoffer });
      const demo = d.demoLine?.(a.attemptId) ?? null;
      const firstLine = demo ? `${demo} ${offer}` : offer;
      let refused = false;
      const lane = new RelayLane({ attemptId: a.attemptId, firstName: a.firstName, agency: d.config.AGENCY_NAME, coordinator: c, control, verdictMs: d.verdictMs });
      return {
        system, greeting, personId: a.caregiverId, attemptId: a.attemptId, campaignId: a.campaignId,
        // The end and the length too, so "how long is the visit?" gets a true answer rather than "I don't know".
        context: candidateContext({
          firstName: a.firstName, client: shift.clientName, when, until: spokenTime(shift.endAt, tz), length: spokenLength(shift.startAt, shift.endAt),
          hours: `${localIso(new Date(shift.startAt), tz)} to ${localIso(new Date(shift.endAt), tz)}`,
          reasons: a.rankReasons, scheduler: d.repo.schedulerName(call.sandboxId), reoffer: a.reoffer,
        }),
        hooks: {
          onTurnStart: (text, synthetic) => { if (!synthetic) lane.personSaid(text); },
          onToolResult: (t) => { void c.laneTool(a.attemptId, t); },
        },
        onAgentTurn: (t) => lane.agentSaid(t.spoken, t.interrupted),
        bound: async (engine, speaker) => {
          // Nothing the caller says is processed until AMD says a person is there: a voicemail greeting is never a turn,
          // never recorded, and never reaches a tool. The offer is spoken then, and never to a machine.
          gateOnVerdict(engine, speaker, {
            known: () => lane.verdictKnown, wait: () => lane.whenVerdict(), onHuman: (fn) => lane.onHuman(fn),
            greeted: () => d.hub.greeted(a.attemptId), heard: (t) => lane.personSaid(t),
          }, { firstLine, fillerAfterMs: d.fillerAfterMs });
          // A refused lane (a machine verdict came first, or another relay holds it) must never run unattached: its verdict
          // timer would settle "human" and post held voicemail words as the person's. Throwing refuses the session.
          if (!(await d.hub.register(a.attemptId, lane, greeting))) {
            refused = true;
            throw new Error("lane refused by the hub");
          }
          // The coordinator decided this lane before the relay connected: say the closing line, never run the offer.
          const reason = c.laneWrapReason(a.attemptId);
          if (reason) await lane.wrapUp(reason);
        },
        // A refused lane never owned the hub entry: the machine entry stays, so a later relay is refused too.
        closed: () => { lane.closed(); if (!refused) d.hub.forget(a.attemptId); },
      };
    },
  };
}
