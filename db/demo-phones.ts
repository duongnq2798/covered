import { inTransaction, type Db } from "../src/domain/db.js";
import { fictionalPhone, SEED_CAREGIVERS, SEED_CONTACTS, SEED_SCHEDULER_PHONE } from "./seed.js";

// For a live run the demo people need phones Twilio can reach. The owner writes their own numbers into the server's
// .env (an agent never types them); every boot puts them on the demo sandbox. A person with no setting has the
// seed's fictional +1555010xxxx number again, so the sandbox always matches the settings.

const caregiverPhone = (id: string): string => {
  const row = SEED_CAREGIVERS.find((c) => c[0] === id);
  if (!row) throw new Error(`no seed caregiver ${id}`);
  return fictionalPhone(row[2]);
};
const contactPhone = (id: string): string => {
  const row = SEED_CONTACTS.find((c) => c[0] === id);
  if (!row) throw new Error(`no seed contact ${id}`);
  return fictionalPhone(row[3]);
};

/** Each demo person a live run calls (or is called by), in the order a run meets them. */
export const DEMO_PEOPLE = [
  { setting: "DEMO_CALLER_PHONE", name: "Lan", table: "caregivers", id: "cg_lan", fictional: caregiverPhone("cg_lan") },
  { setting: "DEMO_PHONE_MINH", name: "Minh", table: "caregivers", id: "cg_minh", fictional: caregiverPhone("cg_minh") },
  { setting: "DEMO_PHONE_ROSA", name: "Rosa", table: "caregivers", id: "cg_rosa", fictional: caregiverPhone("cg_rosa") },
  { setting: "DEMO_PHONE_GRACE", name: "Grace", table: "caregivers", id: "cg_grace", fictional: caregiverPhone("cg_grace") },
  { setting: "DEMO_PHONE_DANA", name: "Dana", table: "caregivers", id: "st_dana", fictional: SEED_SCHEDULER_PHONE },
  { setting: "DEMO_PHONE_SOFIA", name: "Sofia", table: "client_contacts", id: "ct_sofia", fictional: contactPhone("ct_sofia") },
] as const;

export type DemoPhoneSetting = (typeof DEMO_PEOPLE)[number]["setting"];
export type DemoPhones = Partial<Record<DemoPhoneSetting, string | undefined>>;

/** What is wrong with the settings, naming settings and never a number. Empty when they can be applied. */
export function demoPhoneProblems(phones: DemoPhones, twilioNumber: string): string[] {
  const out: string[] = [];
  const set = DEMO_PEOPLE.filter((p) => phones[p.setting]);
  for (const [i, a] of set.entries()) {
    const twin = set.slice(i + 1).find((b) => phones[b.setting] === phones[a.setting]);
    if (twin) out.push(`${a.setting} and ${twin.setting} are the same number: each demo person needs a phone of their own, or calls to one would ring the other.`);
    if (twilioNumber && phones[a.setting] === twilioNumber) {
      out.push(`${a.setting} is the agency's own Twilio number (TWILIO_PHONE_NUMBER): a demo person needs a phone of their own.`);
    }
  }
  return out;
}

/**
 * Puts the set numbers on the demo people of one sandbox (unprefixed ids, as the demo sandbox has) and the fictional
 * number on everyone else in DEMO_PEOPLE. Returns the names now on a real phone. Throws, changing nothing, on bad settings.
 */
export function applyDemoPhones(db: Db, o: { sandboxId: string; phones: DemoPhones; twilioNumber: string }): string[] {
  const problems = demoPhoneProblems(o.phones, o.twilioNumber);
  if (problems.length > 0) throw new Error(`demo phones: ${problems.join(" ")}`);
  const update = (table: string, phone: string, id: string) => {
    // client_contacts has no sandbox column: its client must belong to this sandbox.
    const scope = table === "caregivers" ? "sandbox_id = ?" : "client_id IN (SELECT id FROM clients WHERE sandbox_id = ?)";
    db.prepare(`UPDATE ${table} SET phone = ? WHERE id = ? AND ${scope}`).run(phone, id, o.sandboxId);
  };
  inTransaction(db, () => {
    // caregivers has a unique (sandbox, phone) index: clear every demo person first, so a swap never meets itself.
    for (const p of DEMO_PEOPLE) update(p.table, `pending:${p.id}`, p.id);
    for (const p of DEMO_PEOPLE) update(p.table, o.phones[p.setting] || p.fictional, p.id);
  });
  return DEMO_PEOPLE.filter((p) => o.phones[p.setting]).map((p) => p.name);
}
