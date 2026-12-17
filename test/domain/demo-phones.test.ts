import { describe, expect, it } from "vitest";
import { applyDemoPhones, demoPhoneProblems } from "../../db/demo-phones.js";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const TWILIO = "+15550001111";
// Test numbers only: Vietnamese mobile-shaped, never dialed.
const PHONES = {
  DEMO_CALLER_PHONE: "+84900000001",
  DEMO_PHONE_MINH: "+84900000002",
  DEMO_PHONE_ROSA: "+84900000003",
  DEMO_PHONE_GRACE: "+84900000004",
  DEMO_PHONE_DANA: "+84900000009",
  DEMO_PHONE_SOFIA: "+84900000040",
};

const seeded = () => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  return db;
};
const caregiverPhone = (db: ReturnType<typeof openDb>, id: string, sb = "demo") =>
  (db.prepare("SELECT phone FROM caregivers WHERE sandbox_id = ? AND id = ?").get(sb, id) as { phone: string }).phone;
const contactPhone = (db: ReturnType<typeof openDb>, id: string) =>
  (db.prepare("SELECT phone FROM client_contacts WHERE id = ?").get(id) as { phone: string }).phone;

describe("applyDemoPhones (the owner's own phones on the demo people, for a live run)", () => {
  it("puts each set number on its person and returns the names that now have a real phone", () => {
    const db = seeded();
    expect(applyDemoPhones(db, { sandboxId: "demo", phones: PHONES, twilioNumber: TWILIO })).toEqual(["Lan", "Minh", "Rosa", "Grace", "Dana", "Sofia"]);
    expect(caregiverPhone(db, "cg_lan")).toBe("+84900000001");
    expect(caregiverPhone(db, "cg_minh")).toBe("+84900000002");
    expect(caregiverPhone(db, "cg_rosa")).toBe("+84900000003");
    expect(caregiverPhone(db, "cg_grace")).toBe("+84900000004");
    expect(caregiverPhone(db, "st_dana")).toBe("+84900000009");
    expect(contactPhone(db, "ct_sofia")).toBe("+84900000040");
  });

  it("a person with no setting keeps, or goes back to, the fictional number", () => {
    const db = seeded();
    applyDemoPhones(db, { sandboxId: "demo", phones: PHONES, twilioNumber: TWILIO });
    expect(applyDemoPhones(db, { sandboxId: "demo", phones: { DEMO_PHONE_MINH: "+84900000002" }, twilioNumber: TWILIO })).toEqual(["Minh"]);
    expect(caregiverPhone(db, "cg_minh")).toBe("+84900000002");
    expect(caregiverPhone(db, "cg_lan")).toBe("+15550100001");
    expect(caregiverPhone(db, "cg_rosa")).toBe("+15550100003");
    expect(caregiverPhone(db, "cg_grace")).toBe("+15550100004");
    expect(caregiverPhone(db, "st_dana")).toBe("+15550100009");
    expect(contactPhone(db, "ct_sofia")).toBe("+15550100040");
  });

  it("two people can swap phones (the unique phone index never sees a duplicate on the way)", () => {
    const db = seeded();
    applyDemoPhones(db, { sandboxId: "demo", phones: { DEMO_PHONE_MINH: "+84900000002", DEMO_PHONE_ROSA: "+84900000003" }, twilioNumber: TWILIO });
    applyDemoPhones(db, { sandboxId: "demo", phones: { DEMO_PHONE_MINH: "+84900000003", DEMO_PHONE_ROSA: "+84900000002" }, twilioNumber: TWILIO });
    expect(caregiverPhone(db, "cg_minh")).toBe("+84900000003");
    expect(caregiverPhone(db, "cg_rosa")).toBe("+84900000002");
  });

  it("touches only the named sandbox: Try it's copies keep their fictional numbers", () => {
    const db = seeded();
    seedSandbox(db, { sandboxId: "run_a", now: NOW, idPrefix: "a1_", kind: "judge" });
    applyDemoPhones(db, { sandboxId: "demo", phones: PHONES, twilioNumber: TWILIO });
    expect(caregiverPhone(db, "a1_cg_minh", "run_a")).toBe("+15550100002");
    expect(contactPhone(db, "a1_ct_sofia")).toBe("+15550100040");
  });

  it("refuses the same number on two people, naming both settings and never the number, and changes nothing", () => {
    const db = seeded();
    const phones = { DEMO_PHONE_MINH: "+84900000002", DEMO_PHONE_SOFIA: "+84900000002" };
    expect(() => applyDemoPhones(db, { sandboxId: "demo", phones, twilioNumber: TWILIO })).toThrow(/DEMO_PHONE_MINH and DEMO_PHONE_SOFIA/);
    expect(() => applyDemoPhones(db, { sandboxId: "demo", phones, twilioNumber: TWILIO })).not.toThrow(/84900000002/);
    expect(caregiverPhone(db, "cg_minh")).toBe("+15550100002");
  });

  it("refuses the agency's own Twilio number on a person", () => {
    expect(demoPhoneProblems({ DEMO_PHONE_DANA: TWILIO }, TWILIO)).toEqual([
      "DEMO_PHONE_DANA is the agency's own Twilio number (TWILIO_PHONE_NUMBER): a demo person needs a phone of their own.",
    ]);
  });

  it("finds nothing wrong with distinct numbers, or with none at all", () => {
    expect(demoPhoneProblems(PHONES, TWILIO)).toEqual([]);
    expect(demoPhoneProblems({}, TWILIO)).toEqual([]);
    expect(demoPhoneProblems({ DEMO_PHONE_MINH: "+84900000002" }, "")).toEqual([]);
  });
});
