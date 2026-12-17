import { describe, expect, it } from "vitest";
import { FakeLlm } from "../../src/llm/fake.js";

const req = (signal = new AbortController().signal) => ({ system: "s", tools: [], items: [{ kind: "user" as const, text: "hi" }], signal });

describe("FakeLlm", () => {
  it("streams scripted text then done", async () => {
    const llm = new FakeLlm([{ text: ["Hel", "lo"] }]);
    const events = [];
    for await (const e of llm.streamTurn(req())) events.push(e);
    expect(events.slice(0, 2)).toEqual([{ type: "text", delta: "Hel" }, { type: "text", delta: "lo" }]);
    expect(events[2]).toMatchObject({ type: "done", stopReason: "end_turn", assistant: { spoken: "Hello", toolCalls: [] } });
    expect(llm.requests).toHaveLength(1);
  });

  it("stops with an AbortError when aborted", async () => {
    const ac = new AbortController();
    const llm = new FakeLlm([{ text: ["a", "b", "c"], delayMs: 20 }]);
    const it = llm.streamTurn(req(ac.signal))[Symbol.asyncIterator]();
    await it.next();
    ac.abort();
    await expect(it.next()).rejects.toThrow(/abort/i);
  });
});
