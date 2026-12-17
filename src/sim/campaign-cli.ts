import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_PERSONA_MODEL, loadConfig } from "../config.js";
import { AnthropicAdapter } from "../llm/anthropic.js";
import { runCampaignSim } from "./campaign-sim.js";
import type { PersonaGoal } from "./persona.js";
import { formatSimRun } from "./sim-report.js";

// npm run sim:campaign            — the demo story with scripted personas (no keys, no network)
// npm run sim:campaign -- --llm   — same goals, persona words from a lightweight model (uses your Anthropic credentials)
const config = loadConfig();
const useLlm = process.argv.includes("--llm");
const now = new Date();
const goals: Record<string, PersonaGoal> = {
  cg_grace: { kind: "decline", reason: "I can't do mornings now", availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: null } },
  cg_minh: { kind: "accept" },
  cg_rosa: { kind: "accept" },
};
const personaLlm = useLlm
  ? new AnthropicAdapter(new Anthropic(), { model: config.PERSONA_MODEL ?? DEFAULT_PERSONA_MODEL, effort: "low", maxTokens: 256, fallbacks: false })
  : undefined;

const r = await runCampaignSim({
  now, tz: config.AGENCY_TZ, agencyName: config.AGENCY_NAME, goals, personaLlm, followupPreference: "callback",
  ringMs: { cg_grace: 2000, cg_minh: 6000, cg_rosa: 9000 },
});
console.log(formatSimRun(r, config.AGENCY_TZ));
r.db.close();
