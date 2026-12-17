import { DEMO_RUN_ID, normalizeRunIds, type RecordedRun } from "../shared/recorded-run.js";
import { runCampaignSim, type SimOptions } from "./campaign-sim.js";

/**
 * The landing's story (spec §3.0): Lan calls out at 5:02 a.m.; Rosa answers first and says no, Grace's voicemail
 * picks up, Minh says yes. Goals and ring times are SIM inputs (ruling W8); everything else is the engine's output.
 */
export const DEMO_RUN_INPUT: SimOptions = {
  now: new Date("2026-12-10T10:02:00Z"),
  tz: "America/New_York",
  followupPreference: "callback",
  turnMs: 3500,
  goals: {
    cg_rosa: { kind: "decline", reason: "I can't do mornings now", availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: "2027-03-01" } },
    cg_grace: { kind: "voicemail" },
    cg_minh: { kind: "accept" },
  },
  ringMs: { cg_rosa: 7000, cg_minh: 11000, cg_grace: 15000 },
};

export async function recordDemoRun(): Promise<RecordedRun> {
  const r = await runCampaignSim(DEMO_RUN_INPUT);
  r.db.close();
  return {
    format: 1,
    source: "sim",
    label: "Simulated run: the caregivers are scripted AI personas and no phone rang.",
    recordedWith: "npm run web:record-run (the engine's runCampaignSim with scripted personas and a fake dialer)",
    tz: DEMO_RUN_INPUT.tz ?? "America/New_York",
    campaignId: DEMO_RUN_ID,
    events: normalizeRunIds(r.events),
  };
}

export function serializeRun(run: RecordedRun): string {
  return `${JSON.stringify(run, null, 2)}\n`;
}
