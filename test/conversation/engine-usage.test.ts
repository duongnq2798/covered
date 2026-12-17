import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry } from "../../src/tools/registry.js";

describe("engine usage hook", () => {
  it("reports each round's token usage", async () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    const usage: { inputTokens: number; outputTokens: number }[] = [];
    const engine = new ConversationEngine({
      llm: new FakeLlm([{ text: ["Hi."], usage: { inputTokens: 12, outputTokens: 3 } }]), system: "s", tools: new ToolRegistry(calloutTools()),
      speaker: { say: () => {} }, onUsage: (u) => usage.push(u),
      toolContext: { sandboxId: "demo", callId: "c", role: "callout", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd: () => {} },
    });
    await engine.handleUtterance("hello");
    expect(usage).toEqual([{ inputTokens: 12, outputTokens: 3 }]);
  });

  it("keeps the turn going when the metering hook throws", async () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    const said: string[] = [];
    const errors: unknown[] = [];
    const engine = new ConversationEngine({
      llm: new FakeLlm([{ text: ["Hi."], usage: { inputTokens: 1, outputTokens: 1 } }]), system: "s", tools: new ToolRegistry(calloutTools()),
      speaker: { say: (t) => { said.push(t); } }, onUsage: () => { throw new Error("meter down"); }, onError: (e) => errors.push(e),
      toolContext: { sandboxId: "demo", callId: "c", role: "callout", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd: () => {} },
    });
    await engine.handleUtterance("hello");
    expect(said.join("")).toContain("Hi.");
    expect(errors).toHaveLength(1);
  });
});
