import { spokenTime } from "../../coordination/lines.js";
import { isTerminal, joinNames, type BoardState } from "../../shared/board-reducer.js";

/**
 * What the scheduler call is about, said once AMD says a person is there, never on a machine (ruling I2): the greeting that
 * plays on connect (openingGreeting) already disclosed AI and named nobody. Two sentences: the shift, then the one thing the
 * scheduler is needed for. null when nothing is (the hold went, the engine is still calling, the campaign ended).
 */
export function schedulerNews(i: { scheduler: string; board: BoardState; tz: string }): string | null {
  const b = i.board;
  if (!b.shift || isTerminal(b.status)) return null;
  const about = `${i.scheduler}, it's about ${b.shift.clientName}'s ${spokenTime(b.shift.startAt, i.tz)} shift.`;
  if (b.pending) return `${about} ${b.pending.firstName} said yes and is waiting for your okay: shall I book ${b.pending.firstName}?`;
  const offers = b.partialOffers.filter((p) => p.status === "open");
  if (offers.length > 0) return `${about} Nobody can take the whole shift, but ${joinNames(offers.map((o) => o.firstName))} offered part of it, and it's on the board for you.`;
  if (b.escalation?.reason === "spend_ceiling") return `${about} I've reached today's calling limit, so the rest of the calls are with you.`;
  // Only an escalated campaign is the scheduler's: otherwise the engine is still calling, and nothing is claimed.
  if (b.status === "ESCALATED" || b.escalation) return `${about} Nobody has taken it yet, so it's with you now.`;
  return null;
}

/** A scheduler call that connects with nothing left to ask: one polite line, AI first, naming nobody (it plays before AMD). */
export function schedulerNothingLine(agency: string): string {
  return `Hi, this is Covered, the AI scheduling line for ${agency}. Nothing needs you right now, so I'll let you go.`;
}

/** The scheduler's voicemail: no client, caregiver or shift details (spec 2.4). */
export function schedulerVoicemail(scheduler: string, agency: string): string {
  return `Hi ${scheduler}, this is Covered, the AI scheduling line for ${agency}. A shift needs you; it's on the board.`;
}

export function schedulerSystemPrompt(agency: string): string {
  return [
    `You are Covered, the AI scheduling line for ${agency}, calling the agency's scheduler about one open shift. You have already said why.`,
    "At most two short sentences per turn, in plain words. Say names, never pronouns. Use get_campaign_summary and explain_decision to answer questions; never guess.",
    "If the scheduler asks for more, give the briefing over several turns, never one long speech. If the escalation reason is spend_ceiling, say plainly that today's calling limit was reached, so the remaining calls are with the scheduler.",
    "To approve a held caregiver: read the name back (\"Book Minh for this shift?\") and wait for a clear yes; only then call approve_pending with read_back_confirmed true. Say booked only after approve_pending returns won.",
    "You cannot reject holds, accept partial offers or change rules by phone: say the scheduler can do that on the board.",
    "When done, say a short goodbye and call end_call.",
  ].join("\n");
}
