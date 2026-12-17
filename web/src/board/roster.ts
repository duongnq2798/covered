import { LIVE_LANE_STATES, type BoardState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import type { CampaignStatus } from "@shared/events";
import type { GlyphName } from "../ui/glyph";
import { coveredStoppedCalls } from "../ui/state-words";
import { cleanUntrusted } from "../ui/untrusted-text";

/** The eight drawn states of a shift (spec §2.1), in the spec's order. */
export type RosterState = "scheduled" | "open" | "dialing" | "partial" | "pending" | "covered" | "escalated" | "cancelled";
export const ROSTER_STATES: readonly RosterState[] = ["scheduled", "open", "dialing", "partial", "pending", "covered", "escalated", "cancelled"];

export const ROSTER_LOOK: Record<RosterState, { word: string; glyph: GlyphName }> = {
  scheduled: { word: "Scheduled", glyph: "block" },
  open: { word: "Open", glyph: "gap" },
  dialing: { word: "Calling", glyph: "lines" },
  partial: { word: "Part offered", glyph: "hatch" },
  pending: { word: "Waiting for you", glyph: "hold" },
  covered: { word: "Covered", glyph: "check" },
  escalated: { word: "Not covered", glyph: "person" },
  cancelled: { word: "Called off", glyph: "strike" },
};

/** Only offers still open are drawn or named: a superseded one must never show over a covered shift (P4). */
const openOffers = (b: BoardState) => b.partialOffers.filter((o) => o.status === "open");

export function rosterState(b: BoardState): RosterState {
  if (!b.shift) return "scheduled";
  const byStatus: Record<CampaignStatus, RosterState | "working"> = {
    FILLED: "covered",
    ESCALATED: "escalated",
    UNFILLED: "escalated",
    HANDED_OFF: "escalated",
    CANCELLED: "cancelled",
    PENDING_APPROVAL: "pending",
    PARTIAL_PENDING: "partial",
    CREATED: "working",
    RANKING: "working",
    DIALING: "working",
  };
  const mapped = byStatus[b.status];
  if (mapped !== "working") return mapped;
  return b.lanes.some((l) => LIVE_LANE_STATES.includes(l.state)) ? "dialing" : "open";
}

export interface Span { leftPct: number; widthPct: number }
const HOUR = 3_600_000;
export interface Tick { leftPct: number; label: string }
export interface RosterGeometry { ticks: Tick[]; block: Span; partial: Span[] }

const MINUTE = 60_000;
const DAY = 24 * HOUR;
/** The most ticks an axis may carry, whatever the shift: the bound is on the axis, never on the shift. */
const MAX_TICKS = 13;
/** Hourly steps in local hours, finest first; beyond the last (or beyond a 48 h shift) the axis marks local midnights. */
const STEPS = [1, 2, 3, 4, 6, 12];
const round = (n: number) => Math.round(n * 100) / 100;

const parts = new Map<string, Intl.DateTimeFormat>();
/** Local hour and minute of an instant in the agency's time zone. */
function local(t: number, tz: string): { hour: number; minute: number } {
  let f = parts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "numeric", hourCycle: "h23" });
    parts.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { hour: Number(p.hour) % 24, minute: Number(p.minute) };
}
const shortDate = (t: number, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(t));

/** The first instant at or after `t` that is on a local whole hour (searches by quarter hours: some zones are not on whole hours). */
function nextLocalHour(t: number, tz: string): number {
  let x = Math.ceil(t / (15 * MINUTE)) * 15 * MINUTE;
  for (let i = 0; i < 8 && local(x, tz).minute !== 0; i++) x += 15 * MINUTE;
  return x;
}

/** Tick instants: whole local hours stepped to keep the count down, or local midnights for a long shift. */
function tickTimes(from: number, to: number, long: boolean, tz: string): { at: number; date: boolean }[] {
  const out: { at: number; date: boolean }[] = [];
  if (long) {
    // Local midnights, thinned by whole days so a pathological span still costs about MAX_TICKS marks.
    const stride = Math.max(1, Math.ceil((to - from) / DAY / (MAX_TICKS - 1)));
    let t = nextLocalHour(from, tz);
    while (t <= to && !(local(t, tz).hour === 0 && local(t, tz).minute === 0)) t += HOUR;
    while (t <= to && out.length < MAX_TICKS) {
      out.push({ at: t, date: true });
      const guess = t + stride * DAY - 3 * HOUR;
      let u = nextLocalHour(guess, tz);
      while (!(local(u, tz).hour === 0 && local(u, tz).minute === 0) && u < guess + 12 * HOUR) u += HOUR;
      t = u;
    }
    return out;
  }
  const step = STEPS.find((s) => (to - from) / (s * HOUR) <= MAX_TICKS - 1) ?? STEPS[STEPS.length - 1]!;
  for (let t = nextLocalHour(from, tz); t <= to && out.length < MAX_TICKS + 1; t += HOUR) {
    const l = local(t, tz);
    if (l.minute === 0 && l.hour % step === 0) out.push({ at: t, date: false });
  }
  return out;
}

/** The shift's start and end as epoch ms, or null when either is not a date or the shift does not run forward. */
function shiftWindow(b: BoardState): { start: number; end: number } | null {
  if (!b.shift) return null;
  const start = Date.parse(b.shift.startAt);
  const end = Date.parse(b.shift.endAt);
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null;
}

export function rosterGeometry(b: BoardState): RosterGeometry | null {
  const w = shiftWindow(b);
  if (!w) return null;
  const { start, end } = w;
  const from = Math.floor((start - 2 * HOUR) / HOUR) * HOUR;
  const to = Math.ceil((end + 2 * HOUR) / HOUR) * HOUR;
  if (!Number.isFinite(new Date(from).getTime()) || !Number.isFinite(new Date(to).getTime())) return null;
  const pct = (t: number) => round(((t - from) / (to - from)) * 100);
  const span = (a: number, z: number): Span => ({ leftPct: pct(a), widthPct: Math.max(0, round(pct(z) - pct(a))) });
  // Axis labels are nowrap: drop only the ":00" and keep the no-break space before a.m./p.m. that clockTime wrote.
  const ticks: Tick[] = tickTimes(from, to, end - start > 2 * DAY, b.tz).map(({ at, date }) => ({
    leftPct: pct(at),
    label: date ? shortDate(at, b.tz) : clockTime(new Date(at).toISOString(), b.tz).replace(":00", ""),
  }));
  const partial: Span[] = [];
  for (const o of openOffers(b)) {
    const a = Math.max(start, Date.parse(o.startAt));
    const z = Math.min(end, Date.parse(o.endAt));
    if (Number.isFinite(a) && Number.isFinite(z) && z > a) partial.push(span(a, z));
  }
  return { ticks, block: span(start, end), partial };
}

/** What the strip says when it cannot be seen. */
export function rosterLabel(b: BoardState): string {
  if (!b.shift) return "No shift yet.";
  const w = shiftWindow(b);
  const days = w && w.end - w.start >= DAY; // a day or more: say which days
  const at = (iso: string, t: number) => (days ? `${shortDate(t, b.tz)}, ${clockTime(iso, b.tz)}` : clockTime(iso, b.tz));
  const when = w ? `${at(b.shift.startAt, w.start)} to ${at(b.shift.endAt, w.end)}` : "time unknown";
  const state = rosterState(b);
  const live = b.lanes.filter((l) => LIVE_LANE_STATES.includes(l.state)).length;
  const offered = openOffers(b).map((o) => cleanUntrusted(o.firstName, 40)).join(" and ");
  const detail: Record<RosterState, string> = {
    scheduled: "Scheduled",
    open: "Open, nobody booked yet",
    dialing: `Calling ${live} ${live === 1 ? "person" : "people"}`,
    partial: offered ? `Part of the shift offered by ${offered}` : "Part of the shift offered",
    pending: `${b.pending?.firstName ? cleanUntrusted(b.pending.firstName, 40) : "Someone"} said yes, waiting for you to confirm`,
    covered: b.receipt?.firstName ? `Covered by ${cleanUntrusted(b.receipt.firstName, 40)}` : "Covered",
    escalated: "Not covered",
    // Covered stopping the calls itself leaves the shift open and nobody booked (ruling R23); only a call-out called off is "Called off".
    cancelled: coveredStoppedCalls(b) ? "Calls stopped, nobody booked" : "Called off",
  };
  return `${cleanUntrusted(b.shift.clientName, 60)}, ${when}: ${detail[state]}.`;
}
