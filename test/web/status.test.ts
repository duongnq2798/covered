import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { loadConfig } from "../../src/config.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { buildServer } from "../../src/server.js";
import { buildStatus, readVersion } from "../../src/web/status.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const REAL_SID = "CA0123456789abcdef0123456789abcdef";
let repo: Repo;

beforeEach(() => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  repo = new Repo(db);
});

const turn = (tPrompt: number, firstSendMs: number, synthetic = false) => ({
  userText: "hi", spoken: "Hello", interrupted: false, synthetic, tPrompt,
  tFirstDelta: tPrompt + firstSendMs - 10, tFirstSend: tPrompt + firstSendMs, tDone: tPrompt + 2000, toolMs: {},
});

describe("buildStatus", () => {
  it("reports nothing invented on an empty day, and says spend is not metered (Plan 2a records none)", () => {
    expect(buildStatus(repo, NOW, "0.1.0")).toEqual({
      version: "0.1.0", lastRealCallAt: null, lastSelfCheck: null, latencyP50Ms24h: null, latencyTurns24h: 0,
      spendToday: { day: "2026-12-10", twilioUsd: 0, llmUsd: 0, totalUsd: 0, ceilingUsd: null },
      spendMetered: false,
    });
  });

  it("counts only real Twilio calls, and latency only from the last 24 hours", () => {
    const sim = repo.createCall({ sandboxId: "demo", callSid: "CAsim", role: "callout", direction: "inbound", personId: "cg_lan", from: null, to: null, now: new Date("2026-12-10T10:00:00Z") });
    const real = repo.createCall({ sandboxId: "demo", callSid: REAL_SID, role: "callout", direction: "inbound", personId: "cg_lan", from: null, to: null, now: new Date("2026-12-10T09:30:00Z") });
    repo.recordTurn(sim, turn(NOW.getTime() - 60_000, 100));
    repo.recordTurn(real, turn(NOW.getTime() - 3_600_000, 800));
    repo.recordTurn(real, turn(NOW.getTime() - 3_500_000, 900));
    repo.recordTurn(real, turn(NOW.getTime() - 3_400_000, 50, true)); // synthetic: never a latency sample
    repo.recordTurn(real, turn(NOW.getTime() - 30 * 3_600_000, 5000)); // older than 24 h
    const s = buildStatus(repo, NOW, "0.1.0");
    expect(s.lastRealCallAt).toBe("2026-12-10T09:30:00.000Z");
    expect(s.latencyTurns24h).toBe(2);
    expect(s.latencyP50Ms24h).toBe(800);
  });

  it("sums today's spend estimate in UTC days", () => {
    repo.addSpend({ sandboxId: "demo", day: "2026-12-10", twilioUsd: 0.42, llmUsd: 0.1 });
    repo.addSpend({ sandboxId: "demo", day: "2026-12-10", twilioUsd: 0.08, llmUsd: 0.05 });
    repo.addSpend({ sandboxId: "demo", day: "2026-12-09", twilioUsd: 9, llmUsd: 9 });
    expect(buildStatus(repo, NOW, "x").spendToday).toEqual({ day: "2026-12-10", twilioUsd: 0.5, llmUsd: 0.15, totalUsd: 0.65, ceilingUsd: null });
  });
});

describe("readVersion", () => {
  it("uses package.json and appends the short git sha when the image provides one", () => {
    const dir = mkdtempSync(join(tmpdir(), "covered-ver-"));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "0.2.0" }));
    expect(readVersion({}, dir)).toBe("0.2.0");
    expect(readVersion({ COVERED_GIT_SHA: "abcdef1234567890" }, dir)).toBe("0.2.0+abcdef1");
    expect(readVersion({ COVERED_GIT_SHA: "local" }, dir)).toBe("0.2.0+local");
    expect(readVersion({}, join(dir, "missing"))).toBe("unknown");
  });
});

describe("GET /api/status", () => {
  it("serves the report as JSON without authentication", async () => {
    const app = await buildServer({ config: loadConfig({}), repo, llm: new FakeLlm([]), log: createLogger("silent"), version: "9.9.9" });
    const res = await app.inject({ method: "GET", url: "/api/status" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ version: "9.9.9", lastRealCallAt: null, lastSelfCheck: null });
  });
});

it("reports metered spend with its ceiling when a governor runs", () => {
  repo.addSpend({ sandboxId: "demo", day: "2026-12-10", twilioUsd: 0.5, llmUsd: 0.15 });
  const s = buildStatus(repo, new Date("2026-12-10T12:00:00Z"), "x", { ceilingUsd: 5 });
  expect(s.spendMetered).toBe(true);
  expect(s.spendToday).toEqual({ day: "2026-12-10", twilioUsd: 0.5, llmUsd: 0.15, totalUsd: 0.65, ceilingUsd: 5 });
});
