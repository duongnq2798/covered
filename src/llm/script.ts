import type { FakeStep } from "./fake.js";
import type { AssistantItem, ConversationItem, LlmAdapter, LlmEvent, LlmTurnRequest, LlmUsage } from "./types.js";

export type ScriptStep = (FakeStep & { usage?: LlmUsage }) | ((items: readonly ConversationItem[]) => FakeStep & { usage?: LlmUsage });

/** Like FakeLlm, but a step can read the conversation (e.g. answer differently after a tool result). Never touches the network. */
export class ScriptLlm implements LlmAdapter {
  readonly requests: ConversationItem[][] = [];
  private i = 0;
  constructor(private readonly steps: ScriptStep[]) {}

  async *streamTurn(req: LlmTurnRequest): AsyncIterable<LlmEvent> {
    this.requests.push(structuredClone(req.items));
    const raw = this.steps[this.i++] ?? { text: ["(no more scripted steps)"] };
    const step = typeof raw === "function" ? raw(req.items) : raw;
    if (step.throws) throw step.throws;
    let spoken = "";
    for (const delta of step.text ?? []) {
      if (step.delayMs) await new Promise((r) => setTimeout(r, step.delayMs));
      if (req.signal.aborted) throw new DOMException("The operation was aborted", "AbortError");
      spoken += delta;
      yield { type: "text", delta };
    }
    if (step.throwsAfterText) throw step.throwsAfterText;
    if (req.signal.aborted) throw new DOMException("The operation was aborted", "AbortError");
    const assistant: AssistantItem = { kind: "assistant", spoken, toolCalls: step.toolCalls ?? [] };
    yield { type: "done", assistant, stopReason: step.stopReason ?? (step.toolCalls?.length ? "tool_use" : "end_turn"), usage: step.usage };
  }
}
