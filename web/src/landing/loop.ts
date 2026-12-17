import { foldEvents, foldPrefixes } from "@shared/board-reducer";
import type { EventType } from "@shared/events";
import type { RecordedRun } from "@shared/recorded-run";
import type { StateLook } from "../ui/state-words";
import { humanDuration } from "../words/vocabulary";
import { countWord, firstWaveSize } from "./call-path";
import { frameCast, heroFrame, NOT_CALLED } from "./hero-frame";

// Spec §3.4: the loop. Pure, and computed from the recorded run only (2a P14): change the run and every number follows.

export const LOOP_STOPS = [
  { n: "01", key: "hears", title: "Hears" },
  { n: "02", key: "chooses", title: "Chooses" },
  { n: "03", key: "calls", title: "Calls" },
  { n: "04", key: "books", title: "Books and tells" },
] as const satisfies readonly { n: string; key: string; title: string }[];

export type LoopKey = (typeof LOOP_STOPS)[number]["key"];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Everyone the rules looked at: the people who could be called, those ruled out, and those who need an OK first. */
const checkedCount = (b: ReturnType<typeof foldEvents>) => b.candidates.length + b.excluded.length + b.needsApproval.length;

export interface ProofFacts { big: { lead: string; value: string } | null; facts: string[] }

/**
 * The dark band's numbers (ruling B18): the time to cover from the receipt, and two counts the run recorded. "Calls at
 * once" is left out: in a run it repeats "people called" (review round 1).
 */
export function proofFacts(run: RecordedRun): ProofFacts {
  const b = foldEvents(run.events);
  const fill = b.receipt?.timeToFillMs ?? null;
  return {
    big: fill !== null ? { lead: "Covered in", value: humanDuration(fill) } : null,
    facts: [
      `${count(b.lanes.length, "person", "people")} called`,
      `${count(checkedCount(b), "person", "people")} checked against your rules`,
    ],
  };
}

export interface CallStep { key: string; name: string; reason: string | null; words: StateLook[]; decisive: string | null }

/**
 * Each first-call person's words in the order the run said them: the frame's words, one per change, no repeats. The
 * quote is the lane's decisive line (C2), the person's latest words while the call was undecided, never a goodbye.
 */
export function callSteps(run: RecordedRun): CallStep[] {
  const b = foldEvents(run.events);
  const cast = frameCast(b);
  const seen = cast.people.map((): StateLook[] => []);
  for (const board of foldPrefixes(run.events)) {
    heroFrame(board, cast).people.forEach((p, k) => {
      const list = seen[k]!;
      if (p.word !== NOT_CALLED.word && list.at(-1)?.word !== p.word) list.push({ word: p.word, glyph: p.glyph, tone: p.tone });
    });
  }
  return cast.people.map((p, k) => ({
    key: p.attemptId, name: p.firstName, reason: p.reason, words: seen[k]!,
    decisive: b.lanes.find((l) => l.attemptId === p.attemptId)?.decisiveLine ?? null,
  }));
}

export interface ComparisonRow { job: string; answering: string; scheduling: string; covered: string; proof: EventType }

/**
 * "Why Covered" (ruling B23). The other two columns describe a typical setup, hedged, never in absolutes: tools vary,
 * and some do more (review round 1). Each Covered cell names the event type the engine writes for it, and a row whose
 * event this run does not hold is left out.
 */
export function comparison(run: RecordedRun): ComparisonRow[] {
  const n = firstWaveSize(run);
  const rows: ComparisonRow[] = [
    { job: "Take the call-out", answering: "Usually takes a message only", scheduling: "Often waits for a person to see it", covered: "Answers and finds the shift", proof: "campaign.created" },
    { job: "Choose who to call", answering: "Usually left to the scheduler", scheduling: "Often shows a list for a person to work through", covered: "Checks everyone against your rules first", proof: "campaign.ranked" },
    { job: "Call the replacements", answering: "Done by hand in many setups", scheduling: "Often sends texts or app alerts", covered: n > 1 ? `Phones ${countWord(n)} people at once` : n === 1 ? "Phones the best person first" : "Phones the right people at once", proof: "attempt.dialing" },
    { job: "Book the shift", answering: "Usually left to the scheduler", scheduling: "Often a person confirms it", covered: "Books the first yes, never twice", proof: "shift.filled" },
    { job: "Tell everyone who needs to know", answering: "Usually passes the message on", scheduling: "Often sends a notice", covered: "Plans a call to the family and to the caller", proof: "followup.planned" },
  ];
  const have = new Set(run.events.map((e) => e.type));
  return rows.filter((r) => have.has(r.proof));
}

/** Built for: the four people a call-out touches. Each line is something this build does (2a W10). */
export const BUILT_FOR = [
  { key: "owner", who: "Agency owners", line: "Call-outs are handled under the rules you set, and every step is written down." },
  { key: "scheduler", who: "Schedulers", line: "One Board shows every call as it happens. You can step in at any point." },
  { key: "caregiver", who: "Caregivers", line: "One short call that says it is an AI and asks one question: can you take the shift?" },
  { key: "family", who: "Families", line: "A call saying who is coming. Never why the regular caregiver is off." },
] as const;
