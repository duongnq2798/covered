import type { Rule } from "../../src/rules/catalog.js";

/** One valid rule of every catalog type, as an agency would write them. */
export const EXAMPLE_RULES: Rule[] = [
  { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "auto", timeoutMinutes: 10, onTimeout: "keep_waiting" } },
  { id: "r_waves", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 3, maxWaves: 2, ringTimeoutSeconds: 25, escalateAfterMinutes: 8, urgencyScaling: true } },
  { id: "r_quiet", scope: "agency", subjectId: null, type: "quiet_hours", params: { window: { start: "21:00", end: "06:00" }, urgentWithinHours: 4 } },
  { id: "r_overtime", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode: "ask" } },
  { id: "r_cpr", scope: "agency", subjectId: null, type: "credential_required", params: { credentials: ["CPR"] } },
  { id: "r_okafor_gender", scope: "client", subjectId: "cl_okafor", type: "caregiver_gender", params: { allowed: ["male"] } },
  { id: "r_chen_lang", scope: "client", subjectId: "cl_chen", type: "language_required", params: { languages: ["zh"] } },
  { id: "r_alvarez_dog", scope: "client", subjectId: "cl_alvarez", type: "hazard_exclusion", params: { hazards: ["dog"] } },
  { id: "r_alvarez_family", scope: "client", subjectId: "cl_alvarez", type: "family_notification", params: { enabled: true, contactId: "ct_sofia" } },
  { id: "r_rosa_mornings", scope: "caregiver", subjectId: "cg_rosa", type: "caregiver_unavailable", params: { kind: "windows", windows: [{ start: "06:00", end: "12:00" }], until: "2027-03-01" } },
];

export const NAMES: Record<string, string> = {
  cl_okafor: "Mr. Okafor", cl_chen: "Mrs. Chen", cl_alvarez: "Mrs. Alvarez", cg_rosa: "Rosa",
};
export const nameOf = (id: string) => NAMES[id] ?? id;
