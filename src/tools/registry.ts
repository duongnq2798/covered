import { z } from "zod";
import type { Repo } from "../domain/repo.js";
import type { Role } from "../domain/types.js";
import type { LlmToolDef } from "../llm/types.js";

export type ToolResult =
  | { ok: true; data: unknown; say?: string }
  | { ok: false; error: string; say: string; retryable: boolean };

export interface ToolContext {
  sandboxId: string;
  callId: string;
  role: Role;
  personId: string | null;
  /** Candidate calls only: the attempt (offer) this call is about. Tools check it belongs to personId. */
  attemptId?: string;
  /** Scheduler and follow-up calls: the campaign this call is about. */
  campaignId?: string;
  now(): Date;
  repo: Repo;
  requestEnd(reason: string): void;
}

export interface ToolSpec<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  input: S;
  roles: Role[];
  timeoutMs?: number;
  run(input: z.infer<S>, ctx: ToolContext): ToolResult | Promise<ToolResult>;
}

export function defineTool<S extends z.ZodType>(spec: ToolSpec<S>): ToolSpec<S> {
  return spec;
}

const DEFAULT_TIMEOUT_MS = 3000;

export class ToolRegistry {
  private readonly log: (message: string, err: unknown) => void;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(private readonly specs: ToolSpec<any>[], o: { log?: (message: string, err: unknown) => void } = {}) {
    this.log = o.log ?? ((message, err) => console.error(message, err));
  }

  definitionsFor(role: Role): LlmToolDef[] {
    return this.specs
      .filter((s) => s.roles.includes(role))
      .map((s) => {
        const schema = z.toJSONSchema(s.input) as Record<string, unknown>;
        delete schema.$schema;
        return { name: s.name, description: s.description, inputSchema: schema };
      });
  }

  async execute(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolResult> {
    const started = Date.now();
    const result = await this.run(name, rawInput, ctx);
    ctx.repo.recordToolCall({
      callId: ctx.callId, name, input: rawInput, result, ok: result.ok, durationMs: Date.now() - started, now: ctx.now(),
    });
    return result;
  }

  private async run(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolResult> {
    const spec = this.specs.find((s) => s.name === name && s.roles.includes(ctx.role));
    if (!spec) return { ok: false, error: "unknown_tool", say: "", retryable: false };
    const parsed = spec.input.safeParse(rawInput);
    if (!parsed.success) {
      return { ok: false, error: "invalid_input", say: `Invalid input: ${z.prettifyError(parsed.error)}`, retryable: true };
    }
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    try {
      const timeout = new Promise<ToolResult>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve({ ok: false, error: "timeout", say: "That took too long on my end.", retryable: true });
        }, spec.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      });
      const running = Promise.resolve(spec.run(parsed.data, ctx));
      // Once the timeout has answered, the race no longer reports a failure of the run: log it here, never drop it.
      running.catch((err: unknown) => { if (timedOut) this.log(`tool ${name} failed after its timeout`, err); });
      return await Promise.race([running, timeout]);
    } catch (err) {
      this.log(`tool ${name} failed`, err);
      return { ok: false, error: "internal_error", say: "Something went wrong on my end.", retryable: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
