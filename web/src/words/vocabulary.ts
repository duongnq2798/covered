import type { BoardState, FollowupView, Lane } from "@shared/board-reducer";
import { LOST_RACE_REASON, type FollowupKind } from "@shared/events";
import { bookingFacts, type Booking } from "../board/booking-facts";
import { LANE_STATE, laneStateLook, type StateLook } from "../ui/state-words";
import { cleanUntrusted } from "../ui/untrusted-text";

// Spec §3.2. Pure: no JSX, no CSS, no clock. The landing imports this, so it stays small.

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The letter on an initial avatar (ruling B11): first letter, digit or emoji of the cleaned name, upper-cased; "?" when none. */
export function initialOf(name: string): string {
  for (const { segment } of graphemes.segment(cleanUntrusted(name, 40))) {
    if (/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(segment)) return segment.toLocaleUpperCase("en-US");
  }
  return "?";
}

const unit = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Human time for durations (spec §3.1): whole seconds, never milliseconds. */
export function humanDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${unit(h, "hour")} ${unit(m, "minute")}` : unit(h, "hour");
  if (m > 0) return s > 0 ? `${unit(m, "minute")} ${unit(s, "second")}` : unit(m, "minute");
  return unit(s, "second");
}

/** The words that must never break across lines: "call-out" is written with a non-breaking hyphen (U+2011) in headings and buttons. */
const GLUED_WORDS: readonly [RegExp, string][] = [[/\bcall-out/gi, "call‑out"]];

/** A heading or button label whose "call-out" never breaks at its hyphen (the glue list above). */
export function glueLabel(text: string): string {
  return GLUED_WORDS.reduce((t, [from, to]) => t.replace(from, to), text);
}

/**
 * Joins every number to the word after it with a no-break space ("18 seconds", "8 a.m."), so a line never ends on a bare
 * number, and glues the words on the glue list. A time range "8:00 a.m.–12:00 p.m." then breaks only at its en dash,
 * because each time is one unit.
 */
export function keepNumberWithUnit(text: string): string {
  return glueLabel(text.replace(/(\d) (?=\p{L})/gu, "$1 "));
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function clock24(hh: string, mm: string): string {
  const h = Number(hh);
  return `${h % 12 === 0 ? 12 : h % 12}:${mm}\u00A0${h < 12 ? "a.m." : "p.m."}`;
}

/** The engine's skill ids (db/seed.ts) in words. A skill not listed here still loses its underscores. */
const SKILL_WORD: Record<string, string> = { personal_care: "personal care", meds_reminder: "medication reminders", hoyer_lift: "Hoyer lift" };

/** "missing skill: Hoyer lift" for one; "missing skills: Hoyer lift and personal care" for several. */
function missingSkills(words: string[]): string {
  if (words.length < 2) return `missing skill: ${words.join("")}`;
  return `missing skills: ${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** Engine reasons are short notes ("would reach 42 h", "CPR expired 2026-11-30", "missing skill: meds_reminder"); this spells them for people. */
export function plainReason(reason: string): string {
  return cleanUntrusted(reason, 120)
    .replace(/^missing skill: (.+)$/, (_m, list: string) => missingSkills(list.split(", ").map((id) => SKILL_WORD[id] ?? id.replaceAll("_", " "))))
    .replace(/\b(\d+)\s?h\b/g, (_m, n: string) => unit(Number(n), "hour"))
    .replace(/\b\d{4}-(\d{2})-(\d{2})\b/g, (_m, mo: string, d: string) => `${MONTH[Number(mo) - 1] ?? mo} ${Number(d)}`)
    .replace(/\b([01]\d|2[0-3]):([0-5]\d)\b/g, (_m, hh: string, mm: string) => clock24(hh, mm));
}

const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * A rule sentence from the engine (src/rules/catalog.ts, e.g. "Don't offer Rosa shifts between 06:00 and 12:00 until
 * 2027-03-01.") spelled like every other time on the page: windows as ranges ("6:00 a.m.–12:00 p.m."), dates in full
 * with the year, since a rule can run into next year ("until March 1, 2027"), and hours as words.
 */
export function plainRule(sentence: string): string {
  const t = "([01]\\d|2[0-3]):([0-5]\\d)";
  return cleanUntrusted(sentence, 240)
    // One pass for ranges and single times, so a time already spelled is never spelled twice.
    .replace(new RegExp(`\\b(?:(?:between )?${t} and ${t}|${t})\\b`, "g"), (_m, h1?: string, m1?: string, h2?: string, m2?: string, h?: string, m?: string) =>
      (h1 && m1 && h2 && m2 ? `${clock24(h1, m1)}–${clock24(h2, m2)}` : clock24(h!, m!)))
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_m, y: string, mo: string, d: string) => `${MONTH_LONG[Number(mo) - 1] ?? mo} ${Number(d)}, ${y}`)
    .replace(/\b(\d+)\s?h\b/g, (_m, n: string) => unit(Number(n), "hour"))
    .replace(/([ap])\.m\.\./g, "$1.m."); // "10:00 p.m." ends the sentence: one full stop
}

/**
 * What is true about a suggested rule today, said the same on the Board and the landing: no route turns a rule on
 * (ProposalsRepo.confirm has no web caller), so nothing may say "until you confirm it" (review I3).
 */
export const SUGGESTION_STATUS = "Covered won't use this rule unless your agency turns it on. Rules can't be turned on from this page yet.";

/** "Not called" and "Needs your OK" rows in "Why these people": the name first, the rule as a sentence. */
export function notCalledLine(firstName: string, reason: string): string {
  return `${cleanUntrusted(firstName, 40)}: ${plainReason(reason)}`;
}

const THANKED: StateLook = { word: "Thanked, not needed", glyph: "stopped", tone: "quiet" };

/** The word beside a person (spec §3.2). "Covered" only for the lane that holds the receipt. */
/** Lost to a yes that is only held: the engine told them "someone else just said yes", never "taken" (lane-lines.ts). */
/** A second call's row (owner, 2026-12-12): they said yes during a hold for someone else, and that hold ended unbooked. */
export const REOFFER_REASON = "Said yes earlier; asked again";
const LOST_TO_A_YES: StateLook = { word: "Someone else said yes first", glyph: "stopped", tone: "quiet" };

export function personLook(lane: Lane, booking: Booking): StateLook {
  if (lane.state === "cancelled" && lane.answeredAt !== null) return THANKED;
  if (lane.state === "lost_race") {
    // "Took it first" only once the shift is really taken: the booking row exists (review I1).
    if (bookingFacts(lane, booking).shiftTaken) return LANE_STATE.lost_race;
    return lane.reason === LOST_RACE_REASON.withdrawn ? LANE_STATE.cancelled : LOST_TO_A_YES;
  }
  return laneStateLook(lane.state, bookingFacts(lane, booking).laneBooked);
}

export type PersonState = "waiting" | "ringing" | "talking" | "yes" | "covered" | "settled";

/** The data-state every animated person element carries; motion is keyed to its changes (spec §3.8). */
export function personState(lane: Lane | undefined, booking: Booking): PersonState {
  if (!lane) return "waiting";
  switch (lane.state) {
    case "dialing": case "ringing": return "ringing";
    case "talking": case "machine": return "talking";
    case "won": return bookingFacts(lane, booking).laneBooked ? "covered" : "yes";
    case "held": case "partial": return "yes";
    case "released": case "declined": case "opted_out": case "lost_race": case "ineligible": case "no_answer": case "busy":
    case "voicemail": case "hung_up": case "cancelled": case "failed": case "no_response": case "talk_limit":
      return "settled";
    default: {
      const unreachable: never = lane.state;
      return unreachable;
    }
  }
}

const FOLLOWUP_VERB: Record<FollowupKind, (to: string) => string> = {
  // The contact is introduced by role: nothing before this line says who they are.
  family: (to) => `lets the family (${to}) know`,
  callback: (to) => `calls ${to} back`,
  replacement: (to) => `calls ${to} back to confirm`,
  hold_released: (to) => `tells ${to} the hold ended`,
};

/** The stamp's second line (ruling B2): planned, so it says "Next", never "were told". */
export function followupLine(followups: readonly FollowupView[]): string | null {
  if (followups.length === 0) return null;
  const parts = followups.map((f) => FOLLOWUP_VERB[f.kind](cleanUntrusted(f.to, 40)));
  const joined = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Next: Covered ${joined}.`;
}

/**
 * Spells an engine template's times and dates: a rule reason from src/rules/evaluate.ts ("already booked 08:00–12:00",
 * "quiet hours until 08:00", "unavailable 06:00–12:00 until 2027-03-01") or a catalog rule sentence ("between 06:00
 * and 12:00"). Those are always two-digit 24-hour times, so spelling them never guesses a.m. or p.m. Only for those
 * parts: never for free text (a decline or release reason, a line someone said), where "2:30" or "4:25" may be anything
 * (final re-review N1). The reducer spells its own clock times where it writes them.
 */
export function plainTimes(engineText: string): string {
  return plainRule(engineText.replace(/(?<!\d)(\d{2}):([0-5]\d)–(\d{2}):([0-5]\d)(?!\d)/g, "$1:$2 and $3:$4"));
}

/** One full stop at the end, also after a time that ends in "a.m." or "p.m.". */
const withStop = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

const HM = /(?:[01]\d|2[0-3]):[0-5]\d/.source; // catalog.ts HHMM
const YMD = /\d{4}-\d{2}-\d{2}/.source;
/** The overlapping_shift reason (evaluate.ts fixedOutcomes). */
const BOOKED = new RegExp(`^already booked (${HM}–${HM})$`);
/**
 * The src/rules/evaluate.ts reason templates that hold a time, a date or a unit, each matched as a whole "; "-separated
 * part. Every other evaluate.ts reason ("missing skill: …", "no valid CPR", "doesn't speak …") has nothing to spell.
 */
const RULE_REASONS: readonly RegExp[] = [
  BOOKED, // overlapping_shift: `already booked ${hhmm}–${hhmm}`
  new RegExp(`^quiet hours until ${HM}$`), // quiet_hours: `quiet hours until ${p.window.end}`
  new RegExp(`^unavailable ${HM}–${HM}(?: until ${YMD})?$`), // caregiver_unavailable: `unavailable ${start}–${end}[ until ${until}]`
  new RegExp(`^.{1,80} expired ${YMD}$`), // credential_required: `${name} expired ${cred.validUntil}`
  /^would reach \d+(?:\.\d)? h(?: \(allowed\))?$/, // overtime_policy: `would reach ${hoursText(total)} h[ (allowed)]`
];

/**
 * An engine reason list (campaign.ts joins evaluate.ts reasons with "; "): each part that is an evaluate.ts template is
 * spelled, and any other part (the scheduler's words, "no longer eligible") is left exactly as written (re-review NB1).
 * With `booked`, a hold's "already booked …" part says whose booking it is: "Minh is booked elsewhere 8:00 a.m.–12:00 p.m."
 * (evaluate.ts overlapping_shift fires only for a different shift; L7).
 */
export function plainRuleReasons(reasons: string, booked?: string): string {
  return reasons.split("; ").map((part) => {
    const b = booked ? part.match(BOOKED) : null;
    if (b) return `${booked} is booked elsewhere ${plainTimes(b[1]!)}`;
    return RULE_REASONS.some((r) => r.test(part)) ? plainTimes(part) : part;
  }).join("; ");
}

/**
 * One rail sentence for people. The reducer's sentence is the input, and only the parts its templates fill from the
 * engine are reworded; free text is left as written (final re-review N1):
 * - a decline: the reason is the model's summary of the call (decline_shift's "their reason in a few words"), not the
 *   person's words. It is said in Covered's voice, never quoted, never set in the human voice and never labelled "said"
 *   (Task 2 ruling, final review I4), and its times are left alone;
 * - a released hold, a yes the rules don't allow, and a person not called: each evaluate.ts reason in the list is spelled
 *   (plainRuleReasons), anything else in it is left as written;
 * - a suggested rule: the catalog's sentence, spelled like the Suggested rule card.
 * Every number is kept with its unit; nothing is added that the sentence does not hold. Returns cleaned text: render it
 * in a <bdi>, not through UntrustedText again (that would fold the no-break spaces).
 */
export function railEventText(text: string): string {
  const t = cleanUntrusted(text, 240);
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(.{1,80}? couldn't make it): (.+?)[.!?]*$/))) return keepNumberWithUnit(`${m[1]}: ${m[2]}.`);
  if ((m = t.match(/^(Stopped holding the shift for (.{1,80}?)): (.+?)\.*$/))) {
    return keepNumberWithUnit(withStop(`${m[1]}: ${plainRuleReasons(m[3]!, m[2])}`));
  }
  if ((m = t.match(/^(.{1,80}? can't take it under your rules|Didn't call .{1,80}?): (.+?)\.*$/))) {
    return keepNumberWithUnit(withStop(`${m[1]}: ${plainRuleReasons(m[2]!)}`));
  }
  if ((m = t.match(/^(Suggested a rule after .{1,80}?'s call: )(.+?) (It is not in use\.)$/))) {
    return keepNumberWithUnit(`${m[1]}${withStop(plainTimes(m[2]!))} ${m[3]}`);
  }
  return keepNumberWithUnit(t);
}

/**
 * The line the caller will hear or has heard. `planned` when the booking's callback to the caller is only planned
 * (followup.planned, and no event ever says a follow-up was placed, so a planned line stays planned): then the line is the
 * callback's own text, the one landing 04 quotes, and it has no time. Any other line (the in-call reply) was said.
 */
export function callerLine(b: BoardState): { text: string; at: string; planned: boolean } | null {
  if (!b.callerHears) return null;
  const callback = b.followups.find((f) => f.kind === "callback");
  if (b.receipt !== null && callback && Date.parse(b.callerHears.at) >= Date.parse(b.receipt.bookedAt)) return { text: callback.line, at: callback.at, planned: true };
  return { ...b.callerHears, planned: false };
}

/** "Ivan", "Ivan and Omar", "Ivan, Omar and Rosa", "Ivan, Omar and 2 others". Names are cleaned. */
export function nameList(names: readonly string[]): string {
  const n = names.map((x) => cleanUntrusted(x, 40));
  if (n.length <= 1) return n.join("");
  if (n.length <= 3) return `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;
  return `${n.slice(0, 2).join(", ")} and ${n.length - 2} others`;
}
