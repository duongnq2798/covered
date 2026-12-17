import { beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "../../src/domain/db.js";
import { loadEvalFacts } from "../../src/domain/facts-loader.js";
import { OffersLedger } from "../../src/domain/fairness.js";

const NOW = new Date("2026-12-10T10:02:00Z");
let db: Db;

beforeAll(() => {
  db = openDb(":memory:");
  db.exec(`
    INSERT INTO sandboxes (id, kind, created_at) VALUES ('sb', 'demo', '2026-12-01T00:00:00Z');
    INSERT INTO caregivers (id, sandbox_id, kind, first_name, phone, skills, home_lat, home_lng, weekly_hours_scheduled, calls_opt_in, active, gender, languages, allergies)
      VALUES ('cg_b', 'sb', 'caregiver', 'Bea', '+15550100090', '["personal_care"]', 42.6, -73.7, 12, 0, 1, 'female', '["en","es"]', '["dog"]'),
             ('cg_a', 'sb', 'caregiver', 'Al', '+15550100091', '[]', 42.7, -73.8, 30, 1, 0, 'male', '["en"]', '[]'),
             ('st_x', 'sb', 'scheduler', 'Sam', '+15550100092', '[]', 0, 0, 0, 1, 1, 'female', '["en"]', '[]');
    INSERT INTO clients (id, sandbox_id, display_name, street, full_address, lat, lng, required_skills, language)
      VALUES ('cl_1', 'sb', 'Mrs. One', 'Oak St', '1 Oak St', 42.65, -73.75, '["personal_care"]', 'es-US');
    INSERT INTO shifts (id, sandbox_id, client_id, start_at, end_at, assignee_id, status) VALUES
      ('sh_open', 'sb', 'cl_1', '2026-12-10T13:00:00.000Z', '2026-12-10T17:00:00.000Z', NULL, 'open'),
      ('sh_clash', 'sb', 'cl_1', '2026-12-10T16:00:00.000Z', '2026-12-10T18:00:00.000Z', 'cg_b', 'scheduled'),
      ('sh_cancelled', 'sb', 'cl_1', '2026-12-10T13:00:00.000Z', '2026-12-10T14:00:00.000Z', 'cg_a', 'cancelled'),
      ('sh_past1', 'sb', 'cl_1', '2026-12-03T13:00:00.000Z', '2026-12-03T17:00:00.000Z', 'cg_b', 'scheduled'),
      ('sh_past2', 'sb', 'cl_1', '2026-11-26T13:00:00.000Z', '2026-11-26T17:00:00.000Z', 'cg_b', 'covered');
    INSERT INTO credentials (caregiver_id, name, valid_until) VALUES ('cg_b', 'CPR', '2027-01-31');
  `);
  const ledger = new OffersLedger(db);
  ledger.increment("cg_b", "2026-W50");
  ledger.increment("cg_b", "2026-W49");
});

describe("loadEvalFacts", () => {
  it("loads the shift, client and every caregiver (never the scheduler) as plain JSON facts", () => {
    const f = loadEvalFacts(db, { sandboxId: "sb", shiftId: "sh_open", calloutCaregiverId: "cg_z", now: NOW, tz: "America/New_York" });
    expect(f.shift).toEqual({ id: "sh_open", clientId: "cl_1", startAt: "2026-12-10T13:00:00.000Z", endAt: "2026-12-10T17:00:00.000Z", calloutCaregiverId: "cg_z" });
    expect(f.client).toEqual({ id: "cl_1", displayName: "Mrs. One", lat: 42.65, lng: -73.75, language: "es-US", requiredSkills: ["personal_care"] });
    expect(f.caregivers.map((c) => c.id)).toEqual(["cg_a", "cg_b"]);
    expect(f.caregivers[1]).toEqual({
      id: "cg_b", firstName: "Bea", active: true, callsOptIn: false, callConsent: false, gender: "female", languages: ["en", "es"], allergies: ["dog"],
      skills: ["personal_care"], lat: 42.6, lng: -73.7, weeklyHoursScheduled: 12,
      credentials: [{ name: "CPR", validUntil: "2027-01-31" }],
      busy: [{ shiftId: "sh_clash", startAt: "2026-12-10T16:00:00.000Z", endAt: "2026-12-10T18:00:00.000Z" }],
      visitsWithClient: 2, offersThisWeek: 1,
    });
    expect(f.caregivers[0]).toMatchObject({ active: false, busy: [], visitsWithClient: 0, offersThisWeek: 0, credentials: [] });
    expect(JSON.parse(JSON.stringify(f))).toEqual(f);
  });

  it("throws for a shift outside the sandbox", () => {
    expect(() => loadEvalFacts(db, { sandboxId: "other", shiftId: "sh_open", calloutCaregiverId: null, now: NOW, tz: "UTC" })).toThrow(/shift sh_open not found/);
  });
});
