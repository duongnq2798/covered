import { describe, expect, it } from "vitest";
import { clockTime, cx, formatDuration, isoDuration } from "../src/lib/format";

describe("format", () => {
  it("formats durations as m:ss, then h:mm:ss, never negative", () => {
    expect([0, 999, 1000, 38_400, 61_000, 725_000, 3_723_000, -5_000].map(formatDuration)).toEqual(["0:00", "0:00", "0:01", "0:38", "1:01", "12:05", "1:02:03", "0:00"]);
    expect(isoDuration(38_400)).toBe("PT38S");
    expect(isoDuration(-1)).toBe("PT0S");
  });

  it("writes clock times the way the copy speaks them, in the campaign's time zone", () => {
    expect(clockTime("2026-12-10T10:02:18.000Z", "America/New_York")).toBe("5:02\u00A0a.m.");
    expect(clockTime("2026-12-10T10:02:18.000Z", "America/New_York", { seconds: true })).toBe("5:02:18\u00A0a.m.");
    expect(clockTime("2026-12-10T17:00:00.000Z", "America/New_York")).toBe("12:00\u00A0p.m.");
    expect(clockTime("2026-12-10T05:00:00.000Z", "America/New_York")).toBe("12:00\u00A0a.m.");
  });

  it("joins class names and drops the falsy ones", () => {
    expect(cx("a", false, undefined, "b", null, "")).toBe("a b");
  });
});
