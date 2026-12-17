import type { Gender } from "./catalog.js";

// Everything evaluate() and rank() may look at, as plain JSON (times are ISO strings) so a campaign can store the
// exact snapshot it ran on and replay it later (ruling R9).

export interface CredentialFact {
  name: string;
  /** Last valid day, YYYY-MM-DD. */
  validUntil: string;
}

export interface BusyFact {
  shiftId: string;
  startAt: string;
  endAt: string;
}

export interface CaregiverFacts {
  id: string;
  firstName: string;
  active: boolean;
  callsOptIn: boolean;
  /** A recorded consent to AI calls (spec §2.7, TCPA). false blocks dialing; undefined (hand-built facts) counts as recorded. */
  callConsent?: boolean;
  gender: Gender;
  /** ISO 639-1 codes. */
  languages: string[];
  allergies: string[];
  skills: string[];
  lat: number;
  lng: number;
  weeklyHoursScheduled: number;
  credentials: CredentialFact[];
  /** This caregiver's own shifts that overlap the shift being filled. */
  busy: BusyFact[];
  /** Past shifts with this client (continuity). */
  visitsWithClient: number;
  /** Offers this ISO week (fairness ledger). */
  offersThisWeek: number;
}

export interface ClientFacts {
  id: string;
  displayName: string;
  lat: number;
  lng: number;
  /** BCP 47, e.g. "en-US"; the primary subtag is compared with caregiver languages. */
  language: string;
  requiredSkills: string[];
}

export interface ShiftFacts {
  id: string;
  clientId: string;
  startAt: string;
  endAt: string;
  calloutCaregiverId: string | null;
}

export interface EvalFacts {
  shift: ShiftFacts;
  client: ClientFacts;
  caregivers: CaregiverFacts[];
}
