import { mkdtempSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb, REAL_SID_GLOB } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const realSid = (n: number) => `CA${n.toString(16).padStart(32, "0")}`;

describe("Plan 2b schema", () => {
  it("allows the new call roles, the agency sandbox kind and per-sandbox spend", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const repo = new Repo(db);
    for (const role of ["family", "followup"] as const) {
      const id = repo.createCall({ sandboxId: "demo", callSid: `CA-${role}`, role, direction: "outbound", personId: null, from: null, to: null, now: NOW });
      expect(repo.getCall(id)).toMatchObject({ role, attemptId: null, followupId: null });
    }
    db.prepare("INSERT INTO sandboxes (id, kind, created_at) VALUES ('ag1', 'agency', ?)").run(NOW.toISOString());
    expect(repo.sandboxKind("ag1")).toBe("agency");
    expect(repo.sandboxKind("demo")).toBe("demo");
    repo.addSpend({ sandboxId: "demo", day: "2026-12-10", twilioUsd: 0.5, llmUsd: 0.1, campaignId: "camp_x" });
    repo.addSpend({ sandboxId: "ag1", day: "2026-12-10", twilioUsd: 0.25, llmUsd: 0 });
    expect(repo.spendForDay("2026-12-10")).toEqual({ twilioUsd: 0.75, llmUsd: 0.1 });
    expect(repo.spendForDay("2026-12-10", "ag1")).toEqual({ twilioUsd: 0.25, llmUsd: 0 });
    expect(repo.campaignSpend("camp_x")).toBeCloseTo(0.6);
  });

  it("records consent for seeded caregivers", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    expect(db.prepare("SELECT consent_at, consent_source FROM caregivers WHERE id = 'cg_minh'").get()).toEqual({ consent_at: NOW.toISOString(), consent_source: "seed" });
  });

  it("stores each Twilio callback once and ends a call once", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const repo = new Repo(db);
    expect(repo.recordTwilioEvent(realSid(1), "status:ringing", NOW)).toBe(true);
    expect(repo.recordTwilioEvent(realSid(1), "status:ringing", NOW)).toBe(false);
    const id = repo.createCall({ sandboxId: "demo", callSid: realSid(2), role: "candidate", direction: "outbound", personId: "cg_minh", from: null, to: null, attemptId: "att_1", now: NOW });
    expect(repo.getCall(id)?.attemptId).toBe("att_1");
    expect(repo.endCall(id, "completed", NOW)).toBe(true);
    expect(repo.endCall(id, "again", NOW)).toBe(false);
  });

  it("reads lastRealCallAt from one indexed row", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const repo = new Repo(db);
    repo.createCall({ sandboxId: "demo", callSid: "CA1", role: "callout", direction: "inbound", personId: null, from: null, to: null, now: new Date("2026-12-10T11:00:00Z") });
    repo.createCall({ sandboxId: "demo", callSid: realSid(3), role: "callout", direction: "inbound", personId: null, from: null, to: null, now: new Date("2026-12-10T10:30:00Z") });
    expect(repo.lastRealCallAt()?.toISOString()).toBe("2026-12-10T10:30:00.000Z");
    const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT started_at FROM calls INDEXED BY calls_real_started WHERE call_sid GLOB '${REAL_SID_GLOB}' ORDER BY started_at DESC LIMIT 1`).all() as { detail: string }[];
    expect(plan.map((p) => p.detail).join(" ")).toContain("calls_real_started");
  });

  it("upgrades a Plan 2a database, keeping its rows", () => {
    const path = join(mkdtempSync(join(tmpdir(), "covered-schema-")), "old.db");
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE sandboxes (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('demo','judge')), created_at TEXT NOT NULL, expires_at TEXT);
      CREATE TABLE calls (id TEXT PRIMARY KEY, sandbox_id TEXT NOT NULL REFERENCES sandboxes(id), call_sid TEXT UNIQUE,
        role TEXT NOT NULL CHECK (role IN ('callout','candidate','scheduler')), direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
        person_id TEXT, from_number TEXT, to_number TEXT, started_at TEXT NOT NULL, ended_at TEXT, end_reason TEXT);
      CREATE TABLE spend (day TEXT PRIMARY KEY, twilio_est REAL NOT NULL DEFAULT 0, llm_est REAL NOT NULL DEFAULT 0);
      INSERT INTO sandboxes VALUES ('demo', 'demo', '2026-12-01T00:00:00Z', NULL);
      INSERT INTO calls (id, sandbox_id, call_sid, role, direction, started_at) VALUES ('call_old', 'demo', 'CA9', 'callout', 'inbound', '2026-12-01T00:00:00Z');
      INSERT INTO spend VALUES ('2026-12-01', 1.5, 0.5);`);
    old.close();
    const db = openDb(path);
    const repo = new Repo(db);
    expect(repo.getCall("call_old")).toMatchObject({ role: "callout", callSid: "CA9", attemptId: null });
    expect(repo.spendForDay("2026-12-01")).toEqual({ twilioUsd: 1.5, llmUsd: 0.5 });
    expect(repo.spendForDay("2026-12-01", "_unattributed")).toEqual({ twilioUsd: 1.5, llmUsd: 0.5 });
    db.prepare("UPDATE sandboxes SET kind = 'agency' WHERE id = 'demo'").run();
    repo.createCall({ sandboxId: "demo", callSid: "CA10", role: "family", direction: "outbound", personId: null, from: null, to: null, now: NOW });
    db.close();
  });
});
