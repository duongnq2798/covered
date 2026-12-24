import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ACTIVE_STATUSES_SQL } from "./types.js";

export type Db = DatabaseSync;

const SCHEMA = readFileSync(new URL("../../db/schema.sql", import.meta.url), "utf8");

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

function columns(db: Db, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

/** Adds missing columns to an existing table (none when it does not exist); returns the names it added. */
function addColumns(db: Db, table: string, wanted: Record<string, string>): string[] {
  const have = columns(db, table);
  const added: string[] = [];
  if (have.length === 0) return added;
  for (const [name, ddl] of Object.entries(wanted)) {
    if (!have.includes(name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
      added.push(name);
    }
  }
  return added;
}

/** "CA" + 32 lowercase hex: a real Twilio Call SID. SIM, test and fake SIDs never match (status page). */
export const REAL_SID_GLOB = `CA${"[0-9a-f]".repeat(32)}`;

/**
 * SQLite cannot alter a CHECK constraint or a primary key, so a table whose stored DDL lacks `marker` is rebuilt from the
 * DDL in schema.sql, keeping every row (shared columns copied; new columns take their defaults). Foreign keys are off during
 * the swap, as SQLite's table-rebuild procedure requires; references resolve to the new table by name.
 */
function rebuildIfOld(db: Db, table: string, marker: string): void {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { sql: string } | undefined;
  if (!row || row.sql.includes(marker)) return;
  const ddl = new RegExp(String.raw`CREATE TABLE IF NOT EXISTS ${table} \([\s\S]*?\n\);`).exec(SCHEMA)?.[0];
  if (!ddl) throw new Error(`${table} DDL not found in schema.sql`);
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    inTransaction(db, () => {
      db.exec(ddl.replace(`CREATE TABLE IF NOT EXISTS ${table}`, `CREATE TABLE ${table}_v2`));
      const newCols = columns(db, `${table}_v2`);
      const shared = columns(db, table).filter((c) => newCols.includes(c)).join(", ");
      db.exec(`INSERT INTO ${table}_v2 (${shared}) SELECT ${shared} FROM ${table}`);
      db.exec(`DROP TABLE ${table}`);
      db.exec(`ALTER TABLE ${table}_v2 RENAME TO ${table}`);
    });
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

function rebuildCampaignsIfOld(db: Db): void {
  if (columns(db, "campaigns").length === 0) return; // a partial database (some tests) has no campaigns table
  rebuildIfOld(db, "campaigns", "PENDING_APPROVAL");
  db.exec("DROP INDEX IF EXISTS campaigns_one_active_per_shift");
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS campaigns_one_open_per_shift ON campaigns(shift_id) WHERE status IN ${ACTIVE_STATUSES_SQL}`);
}

/** Brings a database created by an older schema up to date (CREATE TABLE IF NOT EXISTS adds no columns). */
export function migrate(db: Db): void {
  addColumns(db, "turns", { synthetic: "INTEGER NOT NULL DEFAULT 0" });
  addColumns(db, "caregivers", {
    gender: "TEXT NOT NULL DEFAULT 'unspecified'",
    languages: `TEXT NOT NULL DEFAULT '["en"]'`,
    allergies: "TEXT NOT NULL DEFAULT '[]'",
  });
  addColumns(db, "attempts", {
    played_by_ai: "INTEGER NOT NULL DEFAULT 0",
    amd_result: "TEXT",
    started_at: "TEXT",
    ended_at: "TEXT",
    yes_while_held: "INTEGER NOT NULL DEFAULT 0",
    reoffer: "INTEGER NOT NULL DEFAULT 0",
  });
  const consentAdded = addColumns(db, "caregivers", { consent_at: "TEXT", consent_source: "TEXT", opted_out_at: "TEXT" });
  rebuildIfOld(db, "sandboxes", "'agency'");
  rebuildIfOld(db, "calls", "'family'");
  rebuildIfOld(db, "spend", "sandbox_id");
  rebuildCampaignsIfOld(db);
  // Seeded demo and judge rosters are fictional people: when the consent columns first appear, their consent is the seed's.
  // Agency rosters never get a backfilled consent (spec §2.7, §8 TCPA).
  if (consentAdded.includes("consent_at")) {
    db.exec(`UPDATE caregivers SET consent_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), consent_source = 'seed'
      WHERE consent_at IS NULL AND sandbox_id IN (SELECT id FROM sandboxes WHERE kind IN ('demo','judge'))`);
  }
  if (columns(db, "calls").length > 0) db.exec(`CREATE INDEX IF NOT EXISTS calls_real_started ON calls(started_at) WHERE call_sid GLOB '${REAL_SID_GLOB}'`);
  // Try it by calling in (2026-12-18) widens the mode CHECK: a runs table from before is rebuilt, its rows kept.
  rebuildIfOld(db, "runs", "'call_in'");
  if (columns(db, "runs").length > 0) db.exec("CREATE INDEX IF NOT EXISTS runs_ip ON runs(ip_hash, created_at)");
  addColumns(db, "runs", { mode: "TEXT NOT NULL DEFAULT 'text'", phone_hash: "TEXT", dial_error: "TEXT", receipt_code: "TEXT" });
  // Created here, not in schema.sql: on an old database schema.sql runs before this adds phone_hash, so the index would fail there.
  if (columns(db, "runs").includes("phone_hash")) db.exec("CREATE INDEX IF NOT EXISTS runs_phone ON runs(phone_hash, created_at)");
  if (columns(db, "runs").includes("receipt_code")) db.exec("CREATE UNIQUE INDEX IF NOT EXISTS runs_receipt_code ON runs(receipt_code) WHERE receipt_code IS NOT NULL");
}

const depth = new WeakMap<Db, number>();

/** How many `inTransaction` levels are open on this connection (0 outside any transaction). */
export function transactionDepth(db: Db): number {
  return depth.get(db) ?? 0;
}

/**
 * Runs fn in a transaction. Re-entrant: a nested call becomes a SAVEPOINT, so a failing inner block rolls back
 * only its own writes. fn must be synchronous (node:sqlite is synchronous; an await would leave the transaction open).
 */
export function inTransaction<T>(db: Db, fn: () => T): T {
  const level = depth.get(db) ?? 0;
  const savepoint = `sp_${level}`;
  db.exec(level === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${savepoint}`);
  depth.set(db, level + 1);
  try {
    const result = fn();
    if (result instanceof Promise) throw new Error("inTransaction callback must be synchronous");
    db.exec(level === 0 ? "COMMIT" : `RELEASE ${savepoint}`);
    return result;
  } catch (err) {
    db.exec(level === 0 ? "ROLLBACK" : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
    throw err;
  } finally {
    depth.set(db, level);
  }
}
