import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog.js";
import { DEFAULT_POLICIES, escalationDeadline, resolvePolicies } from "../../src/rules/policies.js";
import { EXAMPLE_RULES } from "./fixtures.js";

describe("resolvePolicies", () => {
  it("uses defaults when there are no policy rules", () => {
    expect(resolvePolicies([], "cl_alvarez")).toEqual(DEFAULT_POLICIES);
  });

  it("reads agency policies and lets a client's family rule override the agency's", () => {
    const agencyOff: Rule = { id: "r_fam_agency", scope: "agency", subjectId: null, type: "family_notification", params: { enabled: false, contactId: null } };
    const p = resolvePolicies([...EXAMPLE_RULES, agencyOff], "cl_alvarez");
    expect(p.approval).toEqual({ mode: "auto", timeoutMinutes: 10, onTimeout: "keep_waiting" });
    expect(p.wave.waveSize).toBe(3);
    expect(p.family).toEqual({ enabled: true, contactId: "ct_sofia" });
    expect(resolvePolicies([...EXAMPLE_RULES, agencyOff], "cl_okafor").family).toEqual({ enabled: false, contactId: null });
  });
});

describe("escalationDeadline", () => {
  const wave = { waveSize: 3, maxWaves: 2, ringTimeoutSeconds: 25, escalateAfterMinutes: 8, urgencyScaling: true };
  const opened = new Date("2026-12-10T10:02:00Z");
  const at = (minutesToStart: number) => new Date(opened.getTime() + minutesToStart * 60_000);
  const minutesAfter = (d: Date) => (d.getTime() - opened.getTime()) / 60_000;

  it("keeps the full window when the shift is hours away", () => {
    expect(minutesAfter(escalationDeadline(wave, opened, at(178)))).toBe(8);
  });

  it("shrinks the window as the shift start nears, never below 2 minutes", () => {
    expect(minutesAfter(escalationDeadline(wave, opened, at(30)))).toBe(5);
    expect(minutesAfter(escalationDeadline(wave, opened, at(6)))).toBe(2);
    expect(minutesAfter(escalationDeadline(wave, opened, at(-10)))).toBe(2);
  });

  it("ignores the shift start when urgency scaling is off", () => {
    expect(minutesAfter(escalationDeadline({ ...wave, urgencyScaling: false }, opened, at(6)))).toBe(8);
  });
});
