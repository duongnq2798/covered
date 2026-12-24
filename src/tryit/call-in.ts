import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import type { Config } from "../config.js";
import type { ConversationEngine } from "../conversation/engine.js";
import type { EventStore } from "../coordination/events.js";
import type { SessionControl } from "../relay/session.js";
import type { RelayVoice } from "../relay/voices.js";
import type { BoardState } from "../shared/board-reducer.js";
import { xmlEscape } from "../telephony/twiml.js";
import { codeMatches, phoneModeOn } from "./phone.js";

/**
 * Try it by calling in (the "later card" of the phone spec §8, built 2026-12-18): the judge dials the agency's own number and
 * plays Lan, the caregiver who calls in sick. Covered then calls Minh, Rosa and Grace, who are played by AI on the judge
 * sandbox's fake phone (no outbound call reaches the carrier), books the first yes and tells the judge on the same call.
 * The account that runs the demo cannot place calls to +1 numbers (Twilio error 21216), but it can take them.
 */

/** The agency number a judge calls, for the Try page: only when phone mode is on and the number is set. */
export function callInNumber(c: Config): { number: string; display: string } | null {
  if (!phoneModeOn(c) || !c.TWILIO_PHONE_NUMBER) return null;
  const p = parsePhoneNumberFromString(c.TWILIO_PHONE_NUMBER);
  const display = p?.isValid() ? (p.countryCallingCode === "1" ? `+1 ${p.formatNational()}` : p.formatInternational()) : c.TWILIO_PHONE_NUMBER;
  return { number: c.TWILIO_PHONE_NUMBER, display };
}

export const callInOn = (c: Config): boolean => callInNumber(c) !== null;

const KEYS: Record<string, string> = {};
for (const [digit, letters] of Object.entries({ 2: "abc", 3: "def", 4: "ghi", 5: "jkl", 6: "mno", 7: "pqrs", 8: "tuv", 9: "wxyz" })) {
  for (const l of letters) KEYS[l] = digit;
}

/** What a caller presses for a code on a phone keypad: digits as they are, each letter on its key, nothing else. */
export function keypadForm(code: string): string {
  return [...code.toLowerCase()].map((ch) => (/[0-9]/.test(ch) ? ch : KEYS[ch] ?? "")).join("");
}

const WORDS: Record<string, string> = { zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };

/** What speech recognition heard, reduced to lowercase letters and digits, spoken digits written as digits. */
export function spokenForm(text: string): string {
  return text.toLowerCase().replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => WORDS[w]!).replace(/[^a-z0-9]/g, "");
}

/** The access code, typed on the keypad (then #) or said. Constant time, as on the web (phone.ts codeMatches). */
export function callInCodeMatches(given: { digits?: string; speech?: string }, expected: string): boolean {
  if (given.digits) return codeMatches(given.digits.replace(/[^0-9]/g, ""), keypadForm(expected));
  if (given.speech) {
    const said = spokenForm(given.speech);
    return codeMatches(said, spokenForm(expected)) || codeMatches(said, keypadForm(expected));
  }
  return false;
}

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const say = (line: string, voice: RelayVoice) => `<Say language="${xmlEscape(voice.language)}">${xmlEscape(line)}</Say>`;

/** Covered's first sentence says it is an AI, as on every call. */
export const CODE_PROMPT = "Hi, this is Covered, an AI scheduling line, in demo mode. Enter your access code on the keypad, then press pound. Or just say it.";
export const CODE_RETRY = "That code isn't right. Enter it on the keypad, then press pound, or say it.";

/** Asks for the access code, by keypad or by voice; an empty answer also posts back (so the route decides what comes next). */
export function codePromptTwiml(o: { actionUrl: string; voice: RelayVoice; retry: boolean }): string {
  const attrs = `input="dtmf speech" action="${xmlEscape(o.actionUrl)}" method="POST" finishOnKey="#" timeout="8" speechTimeout="auto" language="${xmlEscape(o.voice.language)}" actionOnEmptyResult="true"`;
  return `${XML_HEADER}<Response><Gather ${attrs}>${say(o.retry ? CODE_RETRY : CODE_PROMPT, o.voice)}</Gather></Response>`;
}

export function sayAndHangUpTwiml(line: string, voice: RelayVoice): string {
  return `${XML_HEADER}<Response>${say(line, voice)}<Hangup/></Response>`;
}

/** Said once the code is right, before Covered's own greeting: who the judge plays. */
export const CALL_IN_ROLE = "Code accepted. In this demo you're Lan, a caregiver, and you're sick today. Tell Covered.";

/** Why a call-in was refused, said on the call before it hangs up. Never the number, never the code. */
export const CALL_IN_REFUSED: Record<"phone_off" | "code_tries" | "bad_code" | "bad_number" | "daily_budget" | "number_limit" | "phone_daily_limit" | "busy" | "no_code", string> = {
  phone_off: "The demo line is off right now. Goodbye.",
  code_tries: "Too many wrong codes today. Please try again tomorrow. Goodbye.",
  bad_code: "That code isn't right. Goodbye.",
  no_code: "I didn't get a code. Goodbye.",
  bad_number: "This demo needs a phone that shows its number. Please call again with caller ID on. Goodbye.",
  daily_budget: "Today's live demo budget is used up. Please try again after midnight UTC. Goodbye.",
  number_limit: "This phone has had its demo calls for today. Please try again tomorrow. Goodbye.",
  phone_daily_limit: "Today's demo calls are used up. Please try again after midnight UTC. Goodbye.",
  busy: "A few people are trying the demo right now. Please call again in a minute. Goodbye.",
};

/** Said whenever the caller has been quiet for a while during the search: they were told to stay on the line. */
export const CALL_IN_HOLD = "I'm still on the phone with them. Please stay on the line.";
/** Said when Covered closes the call: after the outcome, or when the run's own limit ends it. */
export const CALL_IN_DONE = "That's the end of this demo.";
/**
 * Covered sends no texts, so the receipt's code is said, twice, in two groups of three: read straight through, six digits
 * went by in a second and a half (recorded test call, 2026-12-23).
 */
export const receiptLine = (code: string): string => {
  const group = (part: string) => part.split("").join(", ");
  const digits = `${group(code.slice(0, 3))}, then ${group(code.slice(3))}`;
  return `Your receipt is on the Covered site, under Try it. It has a six-digit code: ${digits}. Once more: ${digits}. Goodbye.`;
};
const NO_RECEIPT = "Thanks for trying Covered. Goodbye.";
export const CALL_IN_LIMIT = { time_limit: "This demo has reached its time limit, so I'm ending the call. Goodbye.", spend_cap: "This demo has reached its spending limit, so I'm ending the call. Goodbye." } as const;

/** Board states after which nothing more happens in a run's campaign: the caller hears the last line, then the call ends. */
const SETTLED = ["FILLED", "ESCALATED", "PARTIAL_PENDING", "UNFILLED", "CANCELLED", "HANDED_OFF"];

interface Line { engine: ConversationEngine; control: SessionControl; stop: (() => void) | null }

/**
 * The judge's own call while their run goes on: what the coordinator tells the caller (`callout.update`, the line the Board
 * shows as "Caller hears") is said on that call as it happens, so Covered reports back without calling anyone back. The
 * last one (the campaign settled) closes the call, once Covered has finished its turn.
 */
export class CallInDesk {
  private readonly lines = new Map<string, Line>();

  constructor(private readonly d: {
    events: EventStore; board: (campaignId: string) => BoardState; onError: (err: unknown, where: string) => void;
    /** Test hook: how often, and for how long, a closing line waits for Covered's turn to finish. */
    poll?: { everyMs: number; maxMs: number };
    /** The code of this run's receipt, said last. */
    receiptCode?: (sandboxId: string) => string | null;
    /** The closing words as they are said, without the code: they are part of the receipt's conversation. */
    onClosing?: (sandboxId: string, words: string) => void;
  }) {}

  /** The judge's call has its engine. Returns the detach for when the engine is disposed. */
  attach(sandboxId: string, engine: ConversationEngine, control: SessionControl): () => void {
    const line: Line = { engine, control, stop: null };
    this.lines.set(sandboxId, line);
    return () => {
      line.stop?.();
      if (this.lines.get(sandboxId) === line) this.lines.delete(sandboxId);
    };
  }

  /**
   * The judge reported the call-out and the campaign has started: from now on its caller lines are said on the call.
   * A campaign already settled by then (nobody to call: the tool's words said so) only closes the call. Idempotent.
   */
  follow(sandboxId: string, campaignId: string): void {
    const line = this.lines.get(sandboxId);
    if (!line || line.stop) return;
    if (SETTLED.includes(this.d.board(campaignId).status)) {
      line.stop = () => {};
      this.closeWhenIdle(sandboxId, line, "", "try_done");
      return;
    }
    line.control.holdWith?.(CALL_IN_HOLD);
    line.stop = this.d.events.subscribe((e) => {
      if (e.type !== "callout.update") return;
      const text = e.text;
      // Never inside the event's own commit.
      queueMicrotask(() => {
        if (this.lines.get(sandboxId) !== line) return;
        if (SETTLED.includes(this.d.board(campaignId).status)) this.closeWhenIdle(sandboxId, line, text, "try_done");
        else line.engine.speakLine(text);
      });
    }, { campaignId });
  }

  /** The run ended on its own limit: the call is closed with that reason. */
  close(sandboxId: string, words: string): void {
    const line = this.lines.get(sandboxId);
    if (line) this.closeWhenIdle(sandboxId, line, words, "try_ended");
  }

  isOpen(sandboxId: string): boolean { return this.lines.has(sandboxId); }

  /** closeWith cuts a turn short: wait (bounded) until Covered has finished what it is saying. */
  private closeWhenIdle(sandboxId: string, line: Line, news: string, reason: "try_done" | "try_ended"): void {
    const { everyMs, maxMs } = this.d.poll ?? { everyMs: 100, maxMs: 20_000 };
    const code = reason === "try_done" ? this.d.receiptCode?.(sandboxId) ?? null : null;
    const said = reason === "try_done" ? [news, CALL_IN_DONE].filter(Boolean).join(" ") : news;
    const words = reason === "try_done" ? `${said} ${code ? receiptLine(code) : NO_RECEIPT}` : said;
    const t0 = Date.now();
    const tick = () => {
      try {
        if (line.engine.busy && Date.now() - t0 < maxMs) { setTimeout(tick, everyMs).unref?.(); return; }
        line.control.closeWith(words, reason);
        this.d.onClosing?.(sandboxId, said);
      } catch (err) { this.d.onError(err, "call-in close"); }
    };
    tick();
  }
}
