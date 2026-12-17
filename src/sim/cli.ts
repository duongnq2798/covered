import "dotenv/config";
import { createInterface } from "node:readline";
import Anthropic from "@anthropic-ai/sdk";
import { seedSandbox } from "../../db/seed.js";
import { makeEngineFactory } from "../app/callout-engine.js";
import { loadConfig } from "../config.js";
import { openDb } from "../domain/db.js";
import { Repo } from "../domain/repo.js";
import { AnthropicAdapter } from "../llm/anthropic.js";
import { parseSimCommand } from "./commands.js";

const config = loadConfig();
const db = openDb(":memory:");
seedSandbox(db, { sandboxId: "demo", now: new Date() });
const repo = new Repo(db);
// Same as main.ts: the zero-arg client resolves ANTHROPIC_API_KEY, an `ant auth login` profile, or other SDK
// credentials. With none, the SDK's own error surfaces on the first turn. The key is never printed.
const llm = new AnthropicAdapter(new Anthropic(), {
  model: config.LLM_MODEL, effort: config.LLM_EFFORT, maxTokens: 2048, fallbacks: config.LLM_FALLBACKS,
});
const log = { info: () => {}, warn: (o: object, m?: string) => console.error("[warn]", m, o), error: (o: object, m?: string) => console.error("[error]", m, o) };

const callSid = "CAsim";
const callId = repo.createCall({ sandboxId: "demo", callSid, role: "callout", direction: "inbound", personId: "cg_lan", from: "sim", to: "sim", now: new Date() });
let spokenSoFar = "";
let ended: string | null = null;
const speaker = {
  say(token: string, last: boolean) {
    spokenSoFar += token;
    process.stdout.write(token);
    if (last) process.stdout.write("\n");
  },
};

const engine = await makeEngineFactory({ repo, config, llm, log })(
  { type: "setup", sessionId: "sim", callSid, customParameters: { callId } },
  speaker,
  (reason) => { ended = reason; },
  { closeWith: () => {}, callSid },
);
if (!engine) throw new Error("could not create engine");

console.log(`\nagent> ${engine.greeting}`);
console.log("(type to speak; typing while the agent talks = barge-in; /silence /dtmf N /state /quit)\n");

const printLatency = () => {
  const t = repo.lastTurn(callId);
  if (t?.tFirstSend) console.log(`  [first token ${t.tFirstSend - t.tPrompt} ms, turn ${t.tDone - t.tPrompt} ms, tools ${JSON.stringify(t.toolMs)}${t.interrupted ? ", interrupted" : ""}]`);
  if (ended) {
    console.log(`  [call ended by agent: ${ended}]`);
    process.exit(0);
  }
};

const run = (text: string, synthetic = false) => {
  if (engine.busy) engine.interrupt(spokenSoFar);
  spokenSoFar = "";
  process.stdout.write("agent> ");
  void engine.handleUtterance(text, { synthetic }).then(printLatency);
};

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const cmd = parseSimCommand(line);
  switch (cmd.kind) {
    case "say": run(cmd.text); break;
    case "silence": run("[the caller has been silent for a while: briefly check they are still there]", true); break;
    case "dtmf": run(`[caller pressed ${cmd.digit}]`); break;
    case "state":
      console.log(db.prepare("SELECT id, status, assignee_id FROM shifts WHERE id LIKE 'sh_lan_%'").all());
      console.log(db.prepare("SELECT id, shift_id, status, followup_preference FROM campaigns").all());
      break;
    case "quit": process.exit(0);
    case "empty": break;
  }
});
