import type { CampaignCoordinator } from "../coordination/campaign.js";
import { lines } from "../coordination/lines.js";
import type { MiniLog } from "../relay/session.js";
import { LIVE_LANE_STATES } from "../shared/board-reducer.js";
import type { CalloutToolDeps } from "../tools/callout.js";

/** The coordinator's `onError`: errors go to the app logger, never into a silent sink (B6). */
export function coordinatorOnError(log: MiniLog): (err: unknown, where: string) => void {
  return (err, where) => log.error({ err, where }, `coordinator ${where} failed`);
}

/**
 * Connects the callout tools to the coordinator: report starts the campaign, cancel wraps up in-flight calls.
 * The caller only hears the names of people whose phones are actually live on the board: `start` returns who it tried,
 * but a dial can already have failed by the time it returns (spec: never fabricate calls).
 */
export function calloutDepsFor(coordinator: CampaignCoordinator): CalloutToolDeps {
  return {
    startCampaign: async (campaignId, ctx) => {
      await coordinator.start(campaignId);
      const board = coordinator.board(campaignId);
      // Read the board after start: a failed dial may already have rolled on to the next wave, and only live lanes count.
      const reached = board.lanes.filter((l) => LIVE_LANE_STATES.includes(l.state)).map((l) => l.firstName);
      if (reached.length > 0) return { calling: reached };
      // Nobody is on the phone: say what really happened (the board's own line for the caller), not that calls are being made.
      if (!board.escalation) return { calling: [] };
      return { calling: [], escalated: true, say: board.callerHears?.text ?? lines.escalated(ctx.repo.schedulerName(ctx.sandboxId)) };
    },
    cancelCampaign: (campaignId, ctx) => coordinator.cancel({ campaignId, caregiverId: ctx.personId ?? "" }),
  };
}
