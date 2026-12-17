import { inTransaction, type Db } from "../src/domain/db.js";
import { RulesRepo } from "../src/domain/rules-repo.js";
import type { Rule } from "../src/rules/catalog.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function roundUpToHour(d: Date): Date {
  return new Date(Math.ceil(d.getTime() / HOUR) * HOUR);
}

// A believable, fully synthetic agency (spec §11 phase 2a). Phone numbers follow the fictional +1555010xxxx pattern.
// Lan's number may be replaced by the owner's own phone (DEMO_CALLER_PHONE), and for a live run so may Minh's, Rosa's,
// Grace's, Dana's and Sofia's (DEMO_PHONE_*, db/demo-phones.ts).
type CaregiverSeed = [
  id: string, firstName: string, phoneSuffix: string, gender: string, languages: string[], allergies: string[], skills: string[],
  lat: number, lng: number, weeklyHours: number, active: 0 | 1, callsOptIn: 0 | 1, preferredLanguage: string,
];
const PC = "personal_care";
const MEDS = "meds_reminder";
const HOYER = "hoyer_lift";

/** The demo agency's fictional number for the seed's people: `+1555010` and a four-digit suffix. */
export const fictionalPhone = (suffix: string): string => `+1555010${suffix}`;
/** Dana, the demo agency's on-call scheduler. */
export const SEED_SCHEDULER_PHONE = fictionalPhone("0009");

export const SEED_CAREGIVERS: CaregiverSeed[] = [
  ["cg_lan", "Lan", "0001", "female", ["en", "vi"], [], [PC], 42.651, -73.755, 28, 1, 1, "en-US"],
  ["cg_minh", "Minh", "0002", "male", ["en", "vi"], [], [PC, MEDS], 42.66, -73.77, 24, 1, 1, "en-US"],
  ["cg_rosa", "Rosa", "0003", "female", ["en", "es"], [], [PC, HOYER], 42.7, -73.8, 30, 1, 1, "en-US"],
  ["cg_grace", "Grace", "0004", "female", ["es", "en"], [], [PC], 42.64, -73.74, 16, 1, 1, "es-US"],
  ["cg_tuan", "Tuan", "0005", "male", ["en", "vi"], [], [PC, MEDS], 42.67, -73.76, 38, 1, 1, "en-US"],
  ["cg_amara", "Amara", "0010", "female", ["en"], ["dog"], [PC], 42.662, -73.752, 20, 1, 1, "en-US"],
  ["cg_beatriz", "Beatriz", "0011", "female", ["es", "en"], [], [PC, HOYER], 42.645, -73.765, 18, 1, 1, "es-US"],
  ["cg_chloe", "Chloe", "0012", "female", ["en"], [], [PC], 42.658, -73.749, 22, 1, 1, "en-US"],
  ["cg_daniel", "Daniel", "0013", "male", ["en"], [], [PC], 42.652, -73.771, 12, 0, 1, "en-US"],
  ["cg_hana", "Hana", "0014", "female", ["en", "ko"], [], [PC], 42.661, -73.766, 14, 1, 0, "en-US"],
  ["cg_esther", "Esther", "0015", "female", ["en"], [], [PC, MEDS], 42.8, -73.9, 26, 1, 1, "en-US"],
  ["cg_fatima", "Fatima", "0016", "female", ["en", "ar"], [], [PC, MEDS], 42.6, -73.84, 15, 1, 1, "en-US"],
  ["cg_gabriel", "Gabriel", "0017", "male", ["en", "es"], [], [PC, HOYER], 42.73, -73.68, 20, 1, 1, "en-US"],
  ["cg_ivan", "Ivan", "0018", "male", ["en", "ru"], [], [PC], 42.58, -73.7, 32, 1, 1, "en-US"],
  ["cg_jamal", "Jamal", "0019", "male", ["en"], [], [PC, MEDS], 42.76, -73.79, 36, 1, 1, "en-US"],
  ["cg_keisha", "Keisha", "0020", "female", ["en"], ["cat"], [PC], 42.57, -73.8, 25, 1, 1, "en-US"],
  ["cg_linh", "Linh", "0021", "female", ["vi", "en"], [], [PC], 42.62, -73.86, 10, 1, 1, "vi-VN"],
  ["cg_mei", "Mei", "0022", "female", ["zh", "en"], [], [PC, MEDS], 42.74, -73.83, 22, 1, 1, "en-US"],
  ["cg_nadia", "Nadia", "0023", "female", ["en", "fr"], ["smoke"], [PC], 42.69, -73.66, 18, 1, 1, "en-US"],
  ["cg_omar", "Omar", "0024", "male", ["en", "ar"], [], [PC], 42.55, -73.76, 28, 1, 1, "en-US"],
  ["cg_priya", "Priya", "0025", "female", ["en"], [], [PC, HOYER], 42.78, -73.72, 16, 1, 1, "en-US"],
  ["cg_quinn", "Quinn", "0026", "nonbinary", ["en"], [], [PC], 42.71, -73.92, 20, 1, 1, "en-US"],
  ["cg_rafael", "Rafael", "0027", "male", ["es", "en"], [], [PC, MEDS], 42.59, -73.68, 30, 1, 1, "es-US"],
  ["cg_teresa", "Teresa", "0028", "female", ["en", "pl"], [], [PC], 42.77, -73.86, 24, 1, 1, "en-US"],
  ["cg_uma", "Uma", "0029", "female", ["en"], ["dog", "cat"], [PC], 42.63, -73.9, 12, 1, 1, "en-US"],
];

/** Minh's fictional number, as the seed gives it: a phone run's Minh gets it back when the run ends. */
export const seedMinhPhone = (): string => fictionalPhone(SEED_CAREGIVERS.find(([id]) => id === "cg_minh")![2]);

type ClientSeed = [id: string, name: string, street: string, address: string, lat: number, lng: number, skills: string[], language: string, pre: string, post: string];
export const SEED_CLIENTS: ClientSeed[] = [
  ["cl_alvarez", "Mrs. Alvarez", "Pine Street", "214 Pine Street", 42.655, -73.76, [PC], "en-US",
    "Friendly dog named Biscuit. Needs help with breakfast and a medication reminder.",
    "Key is in the lockbox; the office gives the code. She prefers tea, not coffee."],
  ["cl_okafor", "Mr. Okafor", "Elm Avenue", "38 Elm Avenue", 42.662, -73.781, [PC, MEDS], "en-US",
    "Uses a walker. Lunch preparation and a short walk outside if the weather is good.",
    "Ring twice; he takes a moment to reach the door. Medication list is on the fridge."],
  ["cl_chen", "Mrs. Chen", "Maple Court", "9 Maple Court", 42.735, -73.82, [PC], "zh-CN",
    "Speaks Mandarin only. Light housekeeping and a walk to the garden.",
    "Her granddaughter leaves a note on the kitchen table each morning."],
  ["cl_brennan", "Mr. Brennan", "Hudson Terrace", "120 Hudson Terrace", 42.69, -73.74, [PC, HOYER], "en-US",
    "Needs a hoyer lift for transfers. Bathing and dressing.",
    "The lift sling hangs behind the bedroom door."],
  ["cl_silva", "Mrs. Silva", "Cedar Lane", "57 Cedar Lane", 42.61, -73.79, [PC], "es-US",
    "Prefers Spanish. Breakfast, meds reminder, and company for her morning show.",
    "Her husband Marco is usually home and can let you in."],
  ["cl_novak", "Mr. Novak", "Birch Road", "402 Birch Road", 42.67, -73.71, [PC], "en-US",
    "Two indoor cats. Lunch and a short walk.",
    "Spare key with the neighbour at 400 Birch Road."],
  ["cl_haddad", "Mrs. Haddad", "Willow Way", "15 Willow Way", 42.64, -73.83, [PC, MEDS], "en-US",
    "Diabetic diet. Meds reminder at noon.",
    "Glucose meter is in the top kitchen drawer."],
  ["cl_johansson", "Mr. Johansson", "Spruce Street", "88 Spruce Street", 42.72, -73.77, [PC], "en-US",
    "Smokes on the porch. Help with errands and dinner.",
    "Grocery list is on the fridge."],
  ["cl_rossi", "Mrs. Rossi", "Larkmoor Lane", "301 Larkmoor Lane", 42.657, -73.75, [PC], "en-US",
    "Recovering from a hip replacement. Light exercise and lunch.",
    "Exercise sheet from the physio is on the coffee table."],
  ["cl_kowalski", "Mr. Kowalski", "Fernhollow Avenue", "640 Fernhollow Avenue", 42.63, -73.78, [PC], "en-US",
    "Prefers a male caregiver. Shaving and showering help.",
    "Towels are in the hall closet."],
  ["cl_thompson", "Ms. Thompson", "Quillon Street", "77 Quillon Street", 42.65, -73.69, [PC], "en-US",
    "Early-stage memory loss. Breakfast and a morning walk.",
    "Her daily planner is by the phone; please write what you did."],
  ["cl_nguyen", "Mr. Nguyen", "Quail Street", "19 Quail Street", 42.66, -73.79, [PC], "vi-VN",
    "Speaks Vietnamese. Lunch and a meds reminder.",
    "Rice cooker is on a timer; leave it on."],
];

export const SEED_CONTACTS: [id: string, clientId: string, name: string, phoneSuffix: string, relation: string][] = [
  ["ct_sofia", "cl_alvarez", "Sofia", "0040", "daughter"],
  ["ct_david", "cl_okafor", "David", "0041", "son"],
  ["ct_lily", "cl_chen", "Lily", "0042", "granddaughter"],
  ["ct_marco", "cl_silva", "Marco", "0043", "husband"],
];

/** Rules version 1 of the demo agency (spec §5.1 catalog). */
export const SEED_RULES: Rule[] = [
  { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "auto", timeoutMinutes: 10, onTimeout: "keep_waiting" } },
  { id: "r_waves", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 3, maxWaves: 2, ringTimeoutSeconds: 25, escalateAfterMinutes: 8, urgencyScaling: true } },
  { id: "r_quiet", scope: "agency", subjectId: null, type: "quiet_hours", params: { window: { start: "21:00", end: "06:00" }, urgentWithinHours: 4 } },
  { id: "r_overtime", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode: "ask" } },
  { id: "r_cpr", scope: "agency", subjectId: null, type: "credential_required", params: { credentials: ["CPR"] } },
  { id: "r_alvarez_dog", scope: "client", subjectId: "cl_alvarez", type: "hazard_exclusion", params: { hazards: ["dog"] } },
  { id: "r_alvarez_family", scope: "client", subjectId: "cl_alvarez", type: "family_notification", params: { enabled: true, contactId: "ct_sofia" } },
  { id: "r_chen_lang", scope: "client", subjectId: "cl_chen", type: "language_required", params: { languages: ["zh"] } },
  { id: "r_silva_lang", scope: "client", subjectId: "cl_silva", type: "language_required", params: { languages: ["es"] } },
  { id: "r_novak_cat", scope: "client", subjectId: "cl_novak", type: "hazard_exclusion", params: { hazards: ["cat"] } },
  { id: "r_johansson_smoke", scope: "client", subjectId: "cl_johansson", type: "hazard_exclusion", params: { hazards: ["smoke"] } },
  { id: "r_kowalski_gender", scope: "client", subjectId: "cl_kowalski", type: "caregiver_gender", params: { allowed: ["male"] } },
  { id: "r_linh_quiet", scope: "caregiver", subjectId: "cg_linh", type: "quiet_hours", params: { window: { start: "20:00", end: "08:00" }, urgentWithinHours: 0 } },
];

export const SANDBOX_TABLE_DELETES = [
  "DELETE FROM turns WHERE call_id IN (SELECT id FROM calls WHERE sandbox_id = ?)",
  "DELETE FROM tool_calls WHERE call_id IN (SELECT id FROM calls WHERE sandbox_id = ?)",
  "DELETE FROM followups WHERE sandbox_id = ?",
  "DELETE FROM events WHERE sandbox_id = ?",
  "DELETE FROM calls WHERE sandbox_id = ?",
  "DELETE FROM decision_traces WHERE sandbox_id = ?",
  "DELETE FROM proposed_rules WHERE sandbox_id = ?",
  "DELETE FROM rules WHERE sandbox_id = ?",
  "DELETE FROM rule_versions WHERE sandbox_id = ?",
  "DELETE FROM partial_offers WHERE campaign_id IN (SELECT id FROM campaigns WHERE sandbox_id = ?)",
  "DELETE FROM attempts WHERE campaign_id IN (SELECT id FROM campaigns WHERE sandbox_id = ?)",
  "DELETE FROM campaigns WHERE sandbox_id = ?",
  "DELETE FROM shifts WHERE sandbox_id = ?",
  "DELETE FROM client_contacts WHERE client_id IN (SELECT id FROM clients WHERE sandbox_id = ?)",
  "DELETE FROM clients WHERE sandbox_id = ?",
  "DELETE FROM demo_bindings WHERE sandbox_id = ?",
  "DELETE FROM credentials WHERE caregiver_id IN (SELECT id FROM caregivers WHERE sandbox_id = ?)",
  "DELETE FROM offers_ledger WHERE caregiver_id IN (SELECT id FROM caregivers WHERE sandbox_id = ?)",
  "DELETE FROM caregivers WHERE sandbox_id = ?",
  "DELETE FROM sandboxes WHERE id = ?",
];

export const seedId = (prefix: string, id: string): string => `${prefix}${id}`;

/** A seed rule whose subject and referenced ids live in a prefixed copy of the agency. Rule ids are per sandbox already. */
function prefixRule(r: Rule, p: (id: string) => string): Rule {
  const params = r.params as Record<string, unknown>;
  const next = { ...params };
  if (typeof params.contactId === "string") next.contactId = p(params.contactId);
  return { ...r, subjectId: r.subjectId === null ? null : p(r.subjectId), params: next } as Rule;
}

export function seedSandbox(
  db: Db,
  opts: { sandboxId: string; now: Date; callerPhone?: string; idPrefix?: string; kind?: "demo" | "judge" | "agency" },
): void {
  const sb = opts.sandboxId;
  const p = (id: string) => seedId(opts.idPrefix ?? "", id);
  const kind = opts.kind ?? "demo";
  const iso = (d: Date) => d.toISOString();
  const start1 = roundUpToHour(new Date(opts.now.getTime() + 2 * HOUR));
  const start2 = new Date(start1.getTime() + 30 * HOUR);
  const tomorrow = new Date(start1.getTime() + DAY);

  inTransaction(db, () => {
    for (const sql of SANDBOX_TABLE_DELETES) db.prepare(sql).run(sb);
    db.prepare("INSERT INTO sandboxes (id, kind, created_at) VALUES (?, ?, ?)").run(sb, kind, iso(opts.now));

    const cg = db.prepare(`INSERT INTO caregivers
      (id, sandbox_id, kind, first_name, phone, skills, home_lat, home_lng, preferred_language, weekly_hours_scheduled, active, calls_opt_in, gender, languages, allergies)
      VALUES (?, ?, 'caregiver', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const [id, name, suffix, gender, langs, allergies, skills, lat, lng, hours, active, optIn, pref] of SEED_CAREGIVERS) {
      const phone = id === "cg_lan" && opts.callerPhone ? opts.callerPhone : fictionalPhone(suffix);
      cg.run(p(id), sb, name, phone, JSON.stringify(skills), lat, lng, pref, hours, active, optIn, gender, JSON.stringify(langs), JSON.stringify(allergies));
    }
    db.prepare(`INSERT INTO caregivers (id, sandbox_id, kind, first_name, phone, skills, home_lat, home_lng, preferred_language, weekly_hours_scheduled, reliability)
      VALUES (?, ?, 'scheduler', 'Dana', ?, '[]', 42.65, -73.75, 'en-US', 0, 1)`).run(p("st_dana"), sb, SEED_SCHEDULER_PHONE);

    // Fictional demo people: consent is the seed's (spec §2.7). A real roster records consent at onboarding (Plan 3).
    db.prepare("UPDATE caregivers SET consent_at = ?, consent_source = 'seed' WHERE sandbox_id = ? AND kind = 'caregiver'").run(iso(opts.now), sb);

    const cred = db.prepare("INSERT INTO credentials (caregiver_id, name, valid_until) VALUES (?, ?, ?)");
    for (const [id] of SEED_CAREGIVERS) {
      cred.run(p(id), "CPR", id === "cg_beatriz" ? "2026-11-30" : "2027-09-30");
      if (["cg_minh", "cg_rosa", "cg_mei", "cg_priya"].includes(id)) cred.run(p(id), "HHA", "2028-01-31");
    }

    const cl = db.prepare(`INSERT INTO clients
      (id, sandbox_id, display_name, street, full_address, lat, lng, required_skills, language, notes_pre_accept, notes_post_accept)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const [id, name, street, address, lat, lng, skills, lang, pre, post] of SEED_CLIENTS) {
      cl.run(p(id), sb, name, street, address, lat, lng, JSON.stringify(skills), lang, pre, post);
    }
    const ct = db.prepare("INSERT INTO client_contacts (id, client_id, name, phone, relation) VALUES (?, ?, ?, ?, ?)");
    for (const [id, clientId, name, suffix, relation] of SEED_CONTACTS) ct.run(p(id), p(clientId), name, fictionalPhone(suffix), relation);

    const sh = db.prepare(`INSERT INTO shifts (id, sandbox_id, client_id, start_at, end_at, assignee_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'scheduled')`);
    const shift = (id: string, client: string, start: Date, hours: number, who: string) =>
      sh.run(p(id), sb, p(client), iso(start), iso(new Date(start.getTime() + hours * HOUR)), p(who));
    shift("sh_lan_1", "cl_alvarez", start1, 4, "cg_lan");
    shift("sh_lan_2", "cl_okafor", start2, 4, "cg_lan");
    shift("sh_chloe_rossi", "cl_rossi", start1, 4, "cg_chloe");
    for (let i = 1; i <= 6; i++) shift(`sh_hist_minh_${i}`, "cl_alvarez", new Date(start1.getTime() - i * 7 * DAY), 4, "cg_minh");
    for (let i = 1; i <= 3; i++) shift(`sh_hist_rosa_${i}`, "cl_okafor", new Date(start1.getTime() - i * 7 * DAY + 4 * HOUR), 4, "cg_rosa");
    for (let i = 1; i <= 2; i++) shift(`sh_hist_grace_${i}`, "cl_silva", new Date(start1.getTime() - i * 7 * DAY - 3 * HOUR), 3, "cg_grace");
    const tomorrowShifts: [string, string, string][] = [
      ["sh_chen_1", "cl_chen", "cg_mei"], ["sh_brennan_1", "cl_brennan", "cg_rosa"], ["sh_silva_1", "cl_silva", "cg_grace"],
      ["sh_novak_1", "cl_novak", "cg_jamal"], ["sh_haddad_1", "cl_haddad", "cg_fatima"], ["sh_johansson_1", "cl_johansson", "cg_priya"],
      ["sh_rossi_1", "cl_rossi", "cg_chloe"], ["sh_kowalski_1", "cl_kowalski", "cg_gabriel"], ["sh_thompson_1", "cl_thompson", "cg_teresa"],
      ["sh_nguyen_1", "cl_nguyen", "cg_linh"],
    ];
    for (const [id, client, who] of tomorrowShifts) shift(id, client, tomorrow, 4, who);

    new RulesRepo(db).commit({ sandboxId: sb, rules: SEED_RULES.map((r) => prefixRule(r, p)), author: "seed", note: "Northfield Home Care starting rules", now: opts.now });
  });
}
