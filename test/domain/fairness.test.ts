import { describe, expect, it } from "vitest";
import { openDb } from "../../src/domain/db.js";
import { OffersLedger, weekKey } from "../../src/domain/fairness.js";

describe("weekKey", () => {
  it("is the ISO week of the agency-local date", () => {
    expect(weekKey(new Date("2026-12-10T10:02:00Z"), "America/New_York")).toBe("2026-W50");
    // Sunday 22:00 in New York is Monday 03:00 UTC: still the local week.
    expect(weekKey(new Date("2026-12-14T03:00:00Z"), "America/New_York")).toBe("2026-W50");
    expect(weekKey(new Date("2026-12-14T03:00:00Z"), "UTC")).toBe("2026-W51");
    // 1 Jan 2027 is a Friday, so it belongs to the last ISO week of 2026.
    expect(weekKey(new Date("2027-01-01T15:00:00Z"), "America/New_York")).toBe("2026-W53");
  });
});

describe("OffersLedger", () => {
  it("counts offers per caregiver per week", () => {
    const ledger = new OffersLedger(openDb(":memory:"));
    ledger.increment("cg_minh", "2026-W50");
    ledger.increment("cg_minh", "2026-W50");
    ledger.increment("cg_rosa", "2026-W50");
    ledger.increment("cg_minh", "2026-W51");
    expect(ledger.count("cg_minh", "2026-W50")).toBe(2);
    expect(ledger.count("cg_grace", "2026-W50")).toBe(0);
    expect([...ledger.forWeek("2026-W50")].sort()).toEqual([["cg_minh", 2], ["cg_rosa", 1]]);
  });
});
