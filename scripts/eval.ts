import "dotenv/config";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/domain/db.js";
import { formatSuite, runSuite } from "../src/eval/runner.js";
import { selectScenarios } from "../src/eval/scenarios/index.js";

// npm run eval [-- --tag rules]   — every scenario in SIM with scripted personas; no network, no keys, no spend.
// Exit code 1 on any failure, and when no SIM scenario ran (for example a tag that matches nothing).
const config = loadConfig();
const tagAt = process.argv.indexOf("--tag");
const tag = tagAt >= 0 ? process.argv[tagAt + 1] : undefined;
if (tagAt >= 0 && !tag) { console.error("--tag needs a value, for example: npm run eval -- --tag rules"); process.exit(1); }
const db = openDb(config.DB_PATH);
const suite = await runSuite(selectScenarios(tag), { db });

console.log(formatSuite(suite, tag));
if (suite.total > 0) console.log(`Stored as ${suite.runId} in test_runs (${config.DB_PATH}).`);
process.exit(suite.exitCode);
