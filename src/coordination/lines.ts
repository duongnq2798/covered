import { localParts, WEEKDAYS } from "../rules/time.js";

// Fixed sentences the coordinator writes for the caller ticker and follow-up calls. No reason for the absence ever
// appears in a family line (spec §4.2 commitment 6).

/** "8 a.m.", "8:30 a.m.", "12 p.m." in agency time. */
export function spokenTime(iso: string, tz: string): string {
  const m = localParts(new Date(iso), tz).minutes;
  const h24 = Math.floor(m / 60);
  const min = m % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}${min ? `:${String(min).padStart(2, "0")}` : ""} ${h24 < 12 ? "a.m." : "p.m."}`;
}

/** How long a shift lasts, in words: "4 hours", "1 hour", "3 hours 30 minutes", "45 minutes". */
export function spokenLength(startIso: string, endIso: string): string {
  const total = Math.max(0, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hours = h ? `${h} hour${h === 1 ? "" : "s"}` : "";
  const minutes = m || !h ? `${m} minute${m === 1 ? "" : "s"}` : "";
  return [hours, minutes].filter(Boolean).join(" ");
}

/** "today", "tomorrow" or "on Friday", relative to `now` in agency time. */
export function dayWord(iso: string, now: Date, tz: string): string {
  const toUtcDay = (d: string) => { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, dd); };
  const shiftDay = toUtcDay(localParts(new Date(iso), tz).date);
  const diff = Math.round((shiftDay - toUtcDay(localParts(now, tz).date)) / 86_400_000);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  return `on ${WEEKDAYS[new Date(shiftDay).getUTCDay()]}`;
}

/** Ends a sentence once, even after "a.m.". */
const sentence = (s: string) => (s.endsWith(".") ? s : `${s}.`);

/** Two people sharing a shift, as it is said: "Rosa … from 8 a.m. to 10 a.m., then Minh until 12 p.m.". */
export interface SpokenSplit { first: string; from: string; handover: string; second: string; until: string }

export const lines = {
  coveringSplit: (p: SpokenSplit, client: string) => `${sentence(`${p.first} is covering ${client} from ${p.from} to ${p.handover}, then ${p.second} until ${p.until}`)} You're all set.`,
  familySplit: (callout: string, p: SpokenSplit, client: string, day: string) =>
    sentence(`${callout} can't make it ${day}, so ${p.first} will be with ${client} from ${p.from} to ${p.handover}, then ${p.second} until ${p.until}`),
  callbackSplit: (p: SpokenSplit, client: string) => `${sentence(`Good news: ${p.first} is covering ${client} from ${p.from} to ${p.handover}, then ${p.second} until ${p.until}`)} You're all set.`,
  /** Someone who offered part of a shift and hung up: another person can do the rest. Names nobody else. */
  partBooked: (who: string, client: string, day: string, from: string, to: string) =>
    sentence(`Good news, ${who}: someone can do the rest, so you're booked for ${client} ${day} from ${from} to ${to}`),
  covering: (winner: string, client: string, time: string) => `${sentence(`${winner} is covering ${client} at ${time}`)} You're all set.`,
  family: (callout: string, winner: string, client: string, day: string, time: string) =>
    sentence(`${callout} can't make it ${day}, so ${winner} will be with ${client} at ${time}`),
  callback: (winner: string, client: string, time: string) => `${sentence(`Good news: ${winner} is covering ${client} at ${time}`)} You're all set.`,
  /** The caregiver booked after a hold hung up on "I'll call you right back": this is that call. No address, no absence reason. */
  replacement: (who: string, scheduler: string, client: string, day: string, time: string, via: "approval" | "timeout") =>
    sentence(`Good news, ${who}: ${via === "approval" ? `${scheduler} confirmed it` : "no one objected in time"}, so you're booked for ${client} ${day} at ${time}`),
  /** A held caregiver whose hold ended for any reason. */
  holdEnded: (who: string, client: string) => `Thanks for saying yes, ${who}. ${client}'s shift won't go ahead with you after all, so you're free.`,
  confirming: (who: string, scheduler: string) => `${who} said yes; I'm confirming with ${scheduler}.`,
  escalated: (scheduler: string) => `I've passed this to ${scheduler}, who will take it from here.`,
  partOnly: (scheduler: string) => `Nobody can take the whole shift, but someone can do part of it. I've passed this to ${scheduler}, who will take it from here.`,
  approvalPending: (who: string, scheduler: string) => `${who} said yes and is waiting for ${scheduler}'s okay; I've passed this to ${scheduler}.`,
  spendCeiling: (scheduler: string) => `I can't place any more calls today, so I've passed this to ${scheduler}.`,
  lateCallout: (scheduler: string) => `Your shift has already started, so I've passed this straight to ${scheduler} instead of calling around.`,
};
