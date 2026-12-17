import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Repo } from "../domain/repo.js";
import { latencySummary } from "../observability/metrics.js";

import type { StatusReport } from "../shared/api.js";

// The shape lives in src/shared/api.ts so the web app type-checks against it without importing server code.
export type { StatusReport };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildStatus(repo: Repo, now: Date, version: string, metered?: { ceilingUsd: number }): StatusReport {
  const day = now.toISOString().slice(0, 10); // spend days are UTC days ("come back after 00:00 UTC", spec §3.2)
  const spend = repo.spendForDay(day);
  const latency = latencySummary(repo.realLatencyRows(now.getTime() - 24 * 3_600_000));
  return {
    version,
    lastRealCallAt: repo.lastRealCallAt()?.toISOString() ?? null,
    lastSelfCheck: null,
    latencyP50Ms24h: latency.firstSendP50,
    latencyTurns24h: latency.turns,
    spendToday: {
      day, twilioUsd: round2(spend.twilioUsd), llmUsd: round2(spend.llmUsd),
      totalUsd: round2(spend.twilioUsd + spend.llmUsd), ceilingUsd: metered?.ceilingUsd ?? null,
    },
    // Metered once a SpendGovernor records spend (Plan 2b); without one the zeros above were never measured.
    spendMetered: metered !== undefined,
  };
}

/** package.json version, plus the short git sha the container image was built from (Dockerfile ARG GIT_SHA). */
export function readVersion(env: Record<string, string | undefined> = process.env, cwd: string = process.cwd()): string {
  let version: string;
  try {
    version = String((JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as { version?: unknown }).version ?? "unknown");
  } catch {
    return "unknown";
  }
  const sha = env.COVERED_GIT_SHA?.trim();
  return sha ? `${version}+${sha.slice(0, 7)}` : version;
}
