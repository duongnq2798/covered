import { personaSystemPrompt } from "../llm/prompts/persona.js";
import type { LlmAdapter } from "../llm/types.js";
import type { AvailabilityChange } from "../rules/proposals.js";
import type { FakeScript } from "../telephony/fake-dialer.js";

/** What an AI-played caregiver wants from the call (spec §4.4 `persona`). */
export type PersonaGoal =
  | { kind: "accept" }
  | { kind: "decline"; reason: string; availabilityChange?: AvailabilityChange }
  /** `say` is how they put it ("9 to noon"); startAt/endAt are the ISO times recorded. `flexible`: asked for other hours, they agree. */
  | { kind: "partial"; startAt: string; endAt: string; say: string; flexible?: boolean }
  | { kind: "opt_out" }
  | { kind: "voicemail" }
  | { kind: "no_answer" };

export interface Persona {
  readonly firstName: string;
  readonly goal: PersonaGoal;
  /** The caregiver's next line, given what Covered just said. */
  reply(agentLine: string): Promise<string>;
}

/** How the fake phone behaves for this goal. */
export function personaScript(goal: PersonaGoal, ringMs = 4000): FakeScript {
  if (goal.kind === "no_answer") return { kind: "no_answer" };
  if (goal.kind === "voicemail") return { kind: "answer", by: "machine", ringMs: ringMs + 2000 };
  return { kind: "answer", by: "human", ringMs };
}

/** Fixed lines: deterministic, free, used by tests and the eval suite. */
export class ScriptedPersona implements Persona {
  constructor(readonly firstName: string, readonly goal: PersonaGoal) {}

  async reply(): Promise<string> {
    switch (this.goal.kind) {
      case "accept": return "Yes, I can take it.";
      case "decline": {
        const why = this.goal.reason.trim();
        return why ? `Sorry, I can't. ${why[0]!.toUpperCase()}${why.slice(1)}.` : "Sorry, I can't.";
      }
      case "partial": return `I can only do ${this.goal.say}${this.goal.say.endsWith(".") ? "" : "."}`;
      case "opt_out": return "Please stop calling me about shifts.";
      default: return "";
    }
  }
}

/** Words from a (cheaper) model, goal fixed by the script. Used by `npm run sim:campaign -- --llm`; never in tests against a real model. */
export class LlmPersona implements Persona {
  private readonly history: { agent: string; person: string }[] = [];

  constructor(readonly firstName: string, readonly goal: PersonaGoal, private readonly llm: LlmAdapter, private readonly timeoutMs = 20_000) {}

  /** Rejects (and aborts the model call) when no reply arrives within timeoutMs, so a run ends with an error, never a hang. */
  async reply(agentLine: string): Promise<string> {
    const items = [
      ...this.history.flatMap((h) => [{ kind: "user" as const, text: h.agent }, { kind: "assistant" as const, spoken: h.person, toolCalls: [] }]),
      { kind: "user" as const, text: agentLine },
    ];
    const ctrl = new AbortController();
    const collect = (async () => {
      let text = "";
      for await (const ev of this.llm.streamTurn({ system: personaSystemPrompt({ firstName: this.firstName, goal: this.goal }), tools: [], items, signal: ctrl.signal })) {
        if (ev.type === "text") text += ev.delta;
      }
      return text;
    })();
    collect.catch(() => {}); // after a timeout its rejection is expected and already reported
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        ctrl.abort();
        reject(new Error(`persona ${this.firstName} gave no reply within ${this.timeoutMs} ms`));
      }, this.timeoutMs);
    });
    try {
      const line = (await Promise.race([collect, timeout])).trim();
      this.history.push({ agent: agentLine, person: line });
      return line;
    } finally {
      clearTimeout(timer);
    }
  }
}
