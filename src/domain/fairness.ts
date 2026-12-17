import { localParts } from "../rules/time.js";
import type { Db } from "./db.js";

/** ISO 8601 week ("2026-W50") of the agency-local calendar date. */
export function weekKey(d: Date, tz: string): string {
  const [y, m, day] = localParts(d, tz).date.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, day));
  const dow = (t.getUTCDay() + 6) % 7; // Monday = 0
  t.setUTCDate(t.getUTCDate() - dow + 3); // the Thursday of this week decides the ISO year
  const isoYear = t.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const week = 1 + Math.round(((t.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

/** Offers per caregiver per ISO week (spec §5.3 fairness rotation, §7 offers_ledger). */
export class OffersLedger {
  constructor(private readonly db: Db) {}

  count(caregiverId: string, week: string): number {
    const r = this.db.prepare("SELECT count FROM offers_ledger WHERE caregiver_id = ? AND week = ?").get(caregiverId, week) as { count: number } | undefined;
    return r?.count ?? 0;
  }

  forWeek(week: string): Map<string, number> {
    const rows = this.db.prepare("SELECT caregiver_id, count FROM offers_ledger WHERE week = ?").all(week) as { caregiver_id: string; count: number }[];
    return new Map(rows.map((r) => [r.caregiver_id, r.count]));
  }

  /** Gives back one offer (a call the carrier refused before it was ever placed). Never below zero. */
  decrement(caregiverId: string, week: string): void {
    this.db.prepare("UPDATE offers_ledger SET count = MAX(count - 1, 0) WHERE caregiver_id = ? AND week = ?").run(caregiverId, week);
  }

  increment(caregiverId: string, week: string): void {
    this.db.prepare(`INSERT INTO offers_ledger (caregiver_id, week, count) VALUES (?, ?, 1)
      ON CONFLICT(caregiver_id, week) DO UPDATE SET count = count + 1`).run(caregiverId, week);
  }
}
