import { describe, expect, it } from "vitest";
import { fmtMs, latencyReportRow, latencySummary, p95Label, percentile } from "../../src/observability/metrics.js";

describe("latency metrics", () => {
  it("computes nearest-rank percentiles", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });

  it("summarises turns relative to the prompt time", () => {
    const s = latencySummary([
      { tPrompt: 0, tFirstDelta: 500, tFirstSend: 510 },
      { tPrompt: 1000, tFirstDelta: 1900, tFirstSend: 1910 },
    ]);
    expect(s).toEqual({ turns: 2, firstSendP50: 510, firstSendP95: 910, firstDeltaP50: 500, firstDeltaP95: 900 });
  });
});

describe("report formatting", () => {
  it("renders a missing percentile as n/a", () => {
    expect(fmtMs(null)).toBe("n/a");
    expect(fmtMs(0)).toBe("0");
    expect(fmtMs(412)).toBe("412");
  });

  it("labels a p95 over fewer than 20 samples honestly as the max", () => {
    expect(p95Label(5)).toBe("p95 (n=5 → max)");
    expect(p95Label(20)).toBe("p95 (n=20)");
  });

  it("produces no report row when no turns were recorded", () => {
    expect(latencyReportRow(latencySummary([]), "2026-12-09T00:00:00Z", "m (low)")).toBeNull();
  });

  it("produces a row with n/a for missing values", () => {
    const row = latencyReportRow(latencySummary([{ tPrompt: 0, tFirstDelta: null, tFirstSend: 510 }]), "T", "m (low)");
    expect(row).toBe("| T | m (low) | 1 | n/a | n/a | 510 | 510 |\n");
  });
});
