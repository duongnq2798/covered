/** "0:38", "12:05", "1:02:03": whole seconds, never negative. Mono, tabular (machine voice). */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** For <time dateTime>. */
export function isoDuration(ms: number): string {
  return `PT${Math.max(0, Math.floor(ms / 1000))}S`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** "5:02 a.m." (or "5:02:18 a.m.") in the given time zone; the space before a.m. is a no-break space (U+00A0). */
export function clockTime(iso: string, tz: string, o: { seconds?: boolean } = {}): string {
  const key = `${tz}|${o.seconds ? 1 : 0}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", second: o.seconds ? "2-digit" : undefined, hour12: true });
    formatters.set(key, f);
  }
  const parts = Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  const time = `${parts.hour}:${parts.minute}${o.seconds ? `:${parts.second}` : ""}`;
  return `${time}\u00A0${parts.dayPeriod?.toUpperCase() === "PM" ? "p.m." : "a.m."}`;
}

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}
