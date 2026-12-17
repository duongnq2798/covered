const dayKey = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

// Intl puts a narrow no-break space (U+202F) before AM/PM; speak it as a plain space.
const clock = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true })
    .format(d)
    .replace(/\u202f/g, " ")
    .replace(":00 ", " ");

export function formatShiftSpoken(start: Date, end: Date, now: Date, tz: string): string {
  const today = dayKey(now, tz);
  const tomorrow = dayKey(new Date(now.getTime() + 86_400_000), tz);
  const startDay = dayKey(start, tz);
  const label =
    startDay === today ? "today"
      : startDay === tomorrow ? "tomorrow"
        : new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(start);
  return `${label} ${clock(start, tz)} to ${clock(end, tz)}`;
}

export function formatClock(now: Date, tz: string): string {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(now);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true })
    .format(now)
    .replace(/\u202f/g, " ");
  return `${weekday} ${time}`;
}
