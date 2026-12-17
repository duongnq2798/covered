import { describe, expect, it } from "vitest";
import { dayWord, lines, spokenLength, spokenTime } from "../../src/coordination/lines.js";

const TZ = "America/New_York";
const NOW = new Date("2026-12-10T10:02:00Z");

describe("lines", () => {
  it("speaks times the way people say them", () => {
    expect(spokenTime("2026-12-10T13:00:00Z", TZ)).toBe("8 a.m.");
    expect(spokenTime("2026-12-10T13:30:00Z", TZ)).toBe("8:30 a.m.");
    expect(spokenTime("2026-12-10T17:00:00Z", TZ)).toBe("12 p.m.");
    expect(spokenTime("2026-12-11T05:05:00Z", TZ)).toBe("12:05 a.m.");
  });

  it("says how long a shift lasts in words", () => {
    expect(spokenLength("2026-12-10T13:00:00Z", "2026-12-10T17:00:00Z")).toBe("4 hours");
    expect(spokenLength("2026-12-10T13:00:00Z", "2026-12-10T14:00:00Z")).toBe("1 hour");
    expect(spokenLength("2026-12-10T13:00:00Z", "2026-12-10T16:30:00Z")).toBe("3 hours 30 minutes");
    expect(spokenLength("2026-12-10T13:00:00Z", "2026-12-10T14:01:00Z")).toBe("1 hour 1 minute");
    expect(spokenLength("2026-12-10T13:00:00Z", "2026-12-10T13:45:00Z")).toBe("45 minutes");
    // An overnight shift crosses midnight; a 12-hour shift is not "0 hours".
    expect(spokenLength("2026-12-11T00:00:00Z", "2026-12-11T12:00:00Z")).toBe("12 hours");
  });

  it("says today, tomorrow or the weekday in agency time", () => {
    expect(dayWord("2026-12-10T13:00:00Z", NOW, TZ)).toBe("today");
    expect(dayWord("2026-12-11T04:30:00Z", NOW, TZ)).toBe("today");
    expect(dayWord("2026-12-11T13:00:00Z", NOW, TZ)).toBe("tomorrow");
    expect(dayWord("2026-12-12T13:00:00Z", NOW, TZ)).toBe("on Saturday");
  });

  it("ends each sentence once and never gives a reason for the absence", () => {
    expect(lines.covering("Minh", "Mrs. Alvarez", "8 a.m.")).toBe("Minh is covering Mrs. Alvarez at 8 a.m. You're all set.");
    expect(lines.family("Lan", "Minh", "Mrs. Alvarez", "today", "8:30 a.m.")).toBe("Lan can't make it today, so Minh will be with Mrs. Alvarez at 8:30 a.m.");
    expect(lines.callback("Minh", "Mrs. Alvarez", "8 a.m.")).toBe("Good news: Minh is covering Mrs. Alvarez at 8 a.m. You're all set.");
    expect(lines.escalated("Dana")).toBe("I've passed this to Dana, who will take it from here.");
    expect(lines.confirming("Tuan", "Dana")).toBe("Tuan said yes; I'm confirming with Dana.");
  });
});
