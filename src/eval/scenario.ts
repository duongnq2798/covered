import type { CampaignStatus } from "../domain/types.js";
import type { LaneState } from "../shared/board-reducer.js";
import type { EscalationReason, FollowupKind } from "../shared/events.js";
import type { SimOptions, SimResult } from "../sim/campaign-sim.js";

/** What a scenario expects of the database and the Board when the run settles (spec §9.2). */
export interface Expectation {
  status: CampaignStatus;
  /** First name of the booked caregiver, or null for "nobody". */
  filledBy?: string | null;
  /** Final lane state by first name (only the lanes listed are checked). */
  lanes?: Record<string, LaneState>;
  escalation?: EscalationReason | null;
  proposals?: number;
  partialOffers?: number;
  optedOut?: string[];
  followups?: FollowupKind[];
  /** Database state (spec §9.2: "assertions on DB state"): caregivers.calls_opt_in by caregiver id (true = opted in). */
  callsOptIn?: Record<string, boolean>;
  /** Rule ids that must exist in the agency's current rule set (e.g. the rule an opt-out writes). */
  rules?: string[];
  /** Caregiver ids that must never be dialed. */
  neverDialed?: string[];
  /** Extra checks; return failure messages. */
  check?: (r: SimResult) => string[];
}

export type Scenario =
  | { id: string; title: string; tags: string[]; kind: "sim"; setup: Omit<SimOptions, "now" | "db"> & { now?: string }; expect: Expectation }
  /** Listed in every report but only checkable with a real model or the voice relay (Plan 2b). */
  | { id: string; title: string; tags: string[]; kind: "needs_model"; needs: string }
  /** Runs through the real server, the relay socket and Twilio's webhooks, all offline (fake REST, scripted model). Returns failures; none is a pass. */
  | { id: string; title: string; tags: string[]; kind: "relay"; run: () => Promise<string[]> };

export const defineScenario = (s: Scenario): Scenario => s;
