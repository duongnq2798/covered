import { describe, expect, it } from "vitest";
import type { LlmAdapter, LlmEvent } from "../../src/llm/types.js";
import { LlmPersona } from "../../src/sim/persona.js";

const silent: LlmAdapter = {
  // eslint-disable-next-line require-yield
  async *streamTurn(): AsyncIterable<LlmEvent> { await new Promise(() => {}); },
};

describe("LlmPersona timeout", () => {
  it("rejects a reply that never settles instead of hanging the run", async () => {
    const p = new LlmPersona("Minh", { kind: "accept" }, silent, 50);
    await expect(p.reply("Hi Minh, can you take a shift?")).rejects.toThrow(/Minh gave no reply within 50 ms/);
  });
});
