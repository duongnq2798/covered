import { writeFileSync } from "node:fs";
import { foldEvents } from "../src/shared/board-reducer.js";
import { recordDemoRun, serializeRun } from "../src/sim/demo-run.js";

// npm run web:record-run — regenerates web/src/runs/demo-run.json from the engine's SIM (no network, no keys).
const run = await recordDemoRun();
writeFileSync(new URL("../web/src/runs/demo-run.json", import.meta.url), serializeRun(run));
const board = foldEvents(run.events);
console.log(`demo run: ${run.events.length} events, ${board.status}, filled in ${Math.round((board.receipt?.timeToFillMs ?? 0) / 1000)} s (simulated)`);
