import { describeRule, type Rule, type TimeWindowValue } from "./catalog.js";

/** What a caregiver said about their availability while declining ("I can't do mornings until March"). */
export interface AvailabilityChange {
  windows: TimeWindowValue[];
  /** Last day (YYYY-MM-DD), or null for "until further notice". */
  until: string | null;
}

/**
 * Spec §5.6: a decline reason becomes a *proposed* caregiver rule; only the scheduler's confirmation applies it.
 * Pure: the caller supplies the id.
 */
export function proposalFromDecline(i: { id: string; caregiverId: string; firstName: string; change: AvailabilityChange }): { rule: Rule; sentence: string } {
  const rule: Rule = {
    id: i.id, scope: "caregiver", subjectId: i.caregiverId, type: "caregiver_unavailable",
    params: { kind: "windows", windows: i.change.windows, until: i.change.until },
  };
  return { rule, sentence: describeRule(rule, () => i.firstName) };
}

/** "Stop calling me about shifts" takes effect at once (spec §5.6 exception) as a no_calls rule. */
export function optOutRule(i: { caregiverId: string; firstName: string }): { rule: Rule; sentence: string } {
  const rule: Rule = { id: `r_${i.caregiverId}_no_calls`, scope: "caregiver", subjectId: i.caregiverId, type: "caregiver_unavailable", params: { kind: "no_calls" } };
  return { rule, sentence: describeRule(rule, () => i.firstName) };
}
