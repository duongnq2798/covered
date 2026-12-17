import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine, DEFAULT_ERROR } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { defineTool, ToolRegistry } from "../../src/tools/registry.js";

afterEach(() => vi.useRealTimers());

function rig(toolMs: number, name = "slow", hooks: { throwStart?: boolean; throwTool?: boolean } = {}) {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date() });
  const said: string[] = [];
  const starts: string[] = [];
  const tools: { name: string; ok: boolean }[] = [];
  const errors: unknown[] = [];
  const slow = defineTool({ name, description: "d", roles: ["candidate"], timeoutMs: 5000, input: z.strictObject({}),
    run: () => new Promise((r) => setTimeout(() => r({ ok: true, data: { result: "won" } }), toolMs)) });
  const engine = new ConversationEngine({
    llm: new FakeLlm([{ toolCalls: [{ id: "t1", name, input: {} }] }, { text: ["Done."] }]), system: "s",
    tools: new ToolRegistry([slow]), speaker: { say: (t) => { if (t) said.push(t); } },
    toolContext: { sandboxId: "demo", callId: "c", role: "candidate", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd: () => {} },
    onTurnStart: (text) => { starts.push(text); if (hooks.throwStart) throw new Error("boom"); },
    onToolResult: (t) => { tools.push({ name: t.name, ok: t.ok }); if (hooks.throwTool) throw new Error("boom"); },
    onError: (e) => errors.push(e),
  });
  return { engine, said, starts, tools, errors };
}

describe("engine hooks", () => {
  it("speaks a filler when a tool runs past 1.5 s (commitment 8), and reports start and tool results", async () => {
    vi.useFakeTimers();
    const { engine, said, starts, tools } = rig(2500);
    const done = engine.handleUtterance("yes");
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    expect(starts).toEqual(["yes"]);
    expect(tools).toEqual([{ name: "slow", ok: true }]);
    expect(said).toEqual(["One moment.", "Done."]);
  });

  it("stays quiet for a fast tool", async () => {
    vi.useFakeTimers();
    const { engine, said } = rig(100);
    const done = engine.handleUtterance("yes");
    await vi.advanceTimersByTimeAsync(500);
    await done;
    expect(said).toEqual(["Done."]);
  });

  it("a slow report_callout (3 s coordinator wait) gets exactly one filler before its result", async () => {
    vi.useFakeTimers();
    const { engine, said } = rig(2900, "report_callout");
    const done = engine.handleUtterance("my caregiver is sick");
    await vi.advanceTimersByTimeAsync(3500);
    await done;
    expect(said).toEqual(["One moment.", "Done."]);
  });

  it("a throwing onTurnStart or onToolResult does not break the turn", async () => {
    vi.useFakeTimers();
    const { engine, said, errors } = rig(100, "slow", { throwStart: true, throwTool: true });
    const done = engine.handleUtterance("yes");
    await vi.advanceTimersByTimeAsync(500);
    await done;
    expect(said).toEqual(["Done."]);
    expect(errors).toHaveLength(2);
  });

  it("no filler after a tool error", async () => {
    vi.useFakeTimers();
    const { engine, said } = rig(100, "slow", { throwTool: true });
    const done = engine.handleUtterance("yes");
    await vi.advanceTimersByTimeAsync(5000);
    await done;
    expect(said).not.toContain("One moment.");
  });

  it("no filler after the turn is aborted", async () => {
    vi.useFakeTimers();
    const { engine, said } = rig(2500);
    const done = engine.handleUtterance("yes");
    await vi.advanceTimersByTimeAsync(500);
    engine.interrupt("");
    await vi.advanceTimersByTimeAsync(5000);
    await done;
    expect(said).not.toContain("One moment.");
  });
});

describe("engine onTurnFailed (opt-in, Try it)", () => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date() });
  const make = (steps: ConstructorParameters<typeof FakeLlm>[0], hooks: { onTurnFailed?: () => void; onError?: (e: unknown) => void } = {}) => {
    const events: string[] = [];
    const engine = new ConversationEngine({
      llm: new FakeLlm(steps), system: "s", tools: new ToolRegistry([]), speaker: { say: (t) => { if (t) events.push(`said ${t}`); } },
      toolContext: { sandboxId: "demo", callId: "c", role: "candidate", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd: () => {} },
      onTurn: (t) => events.push(`turn ${t.spoken}`),
      onTurnFailed: hooks.onTurnFailed ? () => { events.push("failed"); hooks.onTurnFailed?.(); } : undefined,
      onError: hooks.onError,
    });
    return { engine, events };
  };

  it("fires once after the fallback line is said and before the turn is recorded", async () => {
    const { engine, events } = make([{ throws: new Error("model unavailable") }], { onTurnFailed: () => {} });
    await engine.handleUtterance("Hello?");
    expect(events).toEqual([`said ${DEFAULT_ERROR}`, "failed", `turn ${DEFAULT_ERROR}`]);
  });

  it("does not fire on a turn that answers, and a phone call without the hook says exactly what it said before", async () => {
    const ok = make([{ text: ["Hi."] }], { onTurnFailed: () => {} });
    await ok.engine.handleUtterance("Hello?");
    expect(ok.events).toEqual(["said Hi.", "turn Hi."]);
    const phone = make([{ throws: new Error("model unavailable") }]);
    await phone.engine.handleUtterance("Hello?");
    expect(phone.events).toEqual([`said ${DEFAULT_ERROR}`, `turn ${DEFAULT_ERROR}`]);
  });

  it("a hook that throws never breaks the call: the error is reported and the turn is still recorded", async () => {
    const errors: unknown[] = [];
    const { engine, events } = make([{ throws: new Error("model unavailable") }], { onTurnFailed: () => { throw new Error("hook"); }, onError: (e) => errors.push(e) });
    await engine.handleUtterance("Hello?");
    expect(events.at(-1)).toBe(`turn ${DEFAULT_ERROR}`);
    expect(errors.map((e) => (e as Error).message)).toEqual(["model unavailable", "hook"]);
  });
});
