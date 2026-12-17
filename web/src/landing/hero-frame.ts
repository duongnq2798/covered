import { foldEvents, foldPrefixes, type BoardState } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import { clockTime } from "../lib/format";
import type { GlyphName } from "../ui/glyph";
import { CAMPAIGN_STATUS, REASON_WORD, type StateLook, type Tone } from "../ui/state-words";
import { cleanUntrusted } from "../ui/untrusted-text";
import { callerLine, followupLine, humanDuration, keepNumberWithUnit, personLook, personState, plainReason, type PersonState } from "../words/vocabulary";

// Spec §3.3: the product is the hero. The Board's shift card and one row per person called, on a peach band, with the
// caller's call-in floating over the corner. Pure: the same board gives the same frame, so the server's first paint and
// the client's first render agree, and nothing is claimed before the run gets there.

export interface FrameCast { caller: string; client: string; people: { attemptId: string; firstName: string; reason: string | null }[] }
export interface FramePerson { key: string; name: string; reason: string | null; state: PersonState; word: string; glyph: GlyphName; tone: Tone }
export interface HeroFrame {
  /** The band warms when, and only when, the shift is covered: the receipt exists (spec §3.3, ruling B19). */
  warm: boolean;
  /**
   * `title` is the whole line, for words; the frame draws `client` (outside text, isolated) and `hours` (ours) apart, so the
   * no-break space inside "8:00 a.m." survives (cleaning outside text flattens every space).
   */
  shift: { title: string; client: string; hours: string; who: string | null; status: StateLook } | null;
  /** `hears` is the line for the caller; `hearsPlanned` when the callback is only planned: then it is what the caller WILL hear. */
  caller: { name: string; line: string; hears: string | null; hearsPlanned: boolean } | null;
  people: FramePerson[];
  /** "Covered in 18 seconds" (the number never parted from its unit) and the planned next steps: only with the receipt. */
  stamp: { title: string; next: string | null } | null;
  /** Until then, what has already happened, so the stamp's reserved line is never blank: never the outcome, never "Covered". */
  pending: string | null;
}

/** The people Covered rang together first (at most three, by rank), from the run's end so the cast never changes mid-run. */
export function frameCast(final: BoardState): FrameCast {
  const firstWave = final.lanes.filter((l) => l.wave === 1).sort((a, b) => a.rank - b.rank).slice(0, 3);
  return {
    caller: final.callout?.firstName ?? "A caregiver",
    client: final.shift?.clientName ?? "the client",
    people: firstWave.map((l) => ({
      attemptId: l.attemptId, firstName: l.firstName,
      reason: final.candidates.find((c) => c.caregiverId === l.caregiverId)?.reasons[0] ?? null,
    })),
  };
}

/** The look of a person the run has not called yet (also how the loop skips that word, Task 9). */
export const NOT_CALLED: StateLook = { word: "Not called yet", glyph: "phone", tone: "quiet" };

export function heroFrame(b: BoardState, cast: FrameCast): HeroFrame {
  const booking = { status: b.status, receipt: b.receipt };
  const covered = b.status === "FILLED" && b.receipt !== null;
  const people = cast.people.map((p): FramePerson => {
    const lane = b.lanes.find((l) => l.attemptId === p.attemptId);
    const look = lane ? personLook(lane, booking) : NOT_CALLED;
    return { key: p.attemptId, name: p.firstName, reason: p.reason ? plainReason(p.reason) : null, state: personState(lane, booking), word: look.word, glyph: look.glyph, tone: look.tone };
  });
  const client = b.shift ? cleanUntrusted(b.shift.clientName, 60) : "";
  const hours = b.shift ? `${clockTime(b.shift.startAt, b.tz)}–${clockTime(b.shift.endAt, b.tz)}` : "";
  const shift = b.shift
    ? {
      title: `${client} · ${hours}`,
      client,
      hours,
      who: b.callout ? `${cleanUntrusted(b.callout.firstName, 40)} can't make it` : null,
      // "Covered" is CAMPAIGN_STATUS.FILLED's word, and FILLED comes only with the receipt.
      status: CAMPAIGN_STATUS[b.status],
    }
    : null;
  const heard = callerLine(b);
  const caller = b.callout && b.openedAt
    ? { name: b.callout.firstName, line: `${REASON_WORD[b.callout.reason]} · ${clockTime(b.openedAt, b.tz)}`, hears: heard?.text ?? null, hearsPlanned: heard?.planned ?? false }
    : null;
  const fill = covered ? b.receipt!.timeToFillMs : null;
  const stamp = fill === null ? null : { title: `Covered in ${keepNumberWithUnit(humanDuration(fill))}`, next: followupLine(b.followups) };
  const called = people.filter((p) => p.state !== "waiting");
  const pending = stamp || called.length === 0 ? null
    : called.length === 1 ? `Called ${cleanUntrusted(called[0]!.name, 40)}` : `Called ${called.length} people at once`;
  return { warm: covered, shift, caller, people, stamp, pending };
}

/**
 * Every word each pill shows at any moment of this run (spec §3.3: boxes have fixed sizes, CLS 0). The pill reserves the
 * widest of them in invisible copies, so a word that changes never moves its row or its neighbours. Only words the run
 * itself reaches: a run that never books never reserves "Covered".
 */
export interface FrameLines {
  /** Every line Lan's card will show: the card is as tall as the tallest of them from the first frame. */
  hears: { planned: boolean; hears: string | null }[];
  /** Every stamp and pending line the window's footer will show. */
  stamps: { title: string | null; next: string | null; pending: string | null }[];
}

export function frameWords(events: readonly CampaignEvent[], cast: FrameCast): { status: string[]; people: Record<string, string[]> } & FrameLines {
  const status: string[] = [];
  const hears: FrameLines["hears"] = [];
  const stamps: FrameLines["stamps"] = [];
  const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);
  const addLine = <T extends object>(list: T[], v: T) => { if (!list.some((x) => same(x, v))) list.push(v); };
  const people: Record<string, string[]> = Object.fromEntries(cast.people.map((p) => [p.attemptId, [] as string[]]));
  const add = (list: string[], w: string) => { if (!list.includes(w)) list.push(w); };
  // The playhead shows the board after each instant (every event at that time folded in, engine C10); an empty run shows
  // the empty board.
  const boards = events.length === 0 ? [foldEvents([])] : foldPrefixes(events);
  for (let i = 1; i <= boards.length; i++) {
    if (i < events.length && events[i]!.at === events[i - 1]!.at) continue;
    const f = heroFrame(boards[i - 1]!, cast);
    if (f.shift) add(status, f.shift.status.word);
    for (const p of f.people) add(people[p.key]!, p.word);
    if (f.caller) addLine(hears, { planned: f.caller.hearsPlanned, hears: f.caller.hears });
    addLine(stamps, { title: f.stamp?.title ?? null, next: f.stamp?.next ?? null, pending: f.stamp ? null : f.pending });
  }
  return { status, people, hears, stamps };
}

export interface PhaseTab { key: "callin" | "calling" | "covered"; label: "Call-in" | "Calling" | "Covered"; at: string; ms: number }

/**
 * Spec §3.5 gallery: phase tabs above the frame, their times computed from the run, doubling as the scrubber. Call-in is
 * the campaign's creation; Calling is the first answer (the dial is at the call-in's own instant in a fast run, and a
 * tab that shows the same frame as its neighbour is noise); Covered is the booking, only if the run has one. A tab at
 * the same moment as the one before it is dropped.
 */
export function phaseTabs(events: readonly CampaignEvent[], startMs: number): PhaseTab[] {
  const find = (type: CampaignEvent["type"]) => events.find((e) => e.type === type);
  const marks = [
    ["callin", "Call-in", find("campaign.created")],
    ["calling", "Calling", find("attempt.answered") ?? find("attempt.dialing")],
    ["covered", "Covered", find("shift.filled")],
  ] as const;
  const tabs: PhaseTab[] = [];
  for (const [key, label, e] of marks) {
    if (!e) continue;
    const ms = Date.parse(e.at) - startMs;
    if (tabs.length > 0 && ms <= tabs.at(-1)!.ms) continue;
    tabs.push({ key, label, at: e.at, ms });
  }
  return tabs;
}

export function currentPhase(tabs: readonly PhaseTab[], positionMs: number): PhaseTab["key"] | null {
  return tabs.filter((p) => p.ms <= positionMs).at(-1)?.key ?? null;
}

/** One sentence for the whole frame, stamped with the run's clock: the frame's accessible description. */
export function frameLabel(f: HeroFrame, clock: string): string {
  const parts = [`At ${clock}:`];
  if (f.caller) parts.push(`${cleanUntrusted(f.caller.name, 40)} ${f.caller.line.split(" · ")[0]!.toLowerCase()}.`);
  for (const p of f.people) parts.push(`${cleanUntrusted(p.name, 40)}: ${/[.…]$/.test(p.word) ? p.word : `${p.word}.`}`);
  if (f.stamp) parts.push(`${f.stamp.title}.`);
  return parts.join(" ");
}
