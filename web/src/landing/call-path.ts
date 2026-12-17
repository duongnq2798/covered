import type { RecordedRun } from "@shared/recorded-run";
import { clockTime } from "../lib/format";
import { cleanUntrusted } from "../ui/untrusted-text";

export interface PathStep { key: string; name: string; what: string; lit: { at: string; detail: string } | null; unlitReason: string | null }

/** How many people the first wave dials: the one source for the step's name, its sentence and the headline. */
export function firstWaveSize(run: RecordedRun): number {
  return run.events.filter((e) => e.type === "attempt.dialing" && e.wave === 1).length;
}

const NOT_SIM = "Not in a simulated run";
const NO_EVENT = "No event recorded";

/**
 * Spec §3.0 section 05: the call path, lit only where this run's events prove the step happened (ruling W10).
 * A simulated run was not timed (P13), so its tool call shows no milliseconds; a live one shows the measured time.
 */
export function callPath(run: RecordedRun): PathStep[] {
  const tool = run.events.find((e) => e.type === "attempt.tool" && e.name === "accept_shift");
  const filled = run.events.find((e) => e.type === "shift.filled");
  const at = (iso: string) => clockTime(iso, run.tz, { seconds: true });
  const firstWave = firstWaveSize(run);
  const telephony = (key: string, name: string, what: string): PathStep => ({ key, name, what, lit: null, unlitReason: run.source === "sim" ? NOT_SIM : NO_EVENT });
  return [
    telephony("twiml", "TwiML", "The caregiver calls the agency's number; Twilio asks Covered what to do."),
    telephony("relay", "ConversationRelay", "Twilio carries the call as text over a WebSocket; speech recognition and voice stay with Twilio."),
    telephony("llm", "Claude stream", "The model answers in short turns as its words arrive."),
    {
      key: "tool", name: "accept_shift", what: "A yes is a tool call. The server checks it against the rules; the model never books by itself.",
      lit: tool && tool.type === "attempt.tool"
        ? { at: at(tool.at), detail: `${cleanUntrusted(tool.name, 40)}: ${cleanUntrusted(tool.summary, 40)} · ${run.source === "sim" ? "simulated, not timed" : `${tool.ms} ms`}` }
        : null,
      unlitReason: tool ? null : NO_EVENT,
    },
    telephony(
      "dial", firstWave > 0 ? `calls.create ×${firstWave}` : "calls.create",
      firstWave > 0 ? `Covered rings the best-ranked ${firstWave} at once.` : "Covered rings the best-ranked caregivers at once.",
    ),
    telephony("amd", "AMD", "Answering-machine detection tells a person from a voicemail."),
    {
      key: "booking", name: "Booking", what: "One compare-and-set on the shift row: the first yes wins and nobody is double-booked.",
      lit: filled && filled.type === "shift.filled" ? { at: at(filled.at), detail: cleanUntrusted(filled.bookingId, 60) } : null,
      unlitReason: filled ? null : NO_EVENT,
    },
  ];
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** Small counts spelled out for people ("three"); digits above nine. */
export const countWord = (n: number): string => WORDS[n] ?? String(n);

export interface PlainStep { key: "answer" | "ring" | "book"; title: string; what: string; lit: { at: string } | null; unlitReason: string | null; parts: PathStep[] }

/** The call path in plain words: three steps, each lit only when every one of its parts is in the run's log. */
export function plainPath(run: RecordedRun): PlainStep[] {
  const parts = callPath(run);
  const pick = (...keys: string[]) => parts.filter((p) => keys.includes(p.key));
  const n = firstWaveSize(run);
  const step = (key: PlainStep["key"], title: string, what: string, ps: PathStep[]): PlainStep => {
    const unlit = ps.find((p) => p.lit === null);
    return { key, title, what, parts: ps, lit: unlit ? null : { at: ps[ps.length - 1]!.lit!.at }, unlitReason: unlit ? unlit.unlitReason : null };
  };
  return [
    step("answer", "Covered answers the call", "The caregiver calls the agency's Covered line. Covered picks up, finds the shift and checks it before doing anything.", pick("twiml", "relay", "llm")),
    step("ring", n > 1 ? `Calls ${countWord(n)} people at once` : n === 1 ? "Calls the best person first" : "Calls the right people at once", "Covered rings the best people at the same time and tells a person from a voicemail.", pick("dial", "amd")),
    step("book", "Books the first yes", "A yes is checked against your rules before anything is booked. Nobody is ever booked twice.", pick("tool", "booking")),
  ];
}
