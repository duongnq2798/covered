import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine, DEFAULT_ERROR, DEFAULT_REFUSAL, type Speaker } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import type { TurnRecord } from "../../src/domain/types.js";
import { FakeLlm, type FakeStep } from "../../src/llm/fake.js";
import type { LlmAdapter, LlmEvent } from "../../src/llm/types.js";
import { calloutTools } from "../../src/tools/callout.js";
import { defineTool, ToolRegistry, type ToolContext } from "../../src/tools/registry.js";
import { z } from "zod";

const NOW = new Date("2026-12-10T10:02:00Z");
let ctx: ToolContext;
let sent: { token: string; last: boolean }[];
let turns: TurnRecord[];
const speaker: Speaker = { say: (token, last) => sent.push({ token, last }) };

beforeEach(() => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  ctx = { sandboxId: "demo", callId: "call_x", role: "callout", personId: "cg_lan", now: () => NOW, repo: new Repo(db), requestEnd: () => {} };
  sent = [];
  turns = [];
});

function engineWith(steps: FakeStep[]) {
  const llm = new FakeLlm(steps);
  const engine = new ConversationEngine({
    llm, system: "sys", tools: new ToolRegistry(calloutTools()), toolContext: ctx, speaker,
    onTurn: (t) => turns.push(t),
  });
  engine.seed([{ kind: "user", text: "[context]" }, { kind: "assistant", spoken: "Hi Lan", toolCalls: [] }]);
  return { engine, llm };
}

describe("ConversationEngine", () => {
  it("streams tokens and closes the utterance with last=true", async () => {
    const { engine } = engineWith([{ text: ["Sorry ", "to hear."] }]);
    await engine.handleUtterance("I'm sick");
    expect(sent).toEqual([{ token: "Sorry ", last: false }, { token: "to hear.", last: false }, { token: "", last: true }]);
    expect(engine.items.at(-1)).toMatchObject({ kind: "assistant", spoken: "Sorry to hear." });
    expect(turns[0]).toMatchObject({ userText: "I'm sick", spoken: "Sorry to hear.", interrupted: false });
    expect(turns[0]?.tFirstSend).not.toBeNull();
  });

  it("runs tools, feeds results back, and speaks the follow-up", async () => {
    const { engine, llm } = engineWith([
      { text: ["One sec."], toolCalls: [{ id: "tu_1", name: "report_callout", input: { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } }] },
      { text: ["Logged."] },
    ]);
    await engine.handleUtterance("yes");
    expect(llm.requests[1]?.at(-1)).toMatchObject({ kind: "tool_results", results: [{ toolCallId: "tu_1", isError: false }] });
    expect(sent.map((s) => s.token).join("")).toBe("One sec.Logged.");
    expect(sent.filter((s) => s.last)).toHaveLength(2);
    expect(turns[0]?.toolMs).toHaveProperty("report_callout");
  });

  it("stops on barge-in, keeps what was said, and tells the model what was heard", async () => {
    const { engine, llm } = engineWith([{ text: ["Okay ", "so your ", "shift ", "is ", "at seven"], delayMs: 15 }, { text: ["Got it."] }]);
    const p = engine.handleUtterance("I'm sick");
    await new Promise((r) => setTimeout(r, 25));
    engine.interrupt("Okay");
    await p;
    expect(turns[0]?.interrupted).toBe(true);
    await engine.handleUtterance("the afternoon one");
    const req = llm.requests[1]!;
    expect(req.at(-2)).toEqual({ kind: "user", text: "the afternoon one" });
    expect(req.at(-1)).toMatchObject({ kind: "operator", text: expect.stringContaining('"Okay"') });
  });

  it("handles an interrupt when no turn is running (talking over the greeting)", async () => {
    const { engine, llm } = engineWith([{ text: ["Sure."] }]);
    expect(() => engine.interrupt("Hi La")).not.toThrow();
    await engine.handleUtterance("I can't make my shift");
    expect(llm.requests[0]?.at(-1)).toMatchObject({ kind: "operator", text: expect.stringContaining("Hi La") });
  });

  it("speaks the error line when the LLM fails, and records it in history and the transcript", async () => {
    const { engine } = engineWith([{ throws: new Error("503") }]);
    await engine.handleUtterance("hello");
    expect(sent.at(-1)?.last).toBe(true);
    expect(sent.map((s) => s.token).join("")).toBe(DEFAULT_ERROR);
    expect(engine.items.at(-1)).toEqual({ kind: "assistant", spoken: DEFAULT_ERROR, toolCalls: [] });
    expect(turns[0]?.spoken).toBe(DEFAULT_ERROR);
  });

  it("speaks the refusal line on a refusal stop, and records it", async () => {
    const { engine } = engineWith([{ text: [], stopReason: "refusal" }]);
    await engine.handleUtterance("something odd");
    expect(sent.map((s) => s.token).join("")).toBe(DEFAULT_REFUSAL);
    expect(engine.items.at(-1)).toEqual({ kind: "assistant", spoken: DEFAULT_REFUSAL, toolCalls: [] });
    expect(turns[0]?.spoken).toBe(DEFAULT_REFUSAL);
  });

  it("fallback lines promise no note or follow-up that is never made", () => {
    for (const line of [DEFAULT_ERROR, DEFAULT_REFUSAL]) expect(line).not.toMatch(/note|I'll|I will|flag/i);
  });

  it("speaks and records the error line when the tool-round limit is reached", async () => {
    const lateCall = (id: string) => ({ id, name: "log_late_arrival", input: { shift_id: "sh_nope", eta_minutes: 10 } });
    const llm = new FakeLlm([1, 2, 3, 4].map((n) => ({ text: [], toolCalls: [lateCall(`tu_${n}`)] })));
    const engine = new ConversationEngine({
      llm, system: "s", tools: new ToolRegistry(calloutTools()), toolContext: ctx, speaker, onTurn: (t) => turns.push(t), maxToolRounds: 4,
    });
    await engine.handleUtterance("late");
    expect(llm.requests).toHaveLength(4);
    expect(engine.items.at(-2)).toMatchObject({ kind: "tool_results", results: [{ toolCallId: "tu_4" }] });
    expect(engine.items.at(-1)).toEqual({ kind: "assistant", spoken: DEFAULT_ERROR, toolCalls: [] });
    expect(turns[0]?.spoken).toBe(DEFAULT_ERROR);
  });

  it("treats a max_tokens stop like a refusal: no tools run, honest line spoken and recorded", async () => {
    const { engine } = engineWith([{ text: ["Let me "], stopReason: "max_tokens", toolCalls: [call] }]);
    await engine.handleUtterance("I'm sick");
    expect(engine.items.at(-3)).toMatchObject({ kind: "assistant", toolCalls: [{ id: "tu_x" }] });
    expect(engine.items.at(-2)).toEqual({ kind: "tool_results", results: [notExecuted] });
    expect(engine.items.at(-1)).toEqual({ kind: "assistant", spoken: DEFAULT_ERROR, toolCalls: [] });
    expect(sent.map((s) => s.token).join("")).toBe(`Let me ${DEFAULT_ERROR}`);
    expect(turns[0]?.spoken).toBe(`Let me ${DEFAULT_ERROR}`);
    expect(turns[0]?.toolMs).toEqual({});
  });

  it("never speaks text that arrives after an interrupt", async () => {
    let engine!: ConversationEngine;
    const llm: LlmAdapter = {
      async *streamTurn(): AsyncIterable<LlmEvent> {
        yield { type: "text", delta: "Okay. " };
        engine.interrupt("Okay.");
        yield { type: "text", delta: "BUFFERED" };
        yield { type: "done", assistant: { kind: "assistant", spoken: "Okay. BUFFERED", toolCalls: [] }, stopReason: "end_turn" };
      },
    };
    engine = new ConversationEngine({ llm, system: "s", tools: new ToolRegistry(calloutTools()), toolContext: ctx, speaker, onTurn: (t) => turns.push(t) });
    await engine.handleUtterance("hi");
    expect(sent.map((s) => s.token).join("")).toBe("Okay. ");
    expect(engine.items.at(-1)).toEqual({ kind: "assistant", spoken: "Okay. ", toolCalls: [] });
    expect(turns[0]).toMatchObject({ interrupted: true, spoken: "Okay. " });
  });

  it("measures latency from arrival for a queued utterance and tags synthetic turns", async () => {
    const { engine } = engineWith([{ text: ["A"], delayMs: 30 }, { text: ["B"] }]);
    const p1 = engine.handleUtterance("one");
    const arrival = Date.now();
    const p2 = engine.handleUtterance("[the caller has been silent]", { synthetic: true });
    await Promise.all([p1, p2]);
    expect(turns[0]?.synthetic).toBe(false);
    expect(turns[1]?.synthetic).toBe(true);
    expect(turns[1]!.tPrompt).toBeLessThanOrEqual(arrival + 5);
    expect(turns[1]!.tPrompt).toBeLessThan(turns[0]!.tDone);
  });

  it("exposes the greeting it was configured with", () => {
    const engine = new ConversationEngine({ llm: new FakeLlm([]), system: "s", tools: new ToolRegistry(calloutTools()), toolContext: ctx, speaker, greeting: "Hi Lan" });
    expect(engine.greeting).toBe("Hi Lan");
  });

  it("does not call the LLM again after end_call", async () => {
    const { engine, llm } = engineWith([
      { text: ["Bye Lan."], toolCalls: [{ id: "t1", name: "end_call", input: { outcome: "done" } }] },
      { text: ["SHOULD NOT RUN"] },
    ]);
    await engine.handleUtterance("thanks");
    expect(llm.requests).toHaveLength(1);
    expect(sent.map((s) => s.token).join("")).toBe("Bye Lan.");
  });

  it("serialises overlapping utterances", async () => {
    const { engine, llm } = engineWith([{ text: ["A"], delayMs: 10 }, { text: ["B"] }]);
    await Promise.all([engine.handleUtterance("one"), engine.handleUtterance("two")]);
    expect(llm.requests).toHaveLength(2);
    expect(sent.map((s) => s.token).join("")).toBe("AB");
  });

  const call = { id: "tu_x", name: "report_callout", input: { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } };
  const notExecuted = { toolCallId: "tu_x", isError: true, content: JSON.stringify({ ok: false, error: "not_executed", say: "", retryable: false }) };

  it("answers tool calls with not_executed on a refusal stop", async () => {
    const { engine, llm } = engineWith([{ text: [], stopReason: "refusal", toolCalls: [call] }, { text: ["ok"] }]);
    await engine.handleUtterance("odd");
    expect(engine.items.at(-2)).toEqual({ kind: "tool_results", results: [notExecuted] });
    expect(engine.items.at(-1)).toEqual({ kind: "assistant", spoken: DEFAULT_REFUSAL, toolCalls: [] });
    await engine.handleUtterance("again");
    const req = llm.requests[1]!;
    const idx = req.findIndex((i) => i.kind === "tool_results");
    expect(req[idx - 1]).toMatchObject({ kind: "assistant" });
  });

  it("answers tool calls when tool execution rejects, and recovers next turn", async () => {
    const tools = { definitionsFor: () => [], execute: async () => { throw new Error("db down"); } } as unknown as ToolRegistry;
    const llm = new FakeLlm([{ text: ["Hold on."], toolCalls: [call] }, { text: ["Back."] }]);
    const errors: unknown[] = [];
    const engine = new ConversationEngine({ llm, system: "s", tools, toolContext: ctx, speaker, onError: (e) => errors.push(e) });
    await engine.handleUtterance("go");
    expect(sent.map((s) => s.token).join("")).toMatch(/trouble/i);
    expect(engine.items.at(-2)).toEqual({ kind: "tool_results", results: [notExecuted] });
    expect(engine.items.at(-1)).toEqual({ kind: "assistant", spoken: DEFAULT_ERROR, toolCalls: [] });
    expect(errors).toHaveLength(1);
    await engine.handleUtterance("hello?");
    const req = llm.requests[1]!;
    expect(req.findIndex((i) => i.kind === "tool_results")).toBe(req.findIndex((i) => i.kind === "assistant" && i.toolCalls.length > 0) + 1);
  });

  it("keeps partial speech and closes the utterance when the stream fails mid-way", async () => {
    const { engine } = engineWith([{ text: ["Well "], throwsAfterText: new Error("boom") }]);
    await engine.handleUtterance("hi");
    const toks = sent.map((s) => s.token).join("");
    expect(toks).toMatch(/^Well /);
    expect(toks).toMatch(/trouble/i);
    expect(sent[1]).toEqual({ token: "", last: true });
    expect(engine.items.find((i) => i.kind === "assistant" && i.spoken === "Well ")).toBeDefined();
    expect(engine.items.at(-1)).toEqual({ kind: "assistant", spoken: DEFAULT_ERROR, toolCalls: [] });
    expect(turns[0]?.spoken).toBe(`Well ${DEFAULT_ERROR}`);
  });

  it("does not execute tools when aborted before done arrives", async () => {
    let engine!: ConversationEngine;
    const llm: LlmAdapter = {
      async *streamTurn(): AsyncIterable<LlmEvent> {
        engine.interrupt("x");
        yield { type: "done", assistant: { kind: "assistant", spoken: "", toolCalls: [call] }, stopReason: "tool_use" };
      },
    };
    engine = new ConversationEngine({ llm, system: "s", tools: new ToolRegistry(calloutTools()), toolContext: ctx, speaker, onTurn: (t) => turns.push(t) });
    await engine.handleUtterance("go");
    expect(engine.items.at(-1)).toEqual({ kind: "tool_results", results: [notExecuted] });
    expect(turns[0]?.interrupted).toBe(true);
    expect(turns[0]?.toolMs).toEqual({});
  });

  it("reports busy while a turn is running or queued", async () => {
    const { engine } = engineWith([{ text: ["A"], delayMs: 10 }, { text: ["B"], delayMs: 10 }]);
    expect(engine.busy).toBe(false);
    const p1 = engine.handleUtterance("one");
    const p2 = engine.handleUtterance("two");
    expect(engine.busy).toBe(true);
    await p1;
    expect(engine.busy).toBe(true);
    await p2;
    expect(engine.busy).toBe(false);
  });
});

describe("an outcome the caller has not heard", () => {
  // Live run 2026-12-17: accept_shift won, then the model called end_call without a word and the caregiver heard a hang-up.
  const booked = defineTool({
    name: "accept_shift", description: "book", roles: ["callout"], input: z.strictObject({}),
    async run() { return { ok: true, data: { result: "won" }, say: "You're booked. Thank you so much!" }; },
  });
  function engineWithBooking(steps: FakeStep[]) {
    const llm = new FakeLlm(steps);
    const engine = new ConversationEngine({ llm, system: "sys", tools: new ToolRegistry([...calloutTools(), booked]), toolContext: ctx, speaker, onTurn: (t) => turns.push(t) });
    engine.seed([{ kind: "user", text: "[context]" }, { kind: "assistant", spoken: "Can you take it?", toolCalls: [] }]);
    return { engine, llm };
  }

  it("holds a silent end_call once and sends the model back to say the result first", async () => {
    let ended = 0;
    ctx = { ...ctx, requestEnd: () => { ended++; } };
    const { engine, llm } = engineWithBooking([
      { text: [], toolCalls: [{ id: "a1", name: "accept_shift", input: {} }] },
      { text: [], toolCalls: [{ id: "e1", name: "end_call", input: { outcome: "booked" } }] },
      { text: ["You're booked, thank you so much! Bye."], toolCalls: [{ id: "e2", name: "end_call", input: { outcome: "booked" } }] },
    ]);
    await engine.handleUtterance("Yes, I'll take it. Thank you.");
    expect(llm.requests).toHaveLength(3);
    expect(llm.requests[2]!.at(-1)).toMatchObject({ kind: "tool_results", results: [{ toolCallId: "e1", isError: true }] });
    expect(sent.map((s) => s.token).join("")).toBe("You're booked, thank you so much! Bye.");
    expect(turns[0]?.spoken).toBe("You're booked, thank you so much! Bye.");
    expect(ended).toBe(1);
  });

  it("lets end_call through when the result was already said, and holds it only once", async () => {
    const { engine, llm } = engineWithBooking([
      { text: ["Let me book that."], toolCalls: [{ id: "a1", name: "accept_shift", input: {} }] },
      { text: ["You're booked! Bye."], toolCalls: [{ id: "e1", name: "end_call", input: { outcome: "booked" } }] },
    ]);
    await engine.handleUtterance("Yes.");
    expect(llm.requests).toHaveLength(2);

    sent = [];
    const second = engineWithBooking([
      { text: [], toolCalls: [{ id: "a1", name: "accept_shift", input: {} }] },
      { text: [], toolCalls: [{ id: "e1", name: "end_call", input: { outcome: "booked" } }] },
      { text: [], toolCalls: [{ id: "e2", name: "end_call", input: { outcome: "booked" } }] },
      { text: ["SHOULD NOT RUN"] },
    ]);
    await second.engine.handleUtterance("Yes.");
    expect(second.llm.requests).toHaveLength(3);
    expect(sent.map((s) => s.token).join("")).not.toContain("SHOULD NOT RUN");
  });
});
