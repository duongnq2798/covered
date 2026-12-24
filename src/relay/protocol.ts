import { z } from "zod";

const Setup = z.looseObject({
  type: z.literal("setup"),
  sessionId: z.string(),
  callSid: z.string(),
  from: z.string().optional(),
  to: z.string().optional(),
  direction: z.string().optional(),
  customParameters: z.record(z.string(), z.string()).optional(),
});
const Prompt = z.looseObject({ type: z.literal("prompt"), voicePrompt: z.string(), lang: z.string().optional(), last: z.boolean().optional() });
const Interrupt = z.looseObject({
  type: z.literal("interrupt"),
  utteranceUntilInterrupt: z.string().optional().default(""),
  durationUntilInterruptMs: z.number().optional(),
});
const Dtmf = z.looseObject({ type: z.literal("dtmf"), digit: z.string().regex(/^[0-9*#A-D]$/) });
const ErrorMsg = z.looseObject({ type: z.literal("error"), description: z.string().optional() });
const Info = z.looseObject({ type: z.literal("info") });

const Inbound = z.discriminatedUnion("type", [Setup, Prompt, Interrupt, Dtmf, ErrorMsg, Info]);

export type SetupMessage = z.infer<typeof Setup>;
export type InboundMessage = z.infer<typeof Inbound>;

export function parseInbound(raw: string): InboundMessage | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = Inbound.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** `interruptible: false`: the caller cannot cut this text off by speaking or pressing a key (overrides the TwiML attribute). */
export function textMessage(token: string, last: boolean, o: { interruptible?: false } = {}): string {
  return JSON.stringify({ type: "text", token, last, ...o });
}

export function endMessage(handoff: Record<string, unknown>): string {
  return JSON.stringify({ type: "end", handoffData: JSON.stringify(handoff) });
}
