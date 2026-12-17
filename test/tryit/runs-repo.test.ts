import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { migrate, openDb } from "../../src/domain/db.js";
import { purgeSandbox, RunsRepo } from "../../src/tryit/runs-repo.js";

const NOW = new Date("2026-12-12T10:00:00Z");
const row = (id: string, sb: string) => ({ id, sandboxId: sb, campaignId: `cmp_${id}`, writeKeyHash: "h", ipHash: "ip1", createdAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 7 * 86_400_000).toISOString() });

describe("RunsRepo", () => {
  it("inserts, finds, ends once, and lists expired runs", () => {
    const db = openDb(":memory:");
    const runs = new RunsRepo(db);
    runs.insert(row("r1", "sb1"));
    expect(runs.find("r1")).toMatchObject({ id: "r1", endedAt: null });
    expect(runs.end("r1", "finished", NOW)).toBe(true);
    expect(runs.end("r1", "time_limit", NOW)).toBe(false); // the first end stands
    expect(runs.find("r1")?.endReason).toBe("finished");
    expect(runs.expired(new Date(NOW.getTime() + 8 * 86_400_000)).map((r) => r.id)).toEqual(["r1"]);
    expect(runs.find("nope")).toBeNull();
  });

  it("two runs, same instant: separate rows, counted per IP", () => {
    const db = openDb(":memory:");
    const runs = new RunsRepo(db);
    runs.insert(row("r1", "sb1"));
    runs.insert(row("r2", "sb2"));
    expect(runs.countForIpSince("ip1", new Date(NOW.getTime() - 1000))).toBe(2);
    expect(runs.live().map((r) => r.id).sort()).toEqual(["r1", "r2"]);
  });
});

describe("purgeSandbox", () => {
  it("removes every row of a judge sandbox and nothing of the demo", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    seedSandbox(db, { sandboxId: "run_x", now: NOW, idPrefix: "x_", kind: "judge" });
    new RunsRepo(db).insert(row("rx", "run_x"));
    // A run's working rows: campaign, attempt, call, turn, tool call, event, followup, spend, staff, twilio event.
    db.prepare("INSERT INTO campaigns (id, sandbox_id, shift_id, callout_caregiver_id, reason_category, status, created_at) VALUES ('cmp_rx','run_x','x_sh_lan_1','x_cg_lan','sick','DIALING',?)").run(NOW.toISOString());
    db.prepare("INSERT INTO attempts (id, campaign_id, caregiver_id, wave, rank, status) VALUES ('at_rx','cmp_rx','x_cg_minh',1,1,'calling')").run();
    db.prepare("INSERT INTO calls (id, sandbox_id, call_sid, role, direction, started_at) VALUES ('call_rx','run_x','SIMrx','candidate','outbound',?)").run(NOW.toISOString());
    db.prepare("INSERT INTO turns (call_id, idx, user_text, spoken, t_prompt, t_done) VALUES ('call_rx',0,'hi','hello',0,1)").run();
    db.prepare("INSERT INTO tool_calls (call_id, name, input, result, ok, duration_ms, at) VALUES ('call_rx','x','{}','{}',1,1,?)").run(NOW.toISOString());
    db.prepare("INSERT INTO twilio_events (call_sid, event, at) VALUES ('SIMrx','completed',?)").run(NOW.toISOString());
    db.prepare("INSERT INTO events (sandbox_id, campaign_id, type, at) VALUES ('run_x','cmp_rx','t',?)").run(NOW.toISOString());
    db.prepare("INSERT INTO campaign_spend (campaign_id, sandbox_id) VALUES ('cmp_rx','run_x')").run();
    db.prepare("INSERT INTO followups (event_id, sandbox_id, campaign_id, kind, to_name, line, status, created_at, updated_at) VALUES (1,'run_x','cmp_rx','family','n','l','planned',?,?)").run(NOW.toISOString(), NOW.toISOString());
    db.prepare("INSERT INTO staff (id, sandbox_id, name, role, webauthn_user_id, created_at) VALUES ('s1','run_x','A','owner','w1',?)").run(NOW.toISOString());
    db.prepare("INSERT INTO offers_ledger (caregiver_id, week, count) VALUES ('x_cg_minh','2026-W50',1)").run();
    const before = db.prepare("SELECT COUNT(*) AS n FROM caregivers WHERE sandbox_id = 'demo'").get();
    purgeSandbox(db, "run_x");
    for (const t of ["caregivers", "clients", "shifts", "rules", "runs", "campaigns", "calls", "events", "campaign_spend", "followups", "staff"]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE sandbox_id = 'run_x'`).get(), t).toEqual({ n: 0 });
    }
    for (const [t, where] of [["credentials", "caregiver_id LIKE 'x_%'"], ["client_contacts", "client_id LIKE 'x_%'"], ["offers_ledger", "caregiver_id LIKE 'x_%'"], ["attempts", "campaign_id = 'cmp_rx'"], ["turns", "call_id = 'call_rx'"], ["tool_calls", "call_id = 'call_rx'"], ["twilio_events", "call_sid = 'SIMrx'"]]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${where}`).get(), t).toEqual({ n: 0 });
    }
    expect(db.prepare("SELECT COUNT(*) AS n FROM sandboxes WHERE id = 'run_x'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM caregivers WHERE sandbox_id = 'demo'").get()).toEqual(before);
  });

  it("folds the sandbox's spend into _unattributed, leaving the day's total unchanged", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "run_x", now: NOW, idPrefix: "x_", kind: "judge" });
    db.prepare("INSERT INTO spend (sandbox_id, day, twilio_est, llm_est) VALUES ('run_x','2026-12-12',0.25,0.5)").run();
    db.prepare("INSERT INTO spend (sandbox_id, day, twilio_est, llm_est) VALUES ('_unattributed','2026-12-12',1,2)").run();
    const total = () => db.prepare("SELECT SUM(twilio_est) AS t, SUM(llm_est) AS l FROM spend WHERE day = '2026-12-12'").get();
    const before = total();
    purgeSandbox(db, "run_x");
    expect(db.prepare("SELECT COUNT(*) AS n FROM spend WHERE sandbox_id = 'run_x'").get()).toEqual({ n: 0 });
    expect(total()).toEqual(before);
    expect(db.prepare("SELECT twilio_est AS t, llm_est AS l FROM spend WHERE sandbox_id = '_unattributed'").get()).toEqual({ t: 1.25, l: 2.5 });
  });

  it("refuses to purge anything but a judge sandbox", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    expect(() => purgeSandbox(db, "demo")).toThrow(/judge/);
  });
});

describe("phone runs", () => {
  const base = { sandboxId: "run_x", campaignId: "k1", writeKeyHash: "w", ipHash: "ip1", createdAt: "2026-12-13T10:00:00.000Z", expiresAt: "2026-12-20T10:00:00.000Z" };
  it("a run is text by default; a phone run keeps its mode and hash", () => {
    const db = openDb(":memory:");
    const runs = new RunsRepo(db);
    runs.insert({ ...base, id: "t1" });
    runs.insert({ ...base, id: "p1", sandboxId: "run_y", mode: "phone", phoneHash: "h1" });
    expect(runs.find("t1")).toMatchObject({ mode: "text", phoneHash: null });
    expect(runs.find("p1")).toMatchObject({ mode: "phone", phoneHash: "h1" });
    expect(runs.findBySandbox("run_y")?.id).toBe("p1");
  });
  it("counts phone runs per hash and per day since a time", () => {
    const db = openDb(":memory:");
    const runs = new RunsRepo(db);
    runs.insert({ ...base, id: "p1", mode: "phone", phoneHash: "h1", createdAt: "2026-12-12T23:00:00.000Z" });
    runs.insert({ ...base, id: "p2", mode: "phone", phoneHash: "h1" });
    runs.insert({ ...base, id: "p3", mode: "phone", phoneHash: "h2" });
    runs.insert({ ...base, id: "t1" });
    const since = new Date("2026-12-13T00:00:00Z");
    expect(runs.countPhoneSince("h1", since)).toBe(1);
    expect(runs.countPhoneRunsSince(since)).toBe(2);
  });
  it("code refusals are counted per IP hash since a time and purged by age", () => {
    const db = openDb(":memory:");
    const runs = new RunsRepo(db);
    runs.recordCodeRefusal("ip1", new Date("2026-12-12T23:59:00Z"));
    runs.recordCodeRefusal("ip1", new Date("2026-12-13T01:00:00Z"));
    runs.recordCodeRefusal("ip2", new Date("2026-12-13T01:00:00Z"));
    expect(runs.countCodeRefusalsSince("ip1", new Date("2026-12-13T00:00:00Z"))).toBe(1);
    runs.purgeCodeRefusalsBefore(new Date("2026-12-13T00:00:00Z"));
    expect((db.prepare("SELECT COUNT(*) AS n FROM tryit_phone_refusals").get() as { n: number }).n).toBe(2);
  });
  it("an old database gets the new columns, the index and the table", () => {
    const db = openDb(":memory:");
    db.exec("DROP TABLE runs; DROP TABLE tryit_phone_refusals;");
    db.exec(`CREATE TABLE runs (id TEXT PRIMARY KEY, sandbox_id TEXT NOT NULL, campaign_id TEXT NOT NULL, write_key_hash TEXT NOT NULL,
      ip_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, ended_at TEXT, end_reason TEXT)`);
    migrate(db);
    db.exec(readFileSync(new URL("../../db/schema.sql", import.meta.url), "utf8")); // as openDb does on the next boot
    migrate(db);
    const cols = (db.prepare("PRAGMA table_info(runs)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(["mode", "phone_hash"]));
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'runs_phone'").get()).toBeTruthy();
  });
});
