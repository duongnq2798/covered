import { describe, expect, it } from "vitest";
import { parseStatus } from "../src/status/use-status";

const body = (ceilingUsd: unknown) => ({
  version: "1", lastRealCallAt: null, lastSelfCheck: null, latencyP50Ms24h: null, latencyTurns24h: 0, spendMetered: true,
  spendToday: { day: "2026-12-10", twilioUsd: 0, llmUsd: 0, totalUsd: 0, ceilingUsd },
});

describe("parseStatus ceiling", () => {
  it("accepts a numeric ceiling or null, and rejects anything else", () => {
    expect(parseStatus(body(5))?.spendToday.ceilingUsd).toBe(5);
    expect(parseStatus(body(null))?.spendToday.ceilingUsd).toBeNull();
    expect(parseStatus(body("5"))).toBeNull();
  });
});
