import { z } from "zod";
import { endCallTool } from "./callout.js";
import { defineTool, type ToolContext, type ToolSpec } from "./registry.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function followupTools(d: { heard(callId: string, ctx: ToolContext): void }): ToolSpec<any>[] {
  const confirmHeard = defineTool({
    name: "confirm_heard",
    description: "The person acknowledged the news. Call once, before saying goodbye.",
    roles: ["followup", "family"],
    input: z.strictObject({}),
    run(_input, ctx) {
      d.heard(ctx.callId, ctx);
      return { ok: true, data: { noted: true } };
    },
  });
  return [confirmHeard, endCallTool()];
}
