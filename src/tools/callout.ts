import { z } from "zod";
import type { CancelResult } from "../domain/types.js";
import { joinNames } from "../shared/board-reducer.js";
import { defineTool, type ToolContext, type ToolResult, type ToolSpec } from "./registry.js";

export interface CalloutToolDeps {
  /**
   * Must be idempotent: called again for an existing call-out, it returns who is being called without starting a second campaign.
   * `calling` must list only people whose phones are actually being called; when nobody is, `say` replaces the default line
   * and `escalated` says the office has taken over.
   */
  startCampaign?: (campaignId: string, ctx: ToolContext) => Promise<{ calling: string[]; say?: string; escalated?: boolean; stayOnLine?: boolean }>;
  /** Cancels through the coordinator so in-flight calls wrap up; without it the repo cancels directly (Plan 1). */
  cancelCampaign?: (campaignId: string, ctx: ToolContext) => Promise<CancelResult>;
}

const UNKNOWN_CALLER: ToolResult = {
  ok: false, error: "unknown_caller", retryable: false,
  say: "I can't match this phone number to a caregiver, so I can't change shifts. I can leave a note for the office.",
};

/** Said after "I'm calling …" when the caller will hear the outcome on this call: end_call must wait for it. */
export const STAY_LINE = " Stay on the line: I'll tell you who takes it.";

const CALLOUT_ERRORS: Record<string, string> = {
  shift_not_found: "I couldn't find that shift.",
  not_your_shift: "That shift isn't assigned to you, so I can't report it.",
  shift_in_past: "That shift has already ended.",
  shift_not_scheduled: "That shift is already being handled by the office.",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function calloutTools(deps: CalloutToolDeps = {}): ToolSpec<any>[] {
  const reportCallout = defineTool({
    name: "report_callout",
    description:
      "Report that the caller cannot work one of their shifts and start finding a replacement. " +
      "Only call this AFTER the caller clearly said yes to a confirmation question naming the exact shift. " +
      "shift_id must be one of the caller's shifts from the call context.",
    roles: ["callout"],
    timeoutMs: 5000,
    input: z.strictObject({
      shift_id: z.string().min(1),
      reason_category: z.enum(["sick", "family", "transport", "other"]),
      handover_note: z.string().max(200).nullable().describe("Anything the replacement should know, or null"),
    }),
    async run(input, ctx) {
      if (!ctx.personId) return UNKNOWN_CALLER;
      const r = ctx.repo.createCallout({
        sandboxId: ctx.sandboxId, shiftId: input.shift_id, caregiverId: ctx.personId,
        reason: input.reason_category, note: input.handover_note, now: ctx.now(),
      });
      if (!r.ok) return { ok: false, error: r.error, say: CALLOUT_ERRORS[r.error] ?? "I couldn't do that.", retryable: false };
      if (deps.startCampaign) {
        // Same truth for a first report and a repeat: say only what the campaign is really doing right now.
        const { calling, say: said, escalated, stayOnLine } = await deps.startCampaign(r.campaign.id, ctx);
        // Try it by calling in: the caller hears who covers on this same call (nobody calls them back), so they are asked to stay.
        const stay = stayOnLine === true && calling.length > 0;
        const say = calling.length
          ? (r.alreadyExisted ? "That call-out was already logged and I'm working on it." : `I'm calling ${joinNames(calling)} now.`) + (stay ? STAY_LINE : "")
          : said ?? "I'm looking for cover now.";
        return {
          ok: true,
          data: { campaign_id: r.campaign.id, already_reported: r.alreadyExisted, finding_cover: calling.length > 0 || !escalated, calling, ...(stay ? { stay_on_line: true } : {}) },
          say,
        };
      }
      return {
        ok: true,
        data: { campaign_id: r.campaign.id, already_reported: r.alreadyExisted, finding_cover: false, calling: [] },
        // Plan 1: nothing reads the events table yet, so promise no follow-up beyond the log entry.
        say: "Your call-out is logged for the office.",
      };
    },
  });

  const cancelCallout = defineTool({
    name: "cancel_callout",
    description: "Undo the caller's call-out when they can work the shift after all. Confirm with a yes/no question first.",
    roles: ["callout"],
    input: z.strictObject({ campaign_id: z.string().min(1) }),
    async run(input, ctx) {
      if (!ctx.personId) return UNKNOWN_CALLER;
      const r = deps.cancelCampaign
        ? await deps.cancelCampaign(input.campaign_id, ctx)
        : ctx.repo.cancelCallout({ campaignId: input.campaign_id, caregiverId: ctx.personId, now: ctx.now() });
      if (r.ok) return { ok: true, data: { cancelled: true }, say: "Done, the shift is back with you." };
      const say = r.error === "too_late" ? "Someone has already taken that shift, so you're off it." : "I couldn't find that call-out.";
      return { ok: false, error: r.error, say, retryable: false };
    },
  });

  const setFollowup = defineTool({
    name: "set_followup_preference",
    description: "Record whether the caller wants to stay on the line while cover is found, or get a call back.",
    roles: ["callout"],
    input: z.strictObject({ campaign_id: z.string().min(1), preference: z.enum(["stay", "callback"]) }),
    run(input, ctx) {
      if (!ctx.personId) return UNKNOWN_CALLER;
      const ok = ctx.repo.setFollowupPreference(input.campaign_id, ctx.personId, input.preference);
      return ok
        ? { ok: true, data: { preference: input.preference } }
        : { ok: false, error: "not_found", say: "I couldn't find that call-out.", retryable: false };
    },
  });

  const logLate = defineTool({
    name: "log_late_arrival",
    description: "Record that the caller will be late (not a call-out). eta_minutes is how late they expect to be.",
    roles: ["callout"],
    input: z.strictObject({ shift_id: z.string().min(1), eta_minutes: z.number().int().min(1).max(180) }),
    run(input, ctx) {
      if (!ctx.personId) return UNKNOWN_CALLER;
      const ok = ctx.repo.logLateArrival({ shiftId: input.shift_id, caregiverId: ctx.personId, etaMinutes: input.eta_minutes, callId: ctx.callId, now: ctx.now() });
      return ok
        ? { ok: true, data: { logged: true }, say: "Noted. I've logged that you'll be late." }
        : { ok: false, error: "cannot_log_late", say: "I couldn't log that for that shift. I can leave a note for the office instead.", retryable: false };
    },
  });

  const leaveNote = defineTool({
    name: "leave_note",
    description: "Leave a short note for the office (pay, HR, anything you cannot handle).",
    roles: ["callout", "candidate", "scheduler"],
    input: z.strictObject({ text: z.string().min(1).max(300) }),
    run(input, ctx) {
      ctx.repo.addEvent({ sandboxId: ctx.sandboxId, callId: ctx.callId, type: "note.left", payload: { text: input.text, by: ctx.personId }, now: ctx.now() });
      return { ok: true, data: { noted: true }, say: "I've left that note for the office." };
    },
  });

  const escalate = defineTool({
    name: "escalate_to_scheduler",
    description: "Flag this call to the on-call human scheduler. Use reason 'safety' for any possible emergency.",
    roles: ["callout", "candidate"],
    input: z.strictObject({ reason: z.enum(["safety", "request", "failure"]), summary: z.string().min(1).max(300) }),
    run(input, ctx) {
      ctx.repo.addEvent({ sandboxId: ctx.sandboxId, callId: ctx.callId, type: "escalation.requested", payload: { ...input, by: ctx.personId }, now: ctx.now() });
      return {
        ok: true,
        data: { logged: true, dialing_scheduler: false },
        say: "I've logged this for the office.",
      };
    },
  });

  const endCall = defineTool({
    name: "end_call",
    description: "End the phone call after your final goodbye sentence. outcome is a short summary for the log.",
    roles: ["callout", "candidate", "scheduler", "followup", "family"],
    input: z.strictObject({ outcome: z.string().min(1).max(200) }),
    run(input, ctx) {
      ctx.requestEnd(input.outcome);
      return { ok: true, data: { ending: true } };
    },
  });

  return [reportCallout, cancelCallout, setFollowup, logLate, leaveNote, escalate, endCall];
}

/** end_call alone, for the roles that do not get the callout tools. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function endCallTool(): ToolSpec<any> {
  return calloutTools().find((t) => t.name === "end_call")!;
}
