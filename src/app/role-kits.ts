import type { ConversationEngine, EngineOptions, Speaker } from "../conversation/engine.js";
import type { CallRecord, Role, TurnRecord } from "../domain/types.js";
import type { LlmUsage } from "../llm/types.js";
import type { SessionControl } from "../relay/session.js";
import type { ToolRegistry } from "../tools/registry.js";

/** Everything one outbound call of a role needs, built when its relay session connects. */
export interface RoleSession {
  system: string;
  /** What Twilio's welcomeGreeting already said; seeded as the assistant's first turn. */
  greeting: string;
  /** Call facts, seeded as the first user item. */
  context: string;
  personId: string | null;
  attemptId?: string;
  campaignId?: string;
  hooks?: Pick<EngineOptions, "onTurnStart" | "onToolResult">;
  onAgentTurn?(t: TurnRecord): void;
  terminalTools?: string[];
  /** The line said once while tools run long; unset means "One moment.". */
  fillerLine?: string;
  bound?(engine: ConversationEngine, speaker: Speaker): void | Promise<void>;
  closed?(): void;
}

export interface RoleKit {
  tools: ToolRegistry;
  /** null refuses the session (decided attempt, follow-up no longer owed, …). */
  open(call: CallRecord, control: SessionControl): RoleSession | null;
}

export type RoleKits = Partial<Record<Exclude<Role, "callout">, RoleKit>>;
export type UsageSink = (scope: { sandboxId: string; campaignId: string | null }, u: LlmUsage) => void;
