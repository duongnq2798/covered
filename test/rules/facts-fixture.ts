import type { CaregiverFacts, EvalFacts } from "../../src/rules/facts.js";

export const TZ = "America/New_York";
/** 05:02 in New York on Thursday 10 Dec 2026; the shift is 08:00–12:00 local. */
export const NOW = new Date("2026-12-10T10:02:00Z");

export function caregiver(over: Partial<CaregiverFacts> & { id: string }): CaregiverFacts {
  return {
    firstName: over.id.replace(/^cg_/, "").replace(/^./, (c) => c.toUpperCase()),
    active: true, callsOptIn: true, gender: "female", languages: ["en"], allergies: [], skills: ["personal_care"],
    lat: 42.66, lng: -73.77, weeklyHoursScheduled: 20, credentials: [{ name: "CPR", validUntil: "2027-06-30" }],
    busy: [], visitsWithClient: 0, offersThisWeek: 0,
    ...over,
  };
}

export function facts(caregivers: CaregiverFacts[], shift: Partial<EvalFacts["shift"]> = {}): EvalFacts {
  return {
    shift: { id: "sh_1", clientId: "cl_alvarez", startAt: "2026-12-10T13:00:00.000Z", endAt: "2026-12-10T17:00:00.000Z", calloutCaregiverId: "cg_lan", ...shift },
    client: { id: "cl_alvarez", displayName: "Mrs. Alvarez", lat: 42.655, lng: -73.76, language: "en-US", requiredSkills: ["personal_care"] },
    caregivers,
  };
}
