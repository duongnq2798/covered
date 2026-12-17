import type { Config } from "../../config.js";
import type { CampaignCoordinator } from "../../coordination/campaign.js";
import type { Repo } from "../../domain/repo.js";
import { schedulerSystemPrompt } from "../../llm/prompts/scheduler.js";
import { schedulerTools, type ReadBacks } from "../../tools/scheduler.js";
import { ToolRegistry } from "../../tools/registry.js";
import type { FollowupDispatcher } from "../followups.js";
import type { RoleKit } from "../role-kits.js";
import { amdGated } from "./amd-gate.js";

export function schedulerKit(d: {
  dispatcher: FollowupDispatcher; coordinator: CampaignCoordinator; repo: Repo; config: Config; now: () => Date;
  verdictMs?: number; fillerAfterMs?: number;
}): RoleKit {
  const readBacks: ReadBacks = new Map();
  const tools = new ToolRegistry(schedulerTools({ coordinator: d.coordinator, readBacks }));
  const system = schedulerSystemPrompt(d.config.AGENCY_NAME);
  return {
    tools,
    open(call) {
      if (call.followupId == null) return null;
      const followupId = call.followupId;
      const info = d.dispatcher.schedulerCall(followupId);
      const row = d.dispatcher.row(followupId);
      // A row of another sandbox is never served: the call's sandbox must own the follow-up.
      if (!info || !row || row.sandboxId !== call.sandboxId || info.role !== call.role) return null;
      // The opening asks about the caregiver held right now: a yes books that person and nobody else.
      const held = d.coordinator.board(row.campaignId).pending;
      if (held) readBacks.set(call.id, { caregiverId: held.caregiverId, firstName: held.firstName });
      return {
        system, greeting: info.greeting, personId: info.personId, campaignId: row.campaignId,
        context: `[call facts] Scheduler: ${row.toName}. Campaign: ${row.campaignId}. Said for you right after your greeting once a person answered (do not repeat it): ${info.news}`,
        // approve_pending books a caregiver: voicemail audio is never a turn and never reaches a tool. The ask names the
        // shift and the held caregiver: it is said only once AMD says a person is there (ruling I2).
        bound: amdGated({ dispatcher: d.dispatcher, followupId, firstLine: info.news, verdictMs: d.verdictMs, fillerAfterMs: d.fillerAfterMs }),
      };
    },
  };
}
