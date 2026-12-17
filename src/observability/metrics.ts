export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

export function latencySummary(rows: { tPrompt: number; tFirstDelta: number | null; tFirstSend: number | null }[]) {
  const send = rows.filter((r) => r.tFirstSend !== null).map((r) => (r.tFirstSend as number) - r.tPrompt);
  const delta = rows.filter((r) => r.tFirstDelta !== null).map((r) => (r.tFirstDelta as number) - r.tPrompt);
  return {
    turns: rows.length,
    firstSendP50: percentile(send, 50),
    firstSendP95: percentile(send, 95),
    firstDeltaP50: percentile(delta, 50),
    firstDeltaP95: percentile(delta, 95),
  };
}

/** A latency value for a report table; a percentile over no samples is "n/a", never "null". */
export function fmtMs(v: number | null): string {
  return v === null ? "n/a" : String(v);
}

/** Nearest-rank p95 over fewer than 20 samples is the maximum; say so in the column label. */
export function p95Label(n: number): string {
  return n < 20 ? `p95 (n=${n} → max)` : `p95 (n=${n})`;
}

/** One VOICE_PERFORMANCE.md row, or null when there is nothing to report. */
export function latencyReportRow(s: ReturnType<typeof latencySummary>, measuredAt: string, model: string): string | null {
  if (s.turns === 0) return null;
  return `| ${measuredAt} | ${model} | ${s.turns} | ${fmtMs(s.firstDeltaP50)} | ${fmtMs(s.firstDeltaP95)} | ${fmtMs(s.firstSendP50)} | ${fmtMs(s.firstSendP95)} |\n`;
}
