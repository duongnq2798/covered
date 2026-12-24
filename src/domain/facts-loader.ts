import type { Gender } from "../rules/catalog.js";
import type { CaregiverFacts, EvalFacts } from "../rules/facts.js";
import type { Db } from "./db.js";
import { OffersLedger, weekKey } from "./fairness.js";

type Row = Record<string, unknown>;
const json = (v: unknown): string[] => JSON.parse(String(v ?? "[]")) as string[];
/** The evaluator compares shift times as ISO strings, so always emit the canonical form. */
const iso = (v: unknown): string => new Date(String(v)).toISOString();

/** Everything evaluate() and rank() need for one shift, read in one go (inside the caller's transaction if any). */
export function loadEvalFacts(db: Db, i: { sandboxId: string; shiftId: string; calloutCaregiverId: string | null; now: Date; tz: string }): EvalFacts {
  const shift = db.prepare("SELECT * FROM shifts WHERE id = ? AND sandbox_id = ?").get(i.shiftId, i.sandboxId) as Row | undefined;
  if (!shift) throw new Error(`shift ${i.shiftId} not found`);
  const client = db.prepare("SELECT * FROM clients WHERE id = ?").get(String(shift.client_id)) as Row;
  const startAt = iso(shift.start_at);
  const endAt = iso(shift.end_at);
  const nowIso = i.now.toISOString();

  const cgRows = db.prepare("SELECT * FROM caregivers WHERE sandbox_id = ? AND kind = 'caregiver' ORDER BY id").all(i.sandboxId) as Row[];
  const creds = db.prepare(`SELECT c.caregiver_id, c.name, c.valid_until FROM credentials c
    JOIN caregivers g ON g.id = c.caregiver_id WHERE g.sandbox_id = ? ORDER BY c.caregiver_id, c.name`).all(i.sandboxId) as Row[];

  // Times are normalised in code (not compared in SQL) so a non-canonical stored form cannot skew overlap or recency.
  const assigned = db.prepare(`SELECT id, client_id, assignee_id, start_at, end_at FROM shifts
    WHERE sandbox_id = ? AND assignee_id IS NOT NULL AND status IN ('scheduled','covered') AND id != ?`).all(i.sandboxId, i.shiftId) as Row[];
  // A shift two people share counts for each of them, for their own hours only.
  const parts = db.prepare("SELECT p.shift_id, p.caregiver_id, p.start_at, p.end_at FROM shift_parts p JOIN shifts s ON s.id = p.shift_id WHERE s.sandbox_id = ?").all(i.sandboxId) as Row[];
  const worked = assigned.flatMap((s) => {
    const shared = parts.filter((p) => String(p.shift_id) === String(s.id));
    return shared.length ? shared.map((p) => ({ ...s, assignee_id: p.caregiver_id, start_at: p.start_at, end_at: p.end_at }) as Row) : [s];
  });
  const busy = worked
    .map((s) => ({ assignee: String(s.assignee_id), shiftId: String(s.id), startAt: iso(s.start_at), endAt: iso(s.end_at) }))
    .filter((s) => s.startAt < endAt && s.endAt > startAt)
    .sort((a, b) => (a.startAt < b.startAt ? -1 : a.startAt > b.startAt ? 1 : 0));
  const visitsBy = new Map<string, number>();
  for (const s of worked) {
    if (String(s.client_id) !== String(shift.client_id) || iso(s.end_at) > nowIso) continue;
    const a = String(s.assignee_id);
    visitsBy.set(a, (visitsBy.get(a) ?? 0) + 1);
  }
  const offers = new OffersLedger(db).forWeek(weekKey(i.now, i.tz));

  const caregivers = cgRows.map((r): CaregiverFacts => {
    const id = String(r.id);
    return {
      id, firstName: String(r.first_name), active: r.active === 1, callsOptIn: r.calls_opt_in === 1, callConsent: r.consent_at != null,
      gender: String(r.gender) as Gender, languages: json(r.languages), allergies: json(r.allergies), skills: json(r.skills),
      lat: Number(r.home_lat), lng: Number(r.home_lng), weeklyHoursScheduled: Number(r.weekly_hours_scheduled),
      credentials: creds.filter((c) => c.caregiver_id === id).map((c) => ({ name: String(c.name), validUntil: String(c.valid_until) })),
      busy: busy.filter((b) => b.assignee === id).map((b) => ({ shiftId: b.shiftId, startAt: b.startAt, endAt: b.endAt })),
      visitsWithClient: visitsBy.get(id) ?? 0,
      offersThisWeek: offers.get(id) ?? 0,
    };
  });

  return {
    shift: { id: String(shift.id), clientId: String(shift.client_id), startAt, endAt, calloutCaregiverId: i.calloutCaregiverId },
    client: {
      id: String(client.id), displayName: String(client.display_name), lat: Number(client.lat), lng: Number(client.lng),
      language: String(client.language), requiredSkills: json(client.required_skills),
    },
    caregivers,
  };
}

/** Facts for every scheduled shift starting in [from, to), each as if its assignee had called out (fragile-shift check). */
export function loadScheduledShiftFacts(db: Db, i: { sandboxId: string; from: Date; to: Date; now: Date; tz: string }): EvalFacts[] {
  const rows = db.prepare(`SELECT id, assignee_id FROM shifts WHERE sandbox_id = ? AND status = 'scheduled'
    AND start_at >= ? AND start_at < ? ORDER BY start_at, id`).all(i.sandboxId, i.from.toISOString(), i.to.toISOString()) as Row[];
  return rows.map((r) => loadEvalFacts(db, {
    sandboxId: i.sandboxId, shiftId: String(r.id), calloutCaregiverId: (r.assignee_id as string | null) ?? null, now: i.now, tz: i.tz,
  }));
}
