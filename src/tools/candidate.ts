import { z } from "zod";
import type { DeclineResult, PartialResult } from "../coordination/campaign.js";
import { spokenTime } from "../coordination/lines.js";
import type { CandidateAcceptOutcome } from "../domain/booking.js";
import { TimeWindow } from "../rules/catalog.js";
import type { AvailabilityChange } from "../rules/proposals.js";
import { defineTool, type ToolContext, type ToolResult, type ToolSpec } from "./registry.js";

/** What the candidate tools need from the coordinator (CampaignCoordinator implements it). */
export type { DeclineResult };

export interface CandidateActions {
  accept(i: { attemptId: string }): Promise<CandidateAcceptOutcome>;
  decline(i: { attemptId: string; reason: string | null; availabilityChange?: AvailabilityChange }): Promise<DeclineResult>;
  partial(i: { attemptId: string; startAt: string; endAt: string }): Promise<PartialResult>;
  optOut(i: { attemptId: string }): Promise<void>;
}

const ISO = z.iso.datetime({ offset: true });
/** YYYY-MM-DD that is a real calendar day (2027-02-31 is not). */
const CALENDAR_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => { const t = Date.parse(`${d}T00:00:00Z`); return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d); }, "not a real date");

/** The attempt this call is about, if it is the caller's own (spec §6.8: tools re-validate ownership). */
function ownAttempt(ctx: ToolContext): { ok: true; attemptId: string } | { ok: false; result: ToolResult } {
  const fail = (error: string): { ok: false; result: ToolResult } => ({
    ok: false, result: { ok: false, error, say: "I can't find the shift offer for this call.", retryable: false },
  });
  if (!ctx.attemptId || !ctx.personId) return fail("no_attempt");
  if (ctx.repo.attemptOwner(ctx.sandboxId, ctx.attemptId) !== ctx.personId) return fail("not_your_call");
  return { ok: true, attemptId: ctx.attemptId };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function candidateTools(deps: { actions: CandidateActions; /** The agency's time zone, for the hours said aloud. */ tz: string }): ToolSpec<any>[] {
  const acceptShift = defineTool({
    name: "accept_shift",
    description:
      "Book the shift for this caregiver. Only call after they clearly said yes to the offer. " +
      "Never say they are booked unless this returns result 'won'. The address and care notes are only in a 'won' result.",
    roles: ["candidate"],
    timeoutMs: 5000,
    input: z.strictObject({}),
    async run(_input, ctx) {
      const own = ownAttempt(ctx);
      if (!own.ok) return own.result;
      const out = await deps.actions.accept({ attemptId: own.attemptId });
      const scheduler = ctx.repo.schedulerName(ctx.sandboxId);
      switch (out.kind) {
        case "won": {
          const booking = ctx.repo.bookingDetails(ctx.sandboxId, own.attemptId);
          return {
            ok: true, data: { result: "won", booking },
            say: booking ? "You're booked. Thank you so much!" : `You're booked. Thank you so much! ${scheduler} will go over the details with you.`,
          };
        }
        case "pending_approval":
          return { ok: true, data: { result: "pending_approval" }, say: `I'll confirm with ${scheduler} and call you right back.` };
        case "lost":
          // winnerFirstName is null when the shift is held for someone else or the scheduler released this caregiver: no one "took" it.
          return {
            ok: true, data: { result: "lost" },
            say: out.winnerFirstName
              ? "Thank you, but someone else just took it. Want me to note you're free later today?"
              : "Thank you, but I can't book you for this one right now. Want me to note you're free later today?",
          };
        case "closed":
          return { ok: true, data: { result: "no_longer_needed" }, say: "Good news: this shift isn't needed anymore. Thanks for picking up." };
        case "stopped":
          // Covered stopped the calls itself; the shift is still open, so nothing is said about it (ruling R27).
          return { ok: true, data: { result: "stopped" }, say: "I'm sorry, I have to stop here. Thanks for picking up." };
        case "ineligible":
          return { ok: true, data: { result: "cannot_book" }, say: `I'm sorry, I can't book you for this one after all. ${scheduler} can tell you more.` };
      }
    },
  });

  const declineShift = defineTool({
    name: "decline_shift",
    description:
      "Record that the caregiver can't take this shift. If they said their availability changed (for example 'no mornings until March'), " +
      "pass availability_change; it becomes a suggestion for the scheduler, never a rule by itself.",
    roles: ["candidate"],
    input: z.strictObject({
      reason: z.string().max(120).nullable().describe("Their reason in a few words, or null"),
      availability_change: z.strictObject({
        unavailable_windows: z.array(TimeWindow).min(1).max(4).describe("Daily windows (HH:MM, 24-hour agency time) they can no longer work"),
        until: CALENDAR_DAY.nullable().describe("Last day (YYYY-MM-DD) or null for until further notice"),
      }).nullable(),
    }),
    async run(input, ctx) {
      const own = ownAttempt(ctx);
      if (!own.ok) return own.result;
      const change = input.availability_change ? { windows: input.availability_change.unavailable_windows, until: input.availability_change.until } : undefined;
      const r = await deps.actions.decline({ attemptId: own.attemptId, reason: input.reason, availabilityChange: change });
      const scheduler = ctx.repo.schedulerName(ctx.sandboxId);
      switch (r.result) {
        case "already_booked":
          // The booking stands (the coordinator flagged the scheduler); never claim the decline took effect.
          return { ok: false, error: "already_booked", retryable: false, say: `You're already booked for this one. I've flagged it for ${scheduler} to follow up.` };
        case "noted":
          return { ok: true, data: { noted: true, suggested_rule: r.proposalId !== null }, say: "Thanks, noted." };
        default:
          return {
            ok: true, data: { declined: true, suggested_rule: r.proposalId !== null },
            say: r.proposalId ? `No problem. I'll pass that on to ${scheduler}.` : "No problem, thanks for letting me know.",
          };
      }
    },
  });

  const offerPartial = defineTool({
    name: "offer_partial",
    description:
      "The caregiver can cover only part of the shift: record the hours they said. Times are ISO 8601 with offset, inside the shift. " +
      "Result 'won': someone else does the rest and they are booked for the hours in `booking`. Result 'needs_other_hours': ask once if they can do " +
      "exactly the hours in `needed`; if yes, call this again with them, if no, thank them (what they offered stays noted). Result 'noted': not booked.",
    roles: ["candidate"],
    input: z.strictObject({ start: ISO, end: ISO }),
    async run(input, ctx) {
      const own = ownAttempt(ctx);
      if (!own.ok) return own.result;
      const r = await deps.actions.partial({ attemptId: own.attemptId, startAt: input.start, endAt: input.end });
      if (!r.ok) {
        const say = { outside_shift: "That's outside this shift's hours.", whole_shift: "That's the whole shift. Shall I book you for it?", not_open: "This shift isn't open anymore." };
        return { ok: false, error: r.error, retryable: r.error !== "not_open", say: say[r.error] };
      }
      const hours = (h: { startAt: string; endAt: string }) => [spokenTime(h.startAt, deps.tz), spokenTime(h.endAt, deps.tz)] as const;
      if (r.booked) {
        const [from, to] = hours(r.booked);
        return { ok: true, data: { result: "won", booking: ctx.repo.bookingDetails(ctx.sandboxId, own.attemptId) }, say: `You're booked from ${from} to ${to} Thank you so much!` };
      }
      if (r.needed) {
        const [from, to] = hours(r.needed);
        return {
          ok: true, data: { result: "needs_other_hours", needed: { start: r.needed.startAt, end: r.needed.endAt } },
          say: `Thanks. Someone can do the rest if you take ${from} to ${to}: could you do that?`,
        };
      }
      return {
        ok: true, data: { result: "noted" },
        say: r.auto ? "Thanks, I've noted that. If someone else can do the rest, I'll call you back to confirm."
          : `Thanks. I'll pass that to ${ctx.repo.schedulerName(ctx.sandboxId)} in case nobody can do the whole shift.`,
      };
    },
  });

  const optOut = defineTool({
    name: "opt_out_of_calls",
    description: "The caregiver asked not to be called about open shifts. Confirm first; it takes effect at once.",
    roles: ["candidate"],
    input: z.strictObject({}),
    async run(_input, ctx) {
      const own = ownAttempt(ctx);
      if (!own.ok) return own.result;
      await deps.actions.optOut({ attemptId: own.attemptId });
      return { ok: true, data: { opted_out: true }, say: "Done. We won't call you about open shifts anymore." };
    },
  });

  const noteAvailability = defineTool({
    name: "note_availability",
    description: "Note for the scheduler that the caregiver is free later (for example after losing a race). Free text, short.",
    roles: ["candidate"],
    input: z.strictObject({ text: z.string().min(1).max(200) }),
    run(input, ctx) {
      const own = ownAttempt(ctx);
      if (!own.ok) return own.result;
      ctx.repo.addEvent({ sandboxId: ctx.sandboxId, callId: ctx.callId, campaignId: ctx.repo.attemptCampaign(ctx.sandboxId, own.attemptId), type: "availability.noted", payload: { caregiverId: ctx.personId, attemptId: own.attemptId, text: input.text }, now: ctx.now() });
      return { ok: true, data: { noted: true }, say: "Noted, thanks." };
    },
  });

  return [acceptShift, declineShift, offerPartial, optOut, noteAvailability];
}
