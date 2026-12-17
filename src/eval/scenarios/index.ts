import { CAMPAIGN_SCENARIOS } from "./campaign.js";
import { NEEDS_MODEL_SCENARIOS } from "./needs-model.js";
import { RELAY_SCENARIOS } from "./relay.js";
import type { Scenario } from "../scenario.js";

export const ALL_SCENARIOS: Scenario[] = [...CAMPAIGN_SCENARIOS, ...RELAY_SCENARIOS, ...NEEDS_MODEL_SCENARIOS];

/**
 * `--tag` narrows the SIM scenarios only. The scenarios that need a real model are always listed (as NOT RUN), so the
 * not-run count stays the same whatever tag is asked for.
 */
export function selectScenarios(tag?: string): Scenario[] {
  return tag ? [...CAMPAIGN_SCENARIOS.filter((s) => s.tags.includes(tag)), ...RELAY_SCENARIOS.filter((s) => s.tags.includes(tag)), ...NEEDS_MODEL_SCENARIOS] : ALL_SCENARIOS;
}
