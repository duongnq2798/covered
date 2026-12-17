import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog.js";
import { applicableRules, evaluate, type Purpose } from "../../src/rules/evaluate.js";
import type { CaregiverFacts } from "../../src/rules/facts.js";
import { hhmm, inWindow, localParts, overlapsDailyWindow } from "../../src/rules/time.js";
import { caregiver, facts, NOW, TZ } from "./facts-fixture.js";

const rule = (r: Omit<Rule, "id"> & { id?: string }): Rule => ({ id: "r_test", ...r }) as Rule;
const one = (cg: CaregiverFacts, rules: Rule[], o: { now?: Date; purpose?: Purpose; shift?: Parameters<typeof facts>[1] } = {}) =>
  evaluate({ rules: { version: 7, rules }, facts: facts([cg], o.shift), now: o.now ?? NOW, tz: TZ, purpose: o.purpose }).caregivers[0]!;

describe("local time helpers", () => {
  it("uses the agency time zone, not UTC", () => {
    expect(localParts(NOW, TZ)).toEqual({ date: "2026-12-10", minutes: 5 * 60 + 2 });
    expect(localParts(new Date("2026-12-10T02:30:00Z"), TZ)).toEqual({ date: "2026-12-09", minutes: 21 * 60 + 30 });
    expect(localParts(NOW, "Asia/Ho_Chi_Minh")).toEqual({ date: "2026-12-10", minutes: 17 * 60 + 2 });
    expect(hhmm(new Date("2026-12-10T13:00:00Z"), TZ)).toBe("08:00");
  });

  it("handles windows that wrap past midnight and half-open ends", () => {
    const night = { start: "21:00", end: "06:00" };
    expect(inWindow(22 * 60, night)).toBe(true);
    expect(inWindow(5 * 60 + 59, night)).toBe(true);
    expect(inWindow(6 * 60, night)).toBe(false);
    expect(inWindow(12 * 60, { start: "06:00", end: "12:00" })).toBe(false);
  });

  it("detects a shift touching a daily window", () => {
    const mornings = { start: "06:00", end: "12:00" };
    expect(overlapsDailyWindow(new Date("2026-12-10T13:00:00Z"), new Date("2026-12-10T17:00:00Z"), mornings, TZ)).toBe(true);
    expect(overlapsDailyWindow(new Date("2026-12-10T17:00:00Z"), new Date("2026-12-10T21:00:00Z"), mornings, TZ)).toBe(false);
  });
});

describe("fixed hard constraints", () => {
  it("excludes the call-out caregiver, inactive caregivers, overlapping shifts and missing skills", () => {
    expect(one(caregiver({ id: "cg_lan" }), [])).toMatchObject({ eligibility: "excluded", reasons: ["called out of this shift"] });
    expect(one(caregiver({ id: "cg_x", active: false }), [])).toMatchObject({ eligibility: "excluded", reasons: ["inactive"] });
    expect(one(caregiver({ id: "cg_x", busy: [{ shiftId: "sh_other", startAt: "2026-12-10T15:00:00.000Z", endAt: "2026-12-10T19:00:00.000Z" }] }), []))
      .toMatchObject({ eligibility: "excluded", reasons: ["already booked 10:00–14:00"] });
    expect(one(caregiver({ id: "cg_x", busy: [{ shiftId: "sh_next", startAt: "2026-12-10T17:00:00.000Z", endAt: "2026-12-10T19:00:00.000Z" }] }), []).eligibility)
      .toBe("eligible");
    expect(one(caregiver({ id: "cg_x", skills: [] }), [])).toMatchObject({ eligibility: "excluded", reasons: ["missing skill: personal_care"] });
  });

  it("treats no calls_opt_in as dial-only", () => {
    const cg = caregiver({ id: "cg_x", callsOptIn: false });
    expect(one(cg, [])).toMatchObject({ eligibility: "excluded", reasons: ["not opted in to calls"] });
    expect(one(cg, [], { purpose: "book" }).eligibility).toBe("eligible");
  });
});

describe("rule types", () => {
  const quiet = (urgentWithinHours: number, scope: "agency" | "caregiver" = "agency", subjectId: string | null = null) =>
    rule({ scope, subjectId, type: "quiet_hours", params: { window: { start: "21:00", end: "06:00" }, urgentWithinHours } });

  it("quiet_hours: blocks calls inside the window unless the shift is urgent; never blocks booking", () => {
    const cg = caregiver({ id: "cg_x" });
    expect(one(cg, [quiet(4)])).toMatchObject({ eligibility: "eligible" });
    expect(one(cg, [quiet(4)]).outcomes.find((o) => o.type === "quiet_hours")).toEqual({ ruleId: "r_test", type: "quiet_hours", result: "pass", reason: "urgent override" });
    expect(one(cg, [quiet(2)])).toMatchObject({ eligibility: "excluded", reasons: ["quiet hours until 06:00"] });
    expect(one(cg, [quiet(2)], { now: new Date("2026-12-10T11:30:00Z") }).eligibility).toBe("eligible");
    expect(one(cg, [quiet(2)], { purpose: "book" }).eligibility).toBe("eligible");
    expect(one(cg, [quiet(2, "caregiver", "cg_someone_else")]).eligibility).toBe("eligible");
    expect(one(cg, [quiet(2, "caregiver", "cg_x")]).eligibility).toBe("excluded");
  });

  it("overtime_policy: allow, ask or never past the weekly threshold", () => {
    const tuan = caregiver({ id: "cg_tuan", weeklyHoursScheduled: 38 });
    const ot = (mode: "allow" | "ask" | "never") => rule({ scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode } });
    expect(one(tuan, [ot("allow")])).toMatchObject({ eligibility: "eligible" });
    expect(one(tuan, [ot("ask")])).toMatchObject({ eligibility: "needs_approval", reasons: ["would reach 42 h"] });
    expect(one(tuan, [ot("never")])).toMatchObject({ eligibility: "excluded", reasons: ["would reach 42 h"] });
    expect(one(caregiver({ id: "cg_y", weeklyHoursScheduled: 39.5 }), [ot("never")]).reasons).toEqual(["would reach 43.5 h"]);
    expect(one(caregiver({ id: "cg_z", weeklyHoursScheduled: 36 }), [ot("never")]).eligibility).toBe("eligible");
  });

  it("credential_required: missing or expired on the shift's local date; client scope only for that client", () => {
    const cpr = rule({ scope: "agency", subjectId: null, type: "credential_required", params: { credentials: ["CPR", "HHA"] } });
    expect(one(caregiver({ id: "cg_x" }), [cpr]).reasons).toEqual(["no valid HHA"]);
    const both = [{ name: "cpr", validUntil: "2027-01-01" }, { name: "HHA", validUntil: "2026-12-09" }];
    expect(one(caregiver({ id: "cg_x", credentials: both }), [cpr]).reasons).toEqual(["HHA expired 2026-12-09"]);
    const sameDay = [{ name: "CPR", validUntil: "2026-12-10" }, { name: "HHA", validUntil: "2026-12-10" }];
    expect(one(caregiver({ id: "cg_x", credentials: sameDay }), [cpr]).eligibility).toBe("eligible");
    const otherClient = rule({ scope: "client", subjectId: "cl_chen", type: "credential_required", params: { credentials: ["HHA"] } });
    expect(one(caregiver({ id: "cg_x" }), [otherClient]).eligibility).toBe("eligible");
  });

  it("credential_required: validity must cover the whole shift, including overnight and midnight-ending shifts", () => {
    const cpr = rule({ scope: "agency", subjectId: null, type: "credential_required", params: { credentials: ["CPR"] } });
    const withCpr = (validUntil: string) => caregiver({ id: "cg_x", credentials: [{ name: "CPR", validUntil }] });
    // 22:00 Dec 10 -> 06:00 Dec 11 New York
    const overnight = { startAt: "2026-12-11T03:00:00.000Z", endAt: "2026-12-11T11:00:00.000Z" };
    expect(one(withCpr("2026-12-10"), [cpr], { shift: overnight })).toMatchObject({ eligibility: "excluded", reasons: ["CPR expired 2026-12-10"] });
    expect(one(withCpr("2026-12-11"), [cpr], { shift: overnight }).eligibility).toBe("eligible");
    // 20:00 Dec 10 -> 00:00 Dec 11 New York (ends exactly at local midnight)
    const toMidnight = { startAt: "2026-12-11T01:00:00.000Z", endAt: "2026-12-11T05:00:00.000Z" };
    expect(one(withCpr("2026-12-10"), [cpr], { shift: toMidnight }).eligibility).toBe("eligible");
  });

  it("caregiver_gender, language_required and hazard_exclusion", () => {
    const male = rule({ scope: "client", subjectId: "cl_alvarez", type: "caregiver_gender", params: { allowed: ["male"] } });
    expect(one(caregiver({ id: "cg_x" }), [male]).reasons).toEqual(["Mrs. Alvarez asks for male caregivers"]);
    expect(one(caregiver({ id: "cg_x", gender: "male" }), [male]).eligibility).toBe("eligible");
    const zh = rule({ scope: "client", subjectId: "cl_alvarez", type: "language_required", params: { languages: ["zh", "en"] } });
    expect(one(caregiver({ id: "cg_x" }), [zh]).reasons).toEqual(["doesn't speak Chinese"]);
    const dog = rule({ scope: "client", subjectId: "cl_alvarez", type: "hazard_exclusion", params: { hazards: ["Dog", "smoke"] } });
    expect(one(caregiver({ id: "cg_x", allergies: ["dog"] }), [dog]).reasons).toEqual(["can't be around Dog"]);
    expect(one(caregiver({ id: "cg_x", allergies: ["cat"] }), [dog]).eligibility).toBe("eligible");
  });

  it("caregiver_unavailable: windows until a date, and the no-calls opt-out", () => {
    const mornings = (until: string | null) =>
      rule({ scope: "caregiver", subjectId: "cg_rosa", type: "caregiver_unavailable", params: { kind: "windows", windows: [{ start: "06:00", end: "12:00" }], until } });
    const rosa = caregiver({ id: "cg_rosa" });
    expect(one(rosa, [mornings("2027-03-01")]).reasons).toEqual(["unavailable 06:00–12:00 until 2027-03-01"]);
    expect(one(rosa, [mornings(null)]).reasons).toEqual(["unavailable 06:00–12:00"]);
    expect(one(rosa, [mornings("2026-12-10")]).eligibility).toBe("eligible");
    expect(one(rosa, [mornings("2027-03-01")], { shift: { startAt: "2026-12-10T18:00:00.000Z", endAt: "2026-12-10T22:00:00.000Z" } }).eligibility).toBe("eligible");
    const optOut = rule({ scope: "caregiver", subjectId: "cg_rosa", type: "caregiver_unavailable", params: { kind: "no_calls" } });
    expect(one(rosa, [optOut]).reasons).toEqual(["asked not to be called about shifts"]);
    expect(one(rosa, [optOut], { purpose: "book" }).eligibility).toBe("eligible");
  });

  it("policy rules produce no per-caregiver outcome", () => {
    const policies: Rule[] = [
      rule({ id: "r_a", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 5, onTimeout: "book" } }),
      rule({ id: "r_w", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 2, maxWaves: 1, ringTimeoutSeconds: 20, escalateAfterMinutes: 5, urgencyScaling: false } }),
      rule({ id: "r_f", scope: "agency", subjectId: null, type: "family_notification", params: { enabled: true, contactId: null } }),
    ];
    const trace = one(caregiver({ id: "cg_x" }), policies);
    expect(trace.outcomes.map((o) => o.type)).toEqual(["callout_caregiver", "inactive", "no_calls_opt_in", "overlapping_shift", "missing_skill"]);
  });
});

describe("evaluate", () => {
  it("keeps every failing reason, in rule order, and records version, purpose and time", () => {
    const rules: Rule[] = [
      rule({ id: "r_lang", scope: "client", subjectId: "cl_alvarez", type: "language_required", params: { languages: ["es"] } }),
      rule({ id: "r_ot", scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 40, mode: "ask" } }),
    ];
    const trace = evaluate({ rules: { version: 3, rules }, facts: facts([caregiver({ id: "cg_x", active: false, weeklyHoursScheduled: 39 })]), now: NOW, tz: TZ });
    expect(trace).toMatchObject({ rulesVersion: 3, shiftId: "sh_1", evaluatedAt: NOW.toISOString(), purpose: "dial" });
    expect(trace.caregivers[0]).toMatchObject({ eligibility: "excluded", reasons: ["inactive", "doesn't speak Spanish"] });
    expect(trace.caregivers[0]?.outcomes.find((o) => o.ruleId === "r_ot")?.result).toBe("needs_approval");
  });

  it("is deterministic", () => {
    const input = { rules: { version: 1, rules: [] }, facts: facts([caregiver({ id: "cg_a" }), caregiver({ id: "cg_b", active: false })]), now: NOW, tz: TZ };
    expect(evaluate(input)).toEqual(evaluate(structuredClone(input)));
  });

  it("selects agency rules plus the client's and the caregiver's own", () => {
    const rules: Rule[] = [
      rule({ id: "r_1", scope: "agency", subjectId: null, type: "credential_required", params: { credentials: ["CPR"] } }),
      rule({ id: "r_2", scope: "client", subjectId: "cl_alvarez", type: "hazard_exclusion", params: { hazards: ["dog"] } }),
      rule({ id: "r_3", scope: "client", subjectId: "cl_chen", type: "hazard_exclusion", params: { hazards: ["cat"] } }),
      rule({ id: "r_4", scope: "caregiver", subjectId: "cg_rosa", type: "caregiver_unavailable", params: { kind: "no_calls" } }),
    ];
    expect(applicableRules(rules, "cl_alvarez", "cg_rosa").map((r) => r.id)).toEqual(["r_1", "r_2", "r_4"]);
    expect(applicableRules(rules, "cl_chen", "cg_minh").map((r) => r.id)).toEqual(["r_1", "r_3"]);
  });
});
