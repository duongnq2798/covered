import { joinList, languageName, type Rule, type RuleSet, type RuleType } from "./catalog.js";
import type { CaregiverFacts, EvalFacts } from "./facts.js";
import { hhmm, inWindow, localParts, overlapsDailyWindow } from "./time.js";

export type FixedConstraint = "callout_caregiver" | "inactive" | "no_calls_opt_in" | "overlapping_shift" | "missing_skill";
export type OutcomeResult = "pass" | "fail" | "needs_approval";

export interface RuleOutcome {
  ruleId: string;
  type: RuleType | FixedConstraint;
  result: OutcomeResult;
  reason: string | null;
}

export type Eligibility = "eligible" | "needs_approval" | "excluded";

export interface CaregiverTrace {
  caregiverId: string;
  firstName: string;
  eligibility: Eligibility;
  outcomes: RuleOutcome[];
  /** Fail reasons when excluded, approval reasons when approval is needed, else empty. Short, for the Board. */
  reasons: string[];
}

/** "dial": may we call this person now? "book": may we book them now (re-validation; dial-only checks skipped, ruling R5). */
export type Purpose = "dial" | "book";

export interface DecisionTrace {
  rulesVersion: number;
  shiftId: string;
  evaluatedAt: string;
  purpose: Purpose;
  caregivers: CaregiverTrace[];
}

const POLICY_TYPES: ReadonlySet<RuleType> = new Set<RuleType>(["approval_mode", "wave_policy", "family_notification"]);

export function applicableRules(rules: Rule[], clientId: string, caregiverId: string): Rule[] {
  return rules.filter((r) =>
    r.scope === "agency" ||
    (r.scope === "client" && r.subjectId === clientId) ||
    (r.scope === "caregiver" && r.subjectId === caregiverId));
}

const hoursText = (h: number) => (Number.isInteger(h) ? String(h) : h.toFixed(1));
/** "en-US" → "en". */
export const primaryLanguage = (lang: string): string => lang.split("-")[0]!.toLowerCase();

function fixed(type: FixedConstraint, failReason: string | null): RuleOutcome {
  return { ruleId: `fixed:${type}`, type, result: failReason ? "fail" : "pass", reason: failReason };
}

function fixedOutcomes(cg: CaregiverFacts, f: EvalFacts, tz: string, purpose: Purpose): RuleOutcome[] {
  const clash = cg.busy.find((b) => b.shiftId !== f.shift.id && b.startAt < f.shift.endAt && b.endAt > f.shift.startAt);
  const missing = f.client.requiredSkills.filter((s) => !cg.skills.includes(s));
  return [
    fixed("callout_caregiver", cg.id === f.shift.calloutCaregiverId ? "called out of this shift" : null),
    fixed("inactive", cg.active ? null : "inactive"),
    fixed("no_calls_opt_in", purpose !== "dial" ? null : !cg.callsOptIn ? "not opted in to calls" : cg.callConsent === false ? "no recorded consent to AI calls" : null),
    fixed("overlapping_shift", clash ? `already booked ${hhmm(new Date(clash.startAt), tz)}–${hhmm(new Date(clash.endAt), tz)}` : null),
    fixed("missing_skill", missing.length ? `missing skill: ${missing.join(", ")}` : null),
  ];
}

function checkRule(rule: Rule, cg: CaregiverFacts, f: EvalFacts, now: Date, tz: string, purpose: Purpose): RuleOutcome | null {
  const out = (result: OutcomeResult, reason: string | null = null): RuleOutcome => ({ ruleId: rule.id, type: rule.type, result, reason });
  const start = new Date(f.shift.startAt);
  const end = new Date(f.shift.endAt);
  switch (rule.type) {
    case "approval_mode":
    case "wave_policy":
    case "family_notification":
      return null;
    case "quiet_hours": {
      if (purpose === "book") return null;
      const p = rule.params;
      if (!inWindow(localParts(now, tz).minutes, p.window)) return out("pass");
      const hoursToStart = (start.getTime() - now.getTime()) / 3_600_000;
      return hoursToStart <= p.urgentWithinHours ? out("pass", "urgent override") : out("fail", `quiet hours until ${p.window.end}`);
    }
    case "overtime_policy": {
      const p = rule.params;
      const total = cg.weeklyHoursScheduled + (end.getTime() - start.getTime()) / 3_600_000;
      if (total <= p.weeklyThresholdHours) return out("pass");
      const reason = `would reach ${hoursText(total)} h`;
      if (p.mode === "allow") return out("pass", `${reason} (allowed)`);
      return out(p.mode === "ask" ? "needs_approval" : "fail", reason);
    }
    case "credential_required": {
      // Must stay valid through the shift's last instant, in agency local time (spec §5.1).
      const onDate = localParts(new Date(end.getTime() - 1), tz).date;
      for (const name of rule.params.credentials) {
        const cred = cg.credentials.find((c) => c.name.toLowerCase() === name.toLowerCase());
        if (!cred) return out("fail", `no valid ${name}`);
        if (cred.validUntil < onDate) return out("fail", `${name} expired ${cred.validUntil}`);
      }
      return out("pass");
    }
    case "caregiver_gender":
      return rule.params.allowed.some((g) => g === cg.gender)
        ? out("pass")
        : out("fail", `${f.client.displayName} asks for ${joinList(rule.params.allowed, "or")} caregivers`);
    case "language_required": {
      const missing = rule.params.languages.filter((l) => !cg.languages.includes(l));
      return missing.length ? out("fail", `doesn't speak ${joinList(missing.map(languageName), "or")}`) : out("pass");
    }
    case "hazard_exclusion": {
      const allergies = cg.allergies.map((a) => a.toLowerCase());
      const hits = rule.params.hazards.filter((h) => allergies.includes(h.toLowerCase()));
      return hits.length ? out("fail", `can't be around ${joinList(hits)}`) : out("pass");
    }
    case "caregiver_unavailable": {
      const p = rule.params;
      if (p.kind === "no_calls") return purpose === "book" ? null : out("fail", "asked not to be called about shifts");
      if (p.until !== null && localParts(start, tz).date >= p.until) return out("pass");
      const hit = p.windows.find((w) => overlapsDailyWindow(start, end, w, tz));
      return hit ? out("fail", `unavailable ${hit.start}–${hit.end}${p.until ? ` until ${p.until}` : ""}`) : out("pass");
    }
  }
}

/** Pure: the same input always gives the same trace (spec §5.2). */
export function evaluate(i: { rules: RuleSet; facts: EvalFacts; now: Date; tz: string; purpose?: Purpose }): DecisionTrace {
  const purpose = i.purpose ?? "dial";
  const caregivers = i.facts.caregivers.map((cg): CaregiverTrace => {
    const outcomes = fixedOutcomes(cg, i.facts, i.tz, purpose);
    for (const rule of applicableRules(i.rules.rules, i.facts.client.id, cg.id)) {
      if (POLICY_TYPES.has(rule.type)) continue;
      const o = checkRule(rule, cg, i.facts, i.now, i.tz, purpose);
      if (o) outcomes.push(o);
    }
    const fails = outcomes.filter((o) => o.result === "fail");
    const approvals = outcomes.filter((o) => o.result === "needs_approval");
    const eligibility: Eligibility = fails.length ? "excluded" : approvals.length ? "needs_approval" : "eligible";
    const reasons = (fails.length ? fails : approvals).map((o) => o.reason ?? o.type);
    return { caregiverId: cg.id, firstName: cg.firstName, eligibility, outcomes, reasons };
  });
  return { rulesVersion: i.rules.version, shiftId: i.facts.shift.id, evaluatedAt: i.now.toISOString(), purpose, caregivers };
}
