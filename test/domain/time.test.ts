import { describe, expect, it } from "vitest";
import { formatClock, formatShiftSpoken } from "../../src/domain/time.js";

const TZ = "America/New_York";
const NOW = new Date("2026-12-10T10:02:00Z"); // Thursday 5:02 AM EST

describe("spoken time", () => {
  it("labels today, tomorrow and weekdays", () => {
    expect(formatShiftSpoken(new Date("2026-12-10T13:00:00Z"), new Date("2026-12-10T17:00:00Z"), NOW, TZ)).toBe("today 8 AM to 12 PM");
    expect(formatShiftSpoken(new Date("2026-12-11T19:00:00Z"), new Date("2026-12-11T23:00:00Z"), NOW, TZ)).toBe("tomorrow 2 PM to 6 PM");
    expect(formatShiftSpoken(new Date("2026-12-12T12:00:00Z"), new Date("2026-12-12T16:30:00Z"), NOW, TZ)).toBe("Saturday 7 AM to 11:30 AM");
  });

  it("formats the local clock", () => {
    expect(formatClock(NOW, TZ)).toBe("Thursday 5:02 AM");
  });
});

import { inWindow, localParts, overlapsDailyWindow } from "../../src/rules/time.js";
import { mulberry32 } from "../support/prng.js";

describe("overlapsDailyWindow (exact)", () => {
  const NY = "America/New_York";
  it("sees a one-minute window between 5-minute marks", () => {
    // 07:05–07:10 EST overlaps 07:07–07:08; the old 5-minute sampler missed it.
    expect(overlapsDailyWindow(new Date("2026-12-10T12:05:00Z"), new Date("2026-12-10T12:10:00Z"), { start: "07:07", end: "07:08" }, NY)).toBe(true);
    expect(overlapsDailyWindow(new Date("2026-12-10T12:05:00Z"), new Date("2026-12-10T12:07:00Z"), { start: "07:07", end: "07:08" }, NY)).toBe(false);
  });
  it("handles a wrapping window and the repeated hour of a DST fall-back day", () => {
    expect(overlapsDailyWindow(new Date("2026-12-11T03:30:00Z"), new Date("2026-12-11T03:40:00Z"), { start: "21:00", end: "06:00" }, NY)).toBe(true);
    // 2026-11-01 falls back at 02:00 EDT: 01:30–01:45 happens at 05:30Z (EDT) and again at 06:30Z (EST).
    // instantOfLocal resolves the first (EDT) pass, so the window is checked at that offset.
    expect(overlapsDailyWindow(new Date("2026-11-01T05:35:00Z"), new Date("2026-11-01T05:40:00Z"), { start: "01:30", end: "01:45" }, NY)).toBe(true);
    expect(overlapsDailyWindow(new Date("2026-11-01T05:50:00Z"), new Date("2026-11-01T05:55:00Z"), { start: "01:30", end: "01:45" }, NY)).toBe(false);
    // After the fall-back the day runs on EST (UTC-5): 03:00–04:00 local is 08:00Z–09:00Z.
    expect(overlapsDailyWindow(new Date("2026-11-01T08:10:00Z"), new Date("2026-11-01T08:20:00Z"), { start: "03:00", end: "04:00" }, NY)).toBe(true);
    expect(overlapsDailyWindow(new Date("2026-11-01T07:10:00Z"), new Date("2026-11-01T07:20:00Z"), { start: "03:00", end: "04:00" }, NY)).toBe(false);
  });
  it("agrees with a minute-by-minute scan on random minute-aligned inputs (no DST in range)", () => {
    const rnd = mulberry32(7);
    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    for (let i = 0; i < 300; i++) {
      const start = Date.parse("2026-12-08T00:00:00Z") + Math.floor(rnd() * 3 * 1440) * 60_000;
      const end = start + (1 + Math.floor(rnd() * 600)) * 60_000;
      const w = { start: hhmm(Math.floor(rnd() * 1440)), end: hhmm(Math.floor(rnd() * 1440)) };
      let brute = false;
      for (let t = start; t < end && !brute; t += 60_000) brute = inWindow(localParts(new Date(t), NY).minutes, w);
      expect(overlapsDailyWindow(new Date(start), new Date(end), w, NY), JSON.stringify({ start, end, w })).toBe(brute);
    }
  });
});
