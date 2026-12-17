import "dotenv/config";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import { latencyReportRow, latencySummary } from "../src/observability/metrics.js";

const config = loadConfig();
const s = latencySummary(new Repo(openDb(config.DB_PATH)).latencyRows());
const line = latencyReportRow(s, new Date().toISOString(), `${config.LLM_MODEL} (${config.LLM_EFFORT})`);
if (line === null) {
  console.log(`no turns recorded in ${config.DB_PATH}; reports/VOICE_PERFORMANCE.md not changed`);
  process.exit(0);
}
mkdirSync("reports", { recursive: true });
if (!existsSync("reports/VOICE_PERFORMANCE.md")) {
  writeFileSync("reports/VOICE_PERFORMANCE.md", [
    "# Voice performance (measured on real calls)",
    "",
    "Server-side timing from ConversationRelay `prompt` (caller finished speaking, as detected by Twilio) to the first LLM token and to the first `text` frame sent back. Twilio STT/endpointing before `prompt` and TTS after `text` are not included; see Twilio Conversation Relay Insights for those. Only caller turns count: silence checks and wrap-ups are excluded. With fewer than 20 turns, p95 is the maximum.",
    "",
    "| Measured at | Model | Turns | First token p50 ms | p95 | First send p50 ms | p95 |",
    "|---|---|---|---|---|---|---|",
    "",
  ].join("\n"));
}
appendFileSync("reports/VOICE_PERFORMANCE.md", line);
console.log(line);
