import "dotenv/config";
import { writeFileSync, mkdirSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { seedSandbox } from "../db/seed.js";
import { buildCalloutContext, calloutGreeting } from "../src/conversation/context.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import { AnthropicAdapter } from "../src/llm/anthropic.js";
import { calloutSystemPrompt } from "../src/llm/prompts/callout.js";
import type { ConversationItem } from "../src/llm/types.js";
import { fmtMs, p95Label, percentile } from "../src/observability/metrics.js";
import { calloutTools } from "../src/tools/callout.js";
import { ToolRegistry } from "../src/tools/registry.js";

const models = (process.argv[2] ?? "claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5").split(",");
const runs = Number(process.argv[3] ?? 5);
const agency = "Northfield Home Care";
const tz = "America/New_York";

const db = openDb(":memory:");
const now = new Date();
seedSandbox(db, { sandboxId: "demo", now });
const repo = new Repo(db);
const lan = repo.getPerson("cg_lan");
const items: ConversationItem[] = [
  { kind: "user", text: buildCalloutContext({ agencyName: agency, now, tz, caller: lan, shifts: repo.upcomingShifts("cg_lan", now, 36) }) },
  { kind: "assistant", spoken: calloutGreeting(agency, lan), toolCalls: [] },
  { kind: "user", text: "Hi, yeah, I'm really sick, I can't make it in this morning." },
];
const tools = new ToolRegistry(calloutTools()).definitionsFor("callout");
const client = new Anthropic();
const rows: string[] = [];

for (const model of models) {
  const adapter = new AnthropicAdapter(client, { model, effort: "low", maxTokens: 2048, fallbacks: false });
  const ttft: number[] = [];
  const total: number[] = [];
  let premature = 0;
  let sample = "";
  for (let i = 0; i < runs; i++) {
    const t0 = Date.now();
    let first: number | null = null;
    let spoken = "";
    for await (const ev of adapter.streamTurn({ system: calloutSystemPrompt(agency), tools, items, signal: new AbortController().signal })) {
      if (ev.type === "text" && ev.delta) {
        first ??= Date.now() - t0;
        spoken += ev.delta;
      }
      if (ev.type === "done" && ev.assistant.toolCalls.some((c) => c.name === "report_callout")) premature++;
    }
    total.push(Date.now() - t0);
    if (first !== null) ttft.push(first);
    sample = spoken;
  }
  rows.push(`| ${model} | ${fmtMs(percentile(ttft, 50))} | ${fmtMs(percentile(ttft, 95))} | ${fmtMs(percentile(total, 50))} | ${premature}/${runs} | ${sample.replace(/\|/g, "/").slice(0, 120)} |`);
  console.log(rows.at(-1));
}

mkdirSync("reports", { recursive: true });
writeFileSync("reports/LLM_BENCHMARK.md", [
  "# LLM benchmark — call-out first turn",
  "",
  `Measured ${new Date().toISOString()} from this machine (network location affects numbers; re-run from the deployment region).`,
  `Runs per model: ${runs}. Effort: low. Premature = called report_callout before the caller confirmed (must be 0).`,
  "",
  `| Model | TTFT p50 ms | TTFT ${p95Label(runs)} ms | Full turn p50 ms | Premature tool calls | Sample reply |`,
  "|---|---|---|---|---|---|",
  ...rows,
  "",
].join("\n"));
console.log("Wrote reports/LLM_BENCHMARK.md");
