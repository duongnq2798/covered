import { SEED_CAREGIVERS, seedSandbox } from "../db/seed.js";
import { systemClock, type Clock } from "../src/coordination/clock.js";
import type { Db } from "../src/domain/db.js";
import type { Rule } from "../src/rules/catalog.js";
import { DEMO_RUN_INPUT } from "../src/sim/demo-run.js";
import { runCampaignSim } from "../src/sim/campaign-sim.js";
import type { PersonaGoal } from "../src/sim/persona.js";

/** The one sandbox the world seeds: the e2e server's DEMO_SANDBOX_ID must name it, or every per-campaign route answers 404. */
export const E2E_SANDBOX_ID = "demo";

/** The campaigns the quality gates look at, by what each one shows. */
export interface E2eWorld {
  /** The landing's story: Minh covers Mrs. Alvarez (FILLED, receipt). */
  filled: string;
  /** Nobody can be called under the rules (ESCALATED). */
  escalated: string;
  /** Held for approval; booked by the pointer-hold test. */
  holdPointer: string;
  /** Held for approval; booked by the Enter test. */
  holdEnter: string;
  /** Held for approval and never booked: axe and screenshots read it. */
  holdStays: string;
}

// Same ids as the seed's own rules (an upsert replaces them: a second rule with another id would coexist and win by row order).
const ASK_FIRST: Rule = {
  id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode",
  // 240 minutes: the hold outlives any test run, so nothing changes under a screenshot.
  params: { mode: "ask_first", timeoutMinutes: 240, onTimeout: "keep_waiting" },
};
/** The escalation deadline keeps running during a hold: the seed's 8 minutes would turn every hold into an escalation mid-run (P16). */
const LONG_WAVES: Rule = {
  id: "r_waves", scope: "agency", subjectId: null, type: "wave_policy",
  params: { waveSize: 3, maxWaves: 2, ringTimeoutSeconds: 25, escalateAfterMinutes: 120, urgencyScaling: false },
};
const EVERYONE_SAYS_YES = Object.fromEntries(SEED_CAREGIVERS.map(([id]) => [id, { kind: "accept" } satisfies PersonaGoal]));

/** Runs five SIM campaigns into `db` (seeded here). No network: fake dialer, scripted personas. */
export async function buildE2eWorld(db: Db): Promise<E2eWorld> {
  const tz = DEMO_RUN_INPUT.tz;
  seedSandbox(db, { sandboxId: E2E_SANDBOX_ID, now: DEMO_RUN_INPUT.now });
  const filled = (await runCampaignSim({ ...DEMO_RUN_INPUT, db })).campaignId;
  const at = (minutes: number) => new Date(DEMO_RUN_INPUT.now.getTime() + minutes * 60_000);
  const escalated = (await runCampaignSim({ now: at(2), tz, db, shiftId: "sh_lan_2", calloutCaregiverId: "cg_lan", goals: {}, maxMinutes: 1 })).campaignId;
  const held = async (minutes: number, shiftId: string, caller: string) =>
    (await runCampaignSim({ now: at(minutes), tz, db, shiftId, calloutCaregiverId: caller, goals: EVERYONE_SAYS_YES, rules: [ASK_FIRST, LONG_WAVES], maxMinutes: 1, turnMs: 2000 })).campaignId;
  return {
    filled,
    escalated,
    holdPointer: await held(88, "sh_chloe_rossi", "cg_chloe"),
    holdEnter: await held(90, "sh_haddad_1", "cg_fatima"),
    holdStays: await held(92, "sh_kowalski_1", "cg_gabriel"),
  };
}

/** Wall-clock time, shifted so it starts one second after the last recorded event: live events never land before SIM ones. */
export function continuingClock(lastEventAt: string, wall: Clock = systemClock, wallNow = () => Date.now()): Clock {
  const offset = Date.parse(lastEventAt) + 1000 - wallNow();
  return {
    now: () => new Date(wallNow() + offset),
    setTimer: (at, fn) => wall.setTimer(new Date(at.getTime() - offset), fn),
  };
}
