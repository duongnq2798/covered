import { z } from "zod";

// Pure module: imports nothing but zod (spec §6.1 layer rule).

export const RULE_TYPES = [
  "approval_mode", "wave_policy", "quiet_hours", "overtime_policy", "credential_required",
  "caregiver_gender", "language_required", "hazard_exclusion", "family_notification", "caregiver_unavailable",
] as const;
export type RuleType = (typeof RULE_TYPES)[number];

export const SCOPES = ["agency", "client", "caregiver"] as const;
export type Scope = (typeof SCOPES)[number];

export const ALLOWED_SCOPES: Record<RuleType, readonly Scope[]> = {
  approval_mode: ["agency"],
  wave_policy: ["agency"],
  quiet_hours: ["agency", "caregiver"],
  overtime_policy: ["agency"],
  credential_required: ["agency", "client"],
  caregiver_gender: ["client"],
  language_required: ["client"],
  hazard_exclusion: ["client"],
  family_notification: ["agency", "client"],
  caregiver_unavailable: ["caregiver"],
};

export const GENDERS = ["female", "male", "nonbinary"] as const;
export type Gender = (typeof GENDERS)[number] | "unspecified";

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time as HH:MM, 24-hour agency local time");
const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date as YYYY-MM-DD");

/** A daily window in agency local time; end before start wraps past midnight (21:00–06:00). */
export const TimeWindow = z.strictObject({ start: HHMM, end: HHMM }).refine((w) => w.start !== w.end, "window start and end must differ");
export type TimeWindowValue = z.infer<typeof TimeWindow>;

export const ApprovalModeParams = z.strictObject({
  mode: z.enum(["auto", "ask_first"]),
  timeoutMinutes: z.number().int().min(1).max(240),
  onTimeout: z.enum(["book", "keep_waiting"]),
});
export const WavePolicyParams = z.strictObject({
  waveSize: z.number().int().min(1).max(10),
  maxWaves: z.number().int().min(1).max(5),
  ringTimeoutSeconds: z.number().int().min(10).max(60),
  escalateAfterMinutes: z.number().int().min(1).max(120),
  urgencyScaling: z.boolean(),
});
export const QuietHoursParams = z.strictObject({ window: TimeWindow, urgentWithinHours: z.number().min(0).max(24) });
export const OvertimePolicyParams = z.strictObject({ weeklyThresholdHours: z.number().min(1).max(80), mode: z.enum(["allow", "ask", "never"]) });
export const CredentialRequiredParams = z.strictObject({ credentials: z.array(z.string().min(1).max(40)).min(1).max(10) });
export const CaregiverGenderParams = z.strictObject({ allowed: z.array(z.enum(GENDERS)).min(1).max(3) });
export const LanguageRequiredParams = z.strictObject({ languages: z.array(z.string().regex(/^[a-z]{2}$/, "ISO 639-1 code")).min(1).max(5) });
export const HazardExclusionParams = z.strictObject({ hazards: z.array(z.string().min(1).max(30)).min(1).max(10) });
export const FamilyNotificationParams = z.strictObject({ enabled: z.boolean(), contactId: z.string().min(1).nullable() });
export const CaregiverUnavailableParams = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("windows"), windows: z.array(TimeWindow).min(1).max(4), until: ISO_DATE.nullable() }),
  z.strictObject({ kind: z.literal("no_calls") }),
]);

export type ApprovalMode = z.infer<typeof ApprovalModeParams>;
export type WavePolicy = z.infer<typeof WavePolicyParams>;

const base = {
  id: z.string().regex(/^[a-z0-9_]{1,64}$/, "lowercase letters, digits and underscores"),
  scope: z.enum(SCOPES),
  subjectId: z.string().min(1).nullable(),
};

export const RuleSchema = z
  .discriminatedUnion("type", [
    z.strictObject({ ...base, type: z.literal("approval_mode"), params: ApprovalModeParams }),
    z.strictObject({ ...base, type: z.literal("wave_policy"), params: WavePolicyParams }),
    z.strictObject({ ...base, type: z.literal("quiet_hours"), params: QuietHoursParams }),
    z.strictObject({ ...base, type: z.literal("overtime_policy"), params: OvertimePolicyParams }),
    z.strictObject({ ...base, type: z.literal("credential_required"), params: CredentialRequiredParams }),
    z.strictObject({ ...base, type: z.literal("caregiver_gender"), params: CaregiverGenderParams }),
    z.strictObject({ ...base, type: z.literal("language_required"), params: LanguageRequiredParams }),
    z.strictObject({ ...base, type: z.literal("hazard_exclusion"), params: HazardExclusionParams }),
    z.strictObject({ ...base, type: z.literal("family_notification"), params: FamilyNotificationParams }),
    z.strictObject({ ...base, type: z.literal("caregiver_unavailable"), params: CaregiverUnavailableParams }),
  ])
  .superRefine((r, ctx) => {
    if (!ALLOWED_SCOPES[r.type].includes(r.scope)) {
      ctx.addIssue({ code: "custom", path: ["scope"], message: `${r.type} cannot have scope ${r.scope}` });
    }
    if ((r.scope === "agency") !== (r.subjectId === null)) {
      ctx.addIssue({ code: "custom", path: ["subjectId"], message: "agency rules have no subjectId; client and caregiver rules need one" });
    }
  });

export type Rule = z.infer<typeof RuleSchema>;
export type RuleOf<T extends RuleType> = Extract<Rule, { type: T }>;
export interface RuleSet {
  version: number;
  rules: Rule[];
}

export function parseRule(raw: unknown): Rule {
  return RuleSchema.parse(raw);
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English", es: "Spanish", vi: "Vietnamese", zh: "Chinese", fr: "French", ar: "Arabic",
  ht: "Haitian Creole", ru: "Russian", pl: "Polish", pt: "Portuguese", tl: "Tagalog", ko: "Korean",
};
export const languageName = (code: string): string => LANGUAGE_NAMES[code] ?? code;

export function joinList(xs: string[], last: "and" | "or" = "and"): string {
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${last} ${xs[xs.length - 1]}`;
}

const possessive = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The rule as one plain sentence for the rules page, history and proposals (spec §3.3). */
export function describeRule(rule: Rule, nameOf: (id: string) => string = (id) => id): string {
  const subject = rule.subjectId ? nameOf(rule.subjectId) : "";
  switch (rule.type) {
    case "approval_mode": {
      const p = rule.params;
      if (p.mode === "auto") return "Book the first eligible caregiver who says yes, without asking the scheduler.";
      return `Ask the scheduler before booking; after ${p.timeoutMinutes} minutes without an answer, ${p.onTimeout === "book" ? "book anyway" : "keep waiting"}.`;
    }
    case "wave_policy": {
      const p = rule.params;
      return `Call ${plural(p.waveSize, "caregiver")} at a time, up to ${plural(p.maxWaves, "round")}, ringing for ${p.ringTimeoutSeconds} seconds; ` +
        `hand over to the scheduler after ${plural(p.escalateAfterMinutes, "minute")}${p.urgencyScaling ? " (sooner when the shift starts soon)" : ""}.`;
    }
    case "quiet_hours": {
      const p = rule.params;
      const who = rule.scope === "agency" ? "caregivers" : subject;
      const unless = p.urgentWithinHours > 0 ? ` unless the shift starts within ${plural(p.urgentWithinHours, "hour")}` : "";
      return `Don't call ${who} between ${p.window.start} and ${p.window.end}${unless}.`;
    }
    case "overtime_policy": {
      const p = rule.params;
      const past = `takes someone past ${p.weeklyThresholdHours} hours a week`;
      if (p.mode === "allow") return `Allow shifts that ${past.replace("takes", "take")}.`;
      if (p.mode === "ask") return `Ask the scheduler before offering a shift that ${past}.`;
      return `Never offer a shift that ${past}.`;
    }
    case "credential_required": {
      const creds = joinList(rule.params.credentials);
      return rule.scope === "agency" ? `Every caregiver needs a valid ${creds}.` : `${possessive(subject)} caregivers need a valid ${creds}.`;
    }
    case "caregiver_gender":
      return `Only send ${joinList(rule.params.allowed, "or")} caregivers to ${subject}.`;
    case "language_required":
      return `${possessive(subject)} caregivers must speak ${joinList(rule.params.languages.map(languageName))}.`;
    case "hazard_exclusion":
      return `Don't send caregivers who list ${joinList(rule.params.hazards, "or")} as an allergy or limit to ${subject}.`;
    case "family_notification": {
      const whose = rule.scope === "agency" ? "each client's" : possessive(subject);
      if (rule.params.enabled) return `Tell ${whose} family who is coming instead.`;
      return rule.scope === "agency" ? "Don't call families about replacements." : `Don't call ${whose} family about replacements.`;
    }
    case "caregiver_unavailable": {
      const p = rule.params;
      if (p.kind === "no_calls") return `Don't call ${subject} about open shifts.`;
      const windows = joinList(p.windows.map((w) => `${w.start} and ${w.end}`), "or");
      return `Don't offer ${subject} shifts between ${windows}${p.until ? ` until ${p.until}` : ""}.`;
    }
  }
}
