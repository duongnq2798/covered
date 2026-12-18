import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { inTransaction, openDb } from "../../src/domain/db.js";
import { ACTIVE_CAMPAIGN_STATUSES } from "../../src/domain/types.js";

const cols = (db: DatabaseSync, t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
const tables = (db: DatabaseSync) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name);

// The Plan 1 schema for the tables this migration touches, as it exists in deployed or local databases.
const PLAN1_SCHEMA = `
CREATE TABLE sandboxes (id TEXT PRIMARY KEY, kind TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT);
CREATE TABLE caregivers (id TEXT PRIMARY KEY, sandbox_id TEXT NOT NULL REFERENCES sandboxes(id), kind TEXT NOT NULL DEFAULT 'caregiver',
  first_name TEXT NOT NULL, phone TEXT NOT NULL, skills TEXT NOT NULL DEFAULT '[]', home_lat REAL NOT NULL DEFAULT 0, home_lng REAL NOT NULL DEFAULT 0,
  preferred_language TEXT NOT NULL DEFAULT 'en-US', weekly_hours_scheduled REAL NOT NULL DEFAULT 0, reliability REAL NOT NULL DEFAULT 0.9,
  calls_opt_in INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE shifts (id TEXT PRIMARY KEY, sandbox_id TEXT NOT NULL, client_id TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL,
  assignee_id TEXT, status TEXT NOT NULL, covered_at TEXT);
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  callout_caregiver_id TEXT NOT NULL REFERENCES caregivers(id),
  reason_category TEXT NOT NULL,
  handover_note TEXT,
  status TEXT NOT NULL CHECK (status IN ('CREATED','RANKING','DIALING','FILLED','ESCALATED','HANDED_OFF','CANCELLED','UNFILLED')),
  followup_preference TEXT CHECK (followup_preference IN ('stay','callback')),
  wave INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  filled_at TEXT,
  filled_by TEXT
);
CREATE UNIQUE INDEX campaigns_one_active_per_shift ON campaigns(shift_id) WHERE status IN ('CREATED','RANKING','DIALING');
CREATE TABLE attempts (id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns(id), caregiver_id TEXT NOT NULL REFERENCES caregivers(id),
  call_sid TEXT, wave INTEGER NOT NULL, rank INTEGER NOT NULL, rank_reasons TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, decline_reason TEXT);
INSERT INTO sandboxes VALUES ('demo', 'demo', '2026-12-01T00:00:00Z', NULL);
INSERT INTO caregivers (id, sandbox_id, first_name, phone) VALUES ('cg_lan', 'demo', 'Lan', '+15550100001');
INSERT INTO shifts VALUES ('sh_1', 'demo', 'cl_1', '2026-12-10T13:00:00Z', '2026-12-10T17:00:00Z', NULL, 'open', NULL);
INSERT INTO campaigns (id, sandbox_id, shift_id, callout_caregiver_id, reason_category, status, followup_preference, created_at)
  VALUES ('cmp_old', 'demo', 'sh_1', 'cg_lan', 'sick', 'DIALING', 'callback', '2026-12-10T10:02:00Z');
INSERT INTO attempts (id, campaign_id, caregiver_id, wave, rank, status) VALUES ('att_old', 'cmp_old', 'cg_lan', 1, 1, 'ringing');
`;

describe("schema v2", () => {
  it("creates the new tables and columns on a fresh database", () => {
    const db = openDb(":memory:");
    for (const t of ["rule_versions", "rules", "proposed_rules", "decision_traces", "credentials", "client_contacts", "offers_ledger", "test_runs", "spend"]) {
      expect(tables(db)).toContain(t);
    }
    expect(cols(db, "caregivers")).toEqual(expect.arrayContaining(["gender", "languages", "allergies"]));
    expect(cols(db, "campaigns")).toEqual(expect.arrayContaining(["rules_version", "held_for", "held_until", "booking_id"]));
    expect(cols(db, "attempts")).toEqual(expect.arrayContaining(["played_by_ai", "amd_result", "started_at", "ended_at"]));
  });

  it("indexes one open campaign per shift over exactly the active statuses", () => {
    const db = openDb(":memory:");
    const idx = db.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND name='campaigns_one_open_per_shift'").get() as { sql: string };
    for (const s of ACTIVE_CAMPAIGN_STATUSES) expect(idx.sql).toContain(`'${s}'`);
    expect(idx.sql).not.toContain("'FILLED'");
  });
});

describe("migrating a Plan 1 database file", () => {
  const plan1File = () => {
    const file = join(mkdtempSync(join(tmpdir(), "covered-db-")), "old.db");
    const old = new DatabaseSync(file);
    old.exec(PLAN1_SCHEMA);
    old.close();
    return file;
  };

  it("adds columns, widens the campaign status check and keeps every row and reference", () => {
    const db = openDb(plan1File());
    expect(cols(db, "caregivers")).toContain("languages");
    expect(db.prepare("SELECT id, status, followup_preference FROM campaigns").all()).toEqual([
      { id: "cmp_old", status: "DIALING", followup_preference: "callback" },
    ]);
    db.prepare("UPDATE campaigns SET status = 'PENDING_APPROVAL', held_for = 'cg_lan' WHERE id = 'cmp_old'").run();
    expect(() => db.prepare("INSERT INTO attempts (id, campaign_id, caregiver_id, wave, rank, status) VALUES ('a2', 'nope', 'cg_lan', 1, 1, 'x')").run())
      .toThrow(/FOREIGN KEY/);
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='campaigns'").all() as { name: string }[]).map((r) => r.name);
    expect(indexes).toContain("campaigns_one_open_per_shift");
    expect(indexes).not.toContain("campaigns_one_active_per_shift");
  });

  it("is idempotent when the database is opened again", () => {
    const file = plan1File();
    openDb(file).close();
    const db = openDb(file);
    expect((db.prepare("SELECT COUNT(*) n FROM campaigns").get() as { n: number }).n).toBe(1);
  });

  it("blocks a second active campaign for the same shift, including PENDING_APPROVAL and ESCALATED", () => {
    const db = openDb(plan1File());
    db.prepare("UPDATE campaigns SET status = 'ESCALATED' WHERE id = 'cmp_old'").run();
    expect(() => db.prepare(`INSERT INTO campaigns (id, sandbox_id, shift_id, callout_caregiver_id, reason_category, status, created_at)
      VALUES ('cmp_2', 'demo', 'sh_1', 'cg_lan', 'sick', 'CREATED', '2026-12-10T10:05:00Z')`).run()).toThrow(/UNIQUE/);
  });
});

describe("migrating a runs table from before call-in mode", () => {
  it("widens the mode check to call_in, adds dial_error, and keeps every run and both indexes", () => {
    const file = join(mkdtempSync(join(tmpdir(), "covered-db-")), "runs.db");
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE runs (id TEXT PRIMARY KEY, sandbox_id TEXT NOT NULL, campaign_id TEXT NOT NULL, write_key_hash TEXT NOT NULL,
      ip_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'text' CHECK (mode IN ('text','phone')), phone_hash TEXT, ended_at TEXT,
      end_reason TEXT CHECK (end_reason IN ('finished','time_limit','spend_cap','dropped')));
      INSERT INTO runs (id, sandbox_id, campaign_id, write_key_hash, ip_hash, created_at, expires_at, mode, phone_hash)
        VALUES ('r1', 'run_r1', 'cmp_1', 'k', 'ip', '2026-12-17T10:00:00Z', '2026-12-24T10:00:00Z', 'phone', 'h');`);
    old.close();
    const db = openDb(file);
    expect(db.prepare("SELECT id, mode, phone_hash, dial_error FROM runs").all()).toEqual([{ id: "r1", mode: "phone", phone_hash: "h", dial_error: null }]);
    db.prepare(`INSERT INTO runs (id, sandbox_id, campaign_id, write_key_hash, ip_hash, created_at, expires_at, mode)
      VALUES ('r2', 'run_r2', '', 'k', 'ip', '2026-12-18T10:00:00Z', '2026-12-25T10:00:00Z', 'call_in')`).run();
    expect(() => db.prepare("UPDATE runs SET mode = 'fax' WHERE id = 'r1'").run()).toThrow(/CHECK/);
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='runs'").all() as { name: string }[]).map((r) => r.name);
    expect(indexes).toEqual(expect.arrayContaining(["runs_ip", "runs_phone"]));
    db.close();
    openDb(file).close(); // idempotent
  });
});

describe("inTransaction", () => {
  const setup = () => {
    const db = openDb(":memory:");
    db.exec("CREATE TABLE t (v TEXT)");
    const values = () => (db.prepare("SELECT v FROM t ORDER BY v").all() as { v: string }[]).map((r) => r.v);
    return { db, values };
  };

  it("nests: a failing inner block rolls back only its own writes", () => {
    const { db, values } = setup();
    inTransaction(db, () => {
      db.prepare("INSERT INTO t VALUES ('outer')").run();
      expect(() => inTransaction(db, () => {
        db.prepare("INSERT INTO t VALUES ('inner')").run();
        throw new Error("inner failed");
      })).toThrow("inner failed");
    });
    expect(values()).toEqual(["outer"]);
  });

  it("a failing outer block rolls back committed inner blocks too", () => {
    const { db, values } = setup();
    expect(() => inTransaction(db, () => {
      inTransaction(db, () => db.prepare("INSERT INTO t VALUES ('inner')").run());
      throw new Error("outer failed");
    })).toThrow("outer failed");
    expect(values()).toEqual([]);
    inTransaction(db, () => db.prepare("INSERT INTO t VALUES ('after')").run());
    expect(values()).toEqual(["after"]);
  });

  it("refuses an async callback and rolls back", () => {
    const { db, values } = setup();
    expect(() => inTransaction(db, (() => {
      db.prepare("INSERT INTO t VALUES ('x')").run();
      return Promise.resolve();
    }) as () => unknown)).toThrow(/synchronous/);
    expect(values()).toEqual([]);
  });
});
