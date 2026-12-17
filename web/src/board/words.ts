import { LIVE_LANE_STATES, type BoardState } from "@shared/board-reducer";
import { LOST_RACE_REASON, type EscalationReason } from "@shared/events";
import { cleanUntrusted } from "../ui/untrusted-text";
import { nameList } from "../words/vocabulary";

// The Board's words, kept apart from its components: the landing needs them, and importing a component would
// carry its module and its stylesheet into the landing's entry chunk. No JSX and no CSS in this file.

/** Words for every rule type (src/rules/catalog.ts) and fixed constraint (src/rules/evaluate.ts) that can exclude someone. */
export const RULE_LABEL: Record<string, string> = {
  quiet_hours: "Quiet hours", overtime_policy: "Overtime rule", credential_required: "Credential rule", caregiver_gender: "Client preference",
  language_required: "Language rule", hazard_exclusion: "Hazard rule", caregiver_unavailable: "Unavailable", approval_mode: "Approval rule",
  wave_policy: "Calling rule", family_notification: "Family rule", callout_caregiver: "Called out", inactive: "Inactive",
  no_calls_opt_in: "No calls", overlapping_shift: "Already booked", missing_skill: "Missing skill",
};

/** Why the scheduler was called in, in the scheduler's words. A Record, so a new engine reason fails the build here. */
export const ESCALATION_WORD: Record<EscalationReason, string> = {
  timer: "Nobody said yes in time",
  waves_exhausted: "Everyone called said no or didn't answer",
  no_candidates: "Nobody can be called under the rules",
  safety: "A call raised a safety concern",
  request: "Someone asked for a person",
  shift_already_started: "The call-out came after the shift started; nobody was called",
  shift_started: "The shift started before anyone said yes",
  approval_pending: "An approval is waiting for you",
  spend_ceiling: "Today's call budget is used up",
};

/** Escalations that mean nobody could take the shift; the others (a safety concern, a request for a person, the call budget) do not. */
export const NOBODY_TOOK_IT: ReadonlySet<EscalationReason> = new Set<EscalationReason>(["timer", "waves_exhausted", "no_candidates", "shift_started", "shift_already_started"]);

/**
 * Who said yes and could still be offered the shift while nobody is booked: a hold that still stands, a yes stood down
 * for another yes (a structured constant), or a yes that found no booking. Everything comes from lane state, never from
 * a release's free-text reason: a released hold is never counted, because every release the engine writes rules the
 * person out (booked elsewhere, a rule, the scheduler's "no", a changed mind, a withdrawn call-out, a started shift).
 * Two people with one first name stay two.
 */
export function saidYesNotBooked(b: BoardState): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  // A person called twice (a re-offer, owner 2026-12-12) is judged by the latest call that has an outcome: a yes stood down
  // during a hold still counts while the second call rings, and no longer once that call was declined or went unanswered.
  const latest = new Map<string, string>();
  for (const l of b.lanes) if (!LIVE_LANE_STATES.includes(l.state) || !latest.has(l.caregiverId)) latest.set(l.caregiverId, l.attemptId);
  // Skipped after a call (only a re-offer skips someone already called): they can't be booked now, so not a standing yes.
  const skipped = new Set(b.skipped.map((s) => s.caregiverId));
  for (const l of b.lanes) {
    if (latest.get(l.caregiverId) !== l.attemptId || skipped.has(l.caregiverId)) continue;
    const yes = b.receipt === null && (l.state === "held" || l.state === "partial" || l.state === "won");
    const stoodDown = l.state === "lost_race" && l.reason === LOST_RACE_REASON.heldAfterYes; // a yes, not a call cut short
    if ((yes || stoodDown) && !seen.has(l.caregiverId)) {
      seen.add(l.caregiverId);
      names.push(cleanUntrusted(l.firstName, 40));
    }
  }
  return names;
}

/**
 * What the scheduler is told when Covered passes the shift to them, said from the data (L1): who could be called, who said
 * yes. `headline` is the shift card's line, `sentence` the Needs you card's. Never "nobody could take it" when someone
 * said yes, and never "everyone called" when nobody was called.
 */
export function escalationLines(b: BoardState, reason: EscalationReason): { headline: string; sentence: string } {
  // An approval waits only while something is held. Once that hold ended unbooked (owner, 2026-12-12), Covered may be
  // calling the earlier yeses again; otherwise this reads like any escalation where nobody is booked.
  if (reason === "approval_pending" && !b.pending && b.status !== "FILLED") {
    const again = [...new Set(b.lanes.filter((l) => l.reoffer && LIVE_LANE_STATES.includes(l.state)).map((l) => cleanUntrusted(l.firstName, 40)))];
    if (again.length > 0) {
      const names = nameList(again);
      const why = `${names} ${again.length === 1 ? "said" : "all said"} yes earlier`;
      return { headline: `Calling ${names} again: ${why}`, sentence: `Covered is calling ${names} again: ${why}.` };
    }
    const yes = saidYesNotBooked(b);
    const said = yes.length > 0 ? ` ${nameList(yes)} said yes earlier.` : "";
    return { headline: `Needs you: nobody is booked.${said}`.replace(/\.$/, ""), sentence: `Nobody is booked.${said}` };
  }
  const plain = { headline: NOBODY_TOOK_IT.has(reason) ? "Needs you: nobody could take it" : "Needs you", sentence: `${ESCALATION_WORD[reason]}.` };
  if (!NOBODY_TOOK_IT.has(reason)) return plain;
  const yes = saidYesNotBooked(b);
  if (yes.length > 0) {
    const said = `${nameList(yes)} said yes earlier.`;
    return { headline: `Needs you: nobody is booked. ${said}`, sentence: `Nobody is booked. ${said}` };
  }
  // Nobody was dialled: "under your rules" only when the run found no one to call (a timer that fired first is not that).
  if (b.lanes.length === 0 && (reason === "no_candidates" || reason === "shift_already_started" || b.candidates.length === 0)) {
    if (reason === "shift_already_started") return { headline: "Needs you: the shift had already started", sentence: `${ESCALATION_WORD[reason]}.` };
    return { headline: "Needs you: nobody can be called under your rules", sentence: "Nobody can be called under your rules." };
  }
  return plain;
}
