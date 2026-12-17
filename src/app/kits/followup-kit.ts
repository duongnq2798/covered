import type { Config } from "../../config.js";
import { followupSystemPrompt } from "../../llm/prompts/followup.js";
import { followupTools } from "../../tools/followup.js";
import { ToolRegistry } from "../../tools/registry.js";
import type { FollowupDispatcher } from "../followups.js";
import type { RoleKit } from "../role-kits.js";
import { waitLine } from "../../relay/voices.js";
import { amdGated } from "./amd-gate.js";

export function followupKit(d: { dispatcher: FollowupDispatcher; config: Config; verdictMs?: number; fillerAfterMs?: number }): RoleKit {
  const tools = new ToolRegistry(followupTools({
    heard: (callId, ctx) => {
      const call = ctx.repo.getCall(callId);
      if (call?.followupId != null) d.dispatcher.heard(call.followupId);
    },
  }));
  return {
    tools,
    open(call) {
      if (call.followupId == null) return null;
      const followupId = call.followupId;
      const info = d.dispatcher.opening(followupId);
      const row = d.dispatcher.row(followupId);
      if (!info || !row || info.role !== call.role) return null;
      const lang = info.lang ?? "en";
      return {
        fillerLine: waitLine(lang),
        system: followupSystemPrompt(d.config.AGENCY_NAME, lang), greeting: info.greeting, personId: info.personId, campaignId: row.campaignId,
        context: `[call facts] You are calling ${row.toName} with this news, said for you right after your greeting once a person answered (do not repeat it): ${info.news}`,
        // The news names people and the shift: it is said only once AMD says a person is there (ruling I2).
        bound: amdGated({ dispatcher: d.dispatcher, followupId, firstLine: info.news, verdictMs: d.verdictMs, fillerAfterMs: d.fillerAfterMs, fillerLine: waitLine(lang) }),
      };
    },
  };
}
