// Pure local-time helpers: Intl only, no I/O. Rules windows are agency local time.

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    formatters.set(tz, f);
  }
  return f;
}

/** Local calendar date (YYYY-MM-DD) and minutes since local midnight. */
export function localParts(d: Date, tz: string): { date: string; minutes: number } {
  const p: Record<string, string> = {};
  for (const part of formatter(tz).formatToParts(d)) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const parseHHMM = (s: string): number => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Half-open [start, end); a window whose end is before its start wraps past midnight. */
export function inWindow(minutes: number, w: { start: string; end: string }): boolean {
  const s = parseHHMM(w.start);
  const e = parseHHMM(w.end);
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

export function hhmm(d: Date, tz: string): string {
  const m = localParts(d, tz).minutes;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const fullFormatters = new Map<string, Intl.DateTimeFormat>();
/** tz's wall clock at instant d, read as if it were UTC (epoch ms); minus d, that is tz's offset at d. */
function wallClockMs(d: Date, tz: string): number {
  let f = fullFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    fullFormatters.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(d)) p[part.type] = part.value;
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
}

/** An instant as tz's own wall clock with its offset: "2026-12-10T08:00:00-05:00". */
export function localIso(d: Date, tz: string): string {
  const wall = wallClockMs(d, tz);
  const offset = Math.round((wall - d.getTime()) / 60_000);
  const abs = Math.abs(offset);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${new Date(wall).toISOString().slice(0, 19)}${offset < 0 ? "-" : "+"}${two(Math.floor(abs / 60))}:${two(abs % 60)}`;
}

/** The instant at which tz's wall clock reads `date` (YYYY-MM-DD) plus `minutes`. Inside a DST gap: an instant beside it. */
export function instantOfLocal(date: string, minutes: number, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  const first = wall - (wallClockMs(new Date(wall), tz) - wall);
  return new Date(wall - (wallClockMs(new Date(first), tz) - first));
}

const addDays = (date: string, n: number): string => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * True when any moment of [start, end) is inside the daily window (spec §2.8, exact interval maths): every local day's
 * window becomes a UTC interval, intersected with [start, end). A window whose start equals its end covers the whole day,
 * as inWindow says.
 */
export function overlapsDailyWindow(start: Date, end: Date, w: { start: string; end: string }, tz: string): boolean {
  if (end.getTime() <= start.getTime()) return false;
  const s = parseHHMM(w.start);
  const e = parseHHMM(w.end);
  if (s === e) return true;
  const firstDay = localParts(start, tz).date;
  for (let k = -1; ; k++) {
    const day = addDays(firstDay, k);
    const ws = instantOfLocal(day, s, tz).getTime();
    if (ws >= end.getTime()) return false;
    const we = instantOfLocal(s < e ? day : addDays(day, 1), e, tz).getTime();
    if (we > start.getTime()) return true;
  }
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
