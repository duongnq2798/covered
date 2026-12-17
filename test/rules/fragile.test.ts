import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";
import { loadScheduledShiftFacts } from "../../src/domain/facts-loader.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import { fragileSentence, fragileShifts } from "../../src/rules/fragile.js";
import { caregiver, facts, NOW, TZ } from "./facts-fixture.js";

describe("fragileShifts (pure)", () => {
  it("flags a shift that at most `threshold` other caregivers could cover, ignoring quiet hours", () => {
    const shift = facts([caregiver({ id: "cg_lan" }), caregiver({ id: "cg_a" }), caregiver({ id: "cg_b", active: false })]);
    const quiet = { id: "r_q", scope: "agency", subjectId: null, type: "quiet_hours", params: { window: { start: "00:00", end: "23:59" }, urgentWithinHours: 0 } } as const;
    const f = fragileShifts({ rules: { version: 1, rules: [quiet] }, shifts: [shift], now: NOW, tz: TZ });
    expect(f).toEqual([{ shiftId: "sh_1", clientName: "Mrs. Alvarez", startAt: "2026-12-10T13:00:00.000Z", assigneeId: "cg_lan", coverable: [{ caregiverId: "cg_a", firstName: "A" }] }]);
    expect(fragileSentence(f[0]!, TZ)).toBe("With these rules, only 1 caregiver can cover Mrs. Alvarez's Thursday shift.");
    expect(fragileShifts({ rules: { version: 1, rules: [] }, shifts: [shift], now: NOW, tz: TZ, threshold: 0 })).toEqual([]);
  });
});

describe("fragile shifts in the seeded agency", () => {
  it("finds tomorrow's shifts that one or no other caregiver could cover", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const shifts = loadScheduledShiftFacts(db, { sandboxId: "demo", from: new Date("2026-12-11T00:00:00Z"), to: new Date("2026-12-12T05:00:00Z"), now: NOW, tz: TZ });
    const found = fragileShifts({ rules: new RulesRepo(db).ruleSet("demo"), shifts, now: NOW, tz: TZ });
    expect(found.map((f) => [f.shiftId, f.coverable.map((c) => c.firstName)])).toEqual([
      ["sh_brennan_1", []], ["sh_chen_1", []], ["sh_silva_1", ["Rafael"]],
    ]);
    expect(found.map((f) => fragileSentence(f, TZ))).toEqual([
      "With these rules, no one else can cover Mr. Brennan's Friday shift.",
      "With these rules, no one else can cover Mrs. Chen's Friday shift.",
      "With these rules, only 1 caregiver can cover Mrs. Silva's Friday shift.",
    ]);
  });
});
