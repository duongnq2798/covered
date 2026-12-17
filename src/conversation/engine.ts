import type { TurnRecord } from "../domain/types.js";
import type { AssistantItem, ConversationItem, LlmAdapter, LlmToolCall, LlmUsage } from "../llm/types.js";
import type { ToolContext, ToolRegistry } from "../tools/registry.js";

export interface Speaker {
  say(token: string, last: boolean): void;
}

export interface EngineOptions {
  llm: LlmAdapter;
  system: string;
  tools: ToolRegistry;
  toolContext: ToolContext;
  /** Tokens of each model response (the spend governor meters them). */
  onUsage?: (u: LlmUsage) => void;
  speaker: Speaker;
  maxToolRounds?: number;
  /** Tools after which the turn ends without another LLM round (default ["end_call"]). */
  terminalTools?: string[];
  refusalLine?: string;
  errorLine?: string;
  /** The welcome greeting Twilio speaks before the first prompt (used to time the first silence check). */
  greeting?: string;
  onTurn?: (t: TurnRecord) => void;
  onError?: (err: unknown) => void;
  /**
   * The turn failed (the model or a tool threw) and the fallback line has been said. Opt-in: a phone call leaves it unset
   * and goes on as before; Try it ends the judge's lane here. Called before the turn is recorded (onTurn).
   */
  onTurnFailed?: () => void;
  /** A turn begins on this input (before the model runs): lanes record the person's words in order. */
  onTurnStart?: (text: string, synthetic: boolean) => void;
  /** Each tool's outcome, as it finishes: lanes show it as a chip. */
  onToolResult?: (t: { name: string; ok: boolean; ms: number; summary: string }) => void;
  /** Said once when tools run past fillerAfterMs, so the line is never silent for 2 s (commitment 8). Default "One moment." */
  fillerLine?: string;
  fillerAfterMs?: number;
}

// Fallback lines promise nothing the engine has not done: no note or follow-up is created when they are spoken.
export const DEFAULT_ERROR = "Sorry, I'm having trouble on my end. Please try again in a minute, or call the office directly.";
export const DEFAULT_REFUSAL = "Sorry, I can't help with that on this line. Please call the office directly.";

export interface UtteranceOptions {
  /** A phone-system observation (silence check, wrap-up), not caller speech: excluded from latency metrics. */
  synthetic?: boolean;
}

export class ConversationEngine {
  readonly items: ConversationItem[] = [];
  private chain: Promise<void> = Promise.resolve();
  private controller: AbortController | null = null;
  private pendingInterrupt: string | null = null;
  private disposed = false;
  private pending = 0;

  constructor(private readonly o: EngineOptions) {}

  get busy(): boolean {
    return this.pending > 0;
  }

  get greeting(): string {
    return this.o.greeting ?? "";
  }

  seed(items: ConversationItem[]): void {
    this.items.push(...items);
  }

  handleUtterance(text: string, opts: UtteranceOptions = {}): Promise<void> {
    this.pending++;
    const arrivedAt = Date.now(); // latency is measured from arrival, not from when a queued turn starts
    this.chain = this.chain
      .then(() => this.runTurn(text, arrivedAt, opts.synthetic ?? false))
      .catch((err) => this.o.onError?.(err))
      .finally(() => {
        this.pending--;
      });
    return this.chain;
  }

  /**
   * Speak a fixed line outside a model turn (an outbound opening's second half, once AMD says a person is there), recorded
   * like a turn so the history, the transcript and the lane match what the caller heard. Waits behind a turn in progress.
   */
  speakLine(line: string): void {
    const speak = () => {
      if (this.disposed) return;
      const t = Date.now();
      this.o.speaker.say(line, true);
      this.items.push({ kind: "assistant", spoken: line, toolCalls: [] });
      const rec: TurnRecord = { userText: "", spoken: line, interrupted: false, synthetic: true, tPrompt: t, tFirstDelta: null, tFirstSend: t, tDone: t, toolMs: {} };
      try { this.o.onTurn?.(rec); } catch (err) { this.o.onError?.(err); }
    };
    if (this.pending === 0) speak();
    else this.chain = this.chain.then(speak);
  }

  interrupt(heard: string): void {
    this.pendingInterrupt = heard;
    this.controller?.abort();
  }

  dispose(): void {
    this.disposed = true;
    this.controller?.abort();
  }

  private async runTurn(text: string, arrivedAt: number, synthetic: boolean): Promise<void> {
    if (this.disposed) return;
    this.items.push({ kind: "user", text });
    // Hooks must never break a live call.
    try { this.o.onTurnStart?.(text, synthetic); } catch (err) { this.o.onError?.(err); }
    if (this.pendingInterrupt !== null) {
      const heard = this.pendingInterrupt.trim();
      this.items.push({
        kind: "operator",
        text: heard
          ? `The caller interrupted you. They only heard: "${heard}". Respond to what they just said.`
          : "The caller interrupted you before hearing your last reply. Respond to what they just said.",
      });
      this.pendingInterrupt = null;
    }

    const controller = new AbortController();
    this.controller = controller;
    const rec: TurnRecord = {
      userText: text, spoken: "", interrupted: false, synthetic, tPrompt: arrivedAt,
      tFirstDelta: null, tFirstSend: null, tDone: 0, toolMs: {},
    };
    const { llm, speaker, tools, toolContext } = this.o;
    const maxRounds = this.o.maxToolRounds ?? 4;
    // Tool calls in history that have no tool_results yet; must be answered before the turn exits.
    let unanswered: LlmToolCall[] = [];
    const answerUnanswered = () => {
      if (unanswered.length === 0) return;
      this.items.push({
        kind: "tool_results",
        results: unanswered.map((c) => ({
          toolCallId: c.id,
          content: JSON.stringify({ ok: false, error: "not_executed", say: "", retryable: false }),
          isError: true,
        })),
      });
      unanswered = [];
    };
    /** Speak a fixed line and record it, so history and transcript match what the caller heard. */
    const sayFallback = (line: string) => {
      answerUnanswered(); // tool_results must directly follow their tool_use item
      speaker.say(line, true);
      this.items.push({ kind: "assistant", spoken: line, toolCalls: [] });
      rec.spoken += rec.spoken && !/\s$/.test(rec.spoken) ? ` ${line}` : line;
    };
    const keepPartial = (spoken: string) => {
      if (spoken.trim()) this.items.push({ kind: "assistant", spoken, toolCalls: [] });
      rec.spoken += spoken;
    };

    // A tool's outcome line ("You're booked...") the caller has not heard yet: set by a tool result that carries one,
    // cleared once the model speaks. Ending the call on top of it would hang up on news the caller never got (live run
    // 2026-12-17: accept_shift won, then end_call with no words, and Minh heard silence and a hang-up).
    let unheardSay = false;
    let endHeld = false;
    try {
      for (let round = 0; round < maxRounds; round++) {
        let spokenThisRound = "";
        let done: { assistant: AssistantItem; stopReason: string; usage?: LlmUsage } | null = null;
        try {
          for await (const ev of llm.streamTurn({ system: this.o.system, tools: tools.definitionsFor(toolContext.role), items: this.items, signal: controller.signal })) {
            if (ev.type === "text") {
              if (controller.signal.aborted) break; // never speak text buffered after a barge-in
              if (rec.tFirstDelta === null) rec.tFirstDelta = Date.now();
              if (!ev.delta) continue;
              speaker.say(ev.delta, false);
              if (rec.tFirstSend === null) rec.tFirstSend = Date.now();
              spokenThisRound += ev.delta;
            } else {
              done = ev;
            }
          }
        } catch (err) {
          if (controller.signal.aborted) {
            keepPartial(spokenThisRound);
            rec.interrupted = true;
            return;
          }
          if (spokenThisRound.trim()) speaker.say("", true);
          keepPartial(spokenThisRound);
          throw err;
        }
        if (!done && controller.signal.aborted) {
          keepPartial(spokenThisRound);
          rec.interrupted = true;
          return;
        }
        if (!done) throw new Error("LLM stream ended without a final message");
        if (done.usage) {
          // Metering must never break a live call.
          try { this.o.onUsage?.(done.usage); } catch (err) { this.o.onError?.(err); }
        }
        if (spokenThisRound) speaker.say("", true);
        rec.spoken += spokenThisRound;
        if (spokenThisRound.trim()) unheardSay = false;
        this.items.push(done.assistant);
        unanswered = done.assistant.toolCalls;

        if (done.stopReason === "refusal") {
          sayFallback(this.o.refusalLine ?? DEFAULT_REFUSAL);
          return;
        }
        if (done.stopReason === "max_tokens") {
          // Truncated output: any tool call in it is incomplete, so none run.
          sayFallback(this.o.errorLine ?? DEFAULT_ERROR);
          return;
        }
        if (done.assistant.toolCalls.length === 0) return;
        if (controller.signal.aborted) {
          rec.interrupted = true;
          return;
        }

        const terminal = this.o.terminalTools ?? ["end_call"];
        const ending = done.assistant.toolCalls.every((c) => terminal.includes(c.name));
        if (ending && unheardSay && !endHeld) {
          // Hold the hang-up once and send the model back to say the outcome, in the call's own language.
          endHeld = true;
          this.items.push({
            kind: "tool_results",
            results: done.assistant.toolCalls.map((c) => ({
              toolCallId: c.id,
              content: JSON.stringify({
                ok: false, error: "caller_has_not_heard_the_result", retryable: true,
                say: "The caller has not heard the last result yet. Tell them now (the tool's say text, in the language of this call), say a short goodbye, then call end_call.",
              }),
              isError: true,
            })),
          });
          unanswered = [];
          continue;
        }

        let fillerSaid = false;
        const fillerLine = this.o.fillerLine ?? "One moment.";
        const filler = setTimeout(() => {
          if (controller.signal.aborted) return;
          speaker.say(fillerLine, true);
          rec.spoken += rec.spoken && !/\s$/.test(rec.spoken) ? ` ${fillerLine}` : fillerLine;
          fillerSaid = true;
        }, this.o.fillerAfterMs ?? 1500);
        let results: { toolCallId: string; content: string; isError: boolean }[];
        try {
          results = await Promise.all(
            done.assistant.toolCalls.map(async (call) => {
              const t0 = Date.now();
              const r = await tools.execute(call.name, call.input, toolContext);
              const ms = Date.now() - t0;
              rec.toolMs[call.name] = (rec.toolMs[call.name] ?? 0) + ms;
              const summary = r.ok ? String((r.data as { result?: unknown } | null)?.result ?? "ok") : r.error;
              try { this.o.onToolResult?.({ name: call.name, ok: r.ok, ms, summary }); } catch (err) { this.o.onError?.(err); }
              return { toolCallId: call.id, content: JSON.stringify(r), isError: !r.ok };
            }),
          );
        } finally {
          clearTimeout(filler);
        }
        this.items.push({ kind: "tool_results", results });
        unanswered = [];
        if (results.some((r) => { try { const j = JSON.parse(r.content) as { ok?: unknown; say?: unknown }; return j.ok === true && typeof j.say === "string" && j.say.trim() !== ""; } catch { return false; } })) unheardSay = true;
        // The model's next words follow a filler it did not write: tell it, so it does not repeat itself.
        if (fillerSaid) this.items.push({ kind: "operator", text: `While the tools ran you said "${fillerLine}" to the caller.` });
        if (ending) return;
        if (controller.signal.aborted) {
          rec.interrupted = true;
          return;
        }
      }
      sayFallback(this.o.errorLine ?? DEFAULT_ERROR);
    } catch (err) {
      this.o.onError?.(err);
      sayFallback(this.o.errorLine ?? DEFAULT_ERROR);
      // Hooks must never break a live call.
      try { this.o.onTurnFailed?.(); } catch (hookErr) { this.o.onError?.(hookErr); }
    } finally {
      answerUnanswered();
      this.controller = null;
      rec.tDone = Date.now();
      this.o.onTurn?.(rec);
    }
  }
}
