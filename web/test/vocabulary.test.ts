import { foldEvents, type Lane } from "@shared/board-reducer";
import { describe, expect, it } from "vitest";
import { demoRun } from "../src/runs/demo-run";
import { followupLine, humanDuration, initialOf, keepNumberWithUnit, notCalledLine, personLook, personState, plainReason, plainRule } from "../src/words/vocabulary";

const filled = foldEvents(demoRun.events);
const booking = { status: filled.status, receipt: filled.receipt };
const open = { status: "DIALING" as const, receipt: null };
const lane = (name: string) => filled.lanes.find((l) => l.firstName === name)!;

describe("initialOf (Review Focus 1)", () => {
  it.each([
    ["Minh", "M"], ["  grace ", "G"], ["Ánh", "Á"], ["李娜", "李"], ["👩🏽‍⚕️ Rosa", "👩🏽‍⚕️"],
    ["\u202Eevil", "E"], ["", "?"], ["   ", "?"], ["\u200B\u200B", "?"], ["(Lan)", "L"], ["x".repeat(200), "X"],
  ])("%j → %j", (name, want) => expect(initialOf(name)).toBe(want));
});

describe("humanDuration", () => {
  it.each([
    [0, "0 seconds"], [999, "0 seconds"], [1_000, "1 second"], [18_000, "18 seconds"], [60_000, "1 minute"],
    [125_000, "2 minutes 5 seconds"], [3_780_000, "1 hour 3 minutes"], [-5_000, "0 seconds"],
  ])("%d ms → %j", (ms, want) => expect(humanDuration(ms)).toBe(want));
});

describe("plainReason and notCalledLine", () => {
  it("spells hours, dates and 24-hour times", () => {
    expect(plainReason("would reach 42 h")).toBe("would reach 42 hours");
    expect(plainReason("would reach 1 h")).toBe("would reach 1 hour");
    expect(plainReason("would reach 1h")).toBe("would reach 1 hour");
    expect(plainReason("CPR expired 2026-11-30")).toBe("CPR expired Nov 30");
    expect(plainReason("quiet hours until 08:00")).toBe("quiet hours until 8:00\u00A0a.m.");
    expect(plainReason("already booked 08:00–12:00")).toBe("already booked 8:00\u00A0a.m.–12:00\u00A0p.m.");
    expect(plainReason("can't be around dog")).toBe("can't be around dog");
  });
  it("spells a rule's time windows as ranges and its dates in full, with the year (polish round)", () => {
    expect(plainRule("Don't offer Rosa shifts between 06:00 and 12:00 until 2027-03-01.")).toBe("Don't offer Rosa shifts 6:00 a.m.–12:00 p.m. until March 1, 2027.");
    expect(plainRule("Don't offer Minh shifts between 06:00 and 09:00 or 18:00 and 22:00.")).toBe("Don't offer Minh shifts 6:00 a.m.–9:00 a.m. or 6:00 p.m.–10:00 p.m."); // one full stop, not "p.m.."
    expect(plainRule("Never offer a shift that would reach 42 h.")).toBe("Never offer a shift that would reach 42 hours.");
    expect(plainRule("Don't call Tuan about open shifts.")).toBe("Don't call Tuan about open shifts.");
  });
  // Task 12's plain-language e2e found "missing skill: meds_reminder" on the escalated Board: an engine skill id is not a word.
  it("names a missing skill in words, never by its id", () => {
    expect(plainReason("missing skill: meds_reminder")).toBe("missing skill: medication reminders");
    expect(plainReason("missing skill: hoyer_lift, personal_care")).toBe("missing skills: Hoyer lift and personal care");
    expect(plainReason("missing skill: hoyer_lift, personal_care, meds_reminder")).toBe("missing skills: Hoyer lift, personal care and medication reminders");
    expect(plainReason("missing skill: wound_care")).toBe("missing skill: wound care"); // a skill this list does not know yet
  });
  it("puts the name first, then the reason", () => {
    expect(notCalledLine("Tuan", "would reach 42 h")).toBe("Tuan: would reach 42 hours");
  });
});

describe("personLook and personState", () => {
  it("says what happened to each person in the demo run, Covered only with the receipt", () => {
    expect(personLook(lane("Minh"), booking).word).toBe("Covered");
    expect(personLook(lane("Grace"), booking).word).toBe("Left a message");
    expect(personLook(lane("Rosa"), booking).word).toBe("Couldn't make it");
    expect(personLook(lane("Minh"), open).word).toBe("Said yes");
  });
  it("thanks someone who picked up and was stopped because the shift was covered", () => {
    const answered: Lane = { ...lane("Grace"), state: "cancelled", answeredAt: "2026-12-10T10:02:10.000Z" };
    expect(personLook(answered, booking).word).toBe("Thanked, not needed");
    expect(personLook({ ...answered, answeredAt: null }, booking).word).toBe("Not needed anymore");
  });
  it("maps lanes to the data-state the motion follows", () => {
    expect(personState(undefined, booking)).toBe("waiting");
    expect(personState({ ...lane("Minh"), state: "ringing" }, open)).toBe("ringing");
    expect(personState({ ...lane("Minh"), state: "talking" }, open)).toBe("talking");
    expect(personState(lane("Minh"), open)).toBe("yes");
    expect(personState(lane("Minh"), booking)).toBe("covered");
    expect(personState(lane("Rosa"), booking)).toBe("settled");
  });
});

describe("followupLine", () => {
  it("names the planned follow-ups by name, never by pronoun, and never says they happened", () => {
    expect(followupLine(filled.followups)).toBe("Next: Covered lets the family (Sofia) know and calls Lan back.");
    expect(followupLine([])).toBeNull();
  });
});

describe("keepNumberWithUnit", () => {
  it("joins each number to the word after it with a no-break space, so a line never ends on a bare number", () => {
    expect(keepNumberWithUnit("18 seconds")).toBe("18 seconds");
    expect(keepNumberWithUnit("1 minute 5 seconds")).toBe("1 minute 5 seconds");
    expect(keepNumberWithUnit("Covered in 2 hours")).toBe("Covered in 2 hours");
    expect(keepNumberWithUnit("no numbers here")).toBe("no numbers here");
  });
});
