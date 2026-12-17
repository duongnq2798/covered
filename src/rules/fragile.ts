import type { RuleSet } from "./catalog.js";
import { evaluate } from "./evaluate.js";
import type { EvalFacts } from "./facts.js";
import { localParts, WEEKDAYS } from "./time.js";

export interface FragileShift {
  shiftId: string;
  clientName: string;
  startAt: string;
  assigneeId: string | null;
  /** Who could take the shift if the assignee called out (eligible for booking under these rules). */
  coverable: { caregiverId: string; firstName: string }[];
}

/**
 * Shifts that only `threshold` or fewer other caregivers could cover if the assignee called out (spec §3.3).
 * Uses purpose "book": quiet hours and call opt-outs limit calling, not who can do the work.
 * Each facts entry must have shift.calloutCaregiverId set to the shift's assignee.
 */
export function fragileShifts(i: { rules: RuleSet; shifts: EvalFacts[]; now: Date; tz: string; threshold?: number }): FragileShift[] {
  const threshold = i.threshold ?? 1;
  const out: FragileShift[] = [];
  for (const facts of i.shifts) {
    const trace = evaluate({ rules: i.rules, facts, now: i.now, tz: i.tz, purpose: "book" });
    const coverable = trace.caregivers
      .filter((c) => c.eligibility === "eligible")
      .map((c) => ({ caregiverId: c.caregiverId, firstName: c.firstName }));
    if (coverable.length <= threshold) {
      out.push({ shiftId: facts.shift.id, clientName: facts.client.displayName, startAt: facts.shift.startAt, assigneeId: facts.shift.calloutCaregiverId, coverable });
    }
  }
  return out;
}

/** "With these rules, only 1 caregiver can cover Mrs. Chen's Friday shift." */
export function fragileSentence(f: FragileShift, tz: string): string {
  const [y, m, d] = localParts(new Date(f.startAt), tz).date.split("-").map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const who = f.coverable.length === 0 ? "no one else" : `only ${f.coverable.length} caregiver${f.coverable.length === 1 ? "" : "s"}`;
  return `With these rules, ${who} can cover ${f.clientName}'s ${weekday} shift.`;
}
