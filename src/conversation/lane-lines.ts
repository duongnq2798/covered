import type { CallLang } from "../relay/voices.js";
/**
 * The only words that play when an outbound leg connects, for every role (ruling I2). Twilio speaks them before the AMD
 * verdict, so they can land on a voicemail: they disclose AI in the first sentence (commitment 1) and name nobody and nothing.
 */
export function openingGreeting(agency: string, lang: CallLang = "en"): string {
  if (lang === "vi") return `Xin chào, đây là Covered, tổng đài xếp lịch bằng AI của ${agency}.`;
  return `Hi, this is Covered, the AI scheduling line for ${agency}.`;
}

/**
 * The offer on an outbound candidate leg (spec §2.3), spoken once AMD says a person is there (human, unknown or no verdict),
 * never on a machine. It names the client and time but never the address (commitment 5); one sentence (commitment 3).
 */
export function candidateOffer(i: { firstName: string; client: string; when: string; reasons: string[]; reoffer?: boolean }): string {
  // A second call: they said yes during a hold and heard they weren't needed for now (owner, 2026-12-12).
  if (i.reoffer) return `${i.firstName}, the shift with ${i.client} ${i.when} is open again after all: can you still take it?`;
  if (i.reasons.some((r) => r.startsWith("worked with"))) return `${i.firstName}, you've worked with ${i.client} before: can you take a shift there ${i.when}?`;
  if (i.reasons.some((r) => r.endsWith("min away"))) return `${i.firstName}, you're close by: can you take a shift with ${i.client} ${i.when}?`;
  return `${i.firstName}, can you take a shift with ${i.client} ${i.when}?`;
}

/** A voicemail names no client, time or address (spec §4.4) and still says it is an AI. */
export function voicemailLine(agency: string): string {
  return `Hi, this is Covered, the AI scheduling line for ${agency}, with a question about a shift. Please call us back.`;
}

/**
 * Why the coordinator ends a live lane: someone else took the shift (filled), it is held for someone else (held), the
 * call-out is over (closed), or Covered stopped the calls itself while the shift stays open (stopped, rulings R23, R27).
 */
export type WrapReason = "filled" | "held" | "closed" | "stopped";

/** A system stop claims nothing about the shift, which is still open (ruling R27). */
const STOPPED_LINE = "I'm sorry, I have to stop here. Thanks for picking up, bye!";

/**
 * The closing line when the coordinator ends a live lane. Never "covered" or "taken" while only held (commitment 2), and
 * never "you're all set" (the booking confirmation): a caregiver who lost the race must not hear they were booked.
 */
export function wrapUpLine(i: { firstName: string; agency: string; spoke: boolean; reason: WrapReason }): string {
  if (i.reason === "stopped") return i.spoke ? STOPPED_LINE : `Hi ${i.firstName}, this is Covered, the AI scheduling line for ${i.agency}. ${STOPPED_LINE}`;
  if (!i.spoke) return `Hi ${i.firstName}, this is Covered, the AI scheduling line for ${i.agency}, and the shift I was calling about is no longer open. Sorry to bother you, bye!`;
  if (i.reason === "closed") return "Good news: this shift isn't needed anymore. Thanks for picking up, bye!";
  if (i.reason === "held") return "Someone else just said yes to this shift, so I don't need you for it right now. Thanks for picking up, bye!";
  return "Someone else has just taken this shift, so I don't need you for it. Thanks for picking up, bye!";
}

/**
 * Try it phone mode (spec 2026-12-13 §2.3, plan ruling P1): spoken after the welcome greeting and before the offer, only on
 * a judge's own phone. It says the judge asked for the call and who they play; the greeting already disclosed AI.
 */
export const DEMO_CALL_LINE = "This is the demo call you asked for on the Covered site: you're Minh, a caregiver.";
