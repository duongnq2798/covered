import { z } from "zod";
import type { CampaignCoordinator } from "../coordination/campaign.js";
import { endCallTool } from "./callout.js";
import { defineTool, type ToolContext, type ToolResult, type ToolSpec } from "./registry.js";

/** Per call: whom the scheduler was asked about. */
export type ReadBacks = Map<string, { caregiverId: string; firstName: string }>;

const noCampaign: ToolResult = { ok: false, error: "no_campaign", retryable: false, say: "I can't find the shift this call is about." };
const campaignOf = (ctx: ToolContext) => ctx.campaignId ?? null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
/**
 * `readBacks` remembers, per call, whom the scheduler was asked about (the held caregiver's id at read-back time), so a yes
 * books only that person. The kit seeds it with the opening's question; a refused or unconfirmed approve_pending sets it too.
 */
export function schedulerTools(d: { coordinator: Pick<CampaignCoordinator, "approve" | "board">; readBacks?: ReadBacks }): ToolSpec<any>[] {
  const readBacks: ReadBacks = d.readBacks ?? new Map();
  const summary = defineTool({
    name: "get_campaign_summary", description: "Where this shift's call-around stands: status, who said what, who is held.",
    roles: ["scheduler"], input: z.strictObject({}),
    run(_i, ctx) {
      const id = campaignOf(ctx);
      if (!id) return noCampaign;
      const b = d.coordinator.board(id);
      return { ok: true, data: {
        status: b.status, pending: b.pending?.firstName ?? null,
        lanes: b.lanes.map((l) => ({ name: l.firstName, state: l.state })), escalation: b.escalation?.reason ?? null,
      } };
    },
  });
  const explain = defineTool({
    name: "explain_decision", description: "Why a caregiver was called, skipped or excluded.",
    roles: ["scheduler"], input: z.strictObject({ first_name: z.string().min(1).max(40) }),
    run(i, ctx) {
      const id = campaignOf(ctx);
      if (!id) return noCampaign;
      const b = d.coordinator.board(id);
      const n = i.first_name.trim().toLowerCase();
      const cand = b.candidates.find((c) => c.firstName.toLowerCase() === n);
      if (cand) return { ok: true, data: { called_because: cand.reasons } };
      const ex = b.excluded.find((x) => x.firstName.toLowerCase() === n);
      if (ex) return { ok: true, data: { not_called_because: ex.reason } };
      return { ok: false, error: "unknown_name", retryable: true, say: "I don't have anyone by that name for this shift." };
    },
  });
  const approve = defineTool({
    name: "approve_pending",
    description: "Book the held caregiver. Only after reading their name back and hearing a clear yes (read_back_confirmed true).",
    roles: ["scheduler"], timeoutMs: 5000,
    input: z.strictObject({ caregiver_first_name: z.string().min(1).max(40), read_back_confirmed: z.boolean() }),
    async run(i, ctx) {
      const id = campaignOf(ctx);
      if (!id) return noCampaign;
      const pending = d.coordinator.board(id).pending;
      if (!pending) return { ok: false, error: "nothing_pending", retryable: false, say: "Nobody is waiting for approval on this shift anymore." };
      const asked = () => { readBacks.set(ctx.callId, { caregiverId: pending.caregiverId, firstName: pending.firstName }); };
      if (pending.firstName.toLowerCase() !== i.caregiver_first_name.trim().toLowerCase()) {
        asked();
        return { ok: false, error: "name_mismatch", retryable: true, say: `The person waiting is ${pending.firstName}. Shall I book ${pending.firstName}?` };
      }
      const asked0 = readBacks.get(ctx.callId);
      const expected = asked0?.caregiverId;
      if (!i.read_back_confirmed || expected === undefined) {
        asked();
        return { ok: false, error: "not_confirmed", retryable: true, say: `Just to confirm: book ${pending.firstName} for this shift?` };
      }
      // A yes books only the person whose name was read back. Someone else held since (even with the same first name) is a new question.
      const changed = (): ToolResult => {
        const b = d.coordinator.board(id).pending;
        if (!b) return { ok: false, error: "nothing_pending", retryable: false, say: "Nobody is waiting for approval on this shift anymore." };
        const same = b.firstName.toLowerCase() === (asked0?.firstName ?? pending.firstName).toLowerCase();
        readBacks.set(ctx.callId, { caregiverId: b.caregiverId, firstName: b.firstName });
        return { ok: false, error: "hold_changed", retryable: true, say: same
          ? `A different caregiver, also named ${b.firstName}, is waiting now. Shall I book that ${b.firstName}?`
          : `The person waiting is now ${b.firstName}, not who I asked about. Shall I book ${b.firstName}?` };
      };
      if (expected !== pending.caregiverId) return changed();
      const out = await d.coordinator.approve({ campaignId: id, expectedCaregiverId: expected });
      if (out.kind === "hold_changed") return changed();
      if (out.kind === "no_hold") return { ok: false, error: "nothing_pending", retryable: false, say: "Nobody is waiting for approval on this shift anymore." };
      if (out.kind === "won") return { ok: true, data: { result: "won" }, say: `Done: ${pending.firstName} is booked, and I'll let ${pending.firstName} know.` };
      return { ok: true, data: { result: out.kind }, say: "I couldn't book that after all; it's on the board for you." };
    },
  });
  return [summary, explain, approve, endCallTool()];
}
