import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { DatabaseSync } from "node:sqlite";
import { migrate, openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";

const NOW = new Date("2026-12-10T10:02:00Z");
let db: Db;
let repo: Repo;

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW, callerPhone: "+84900000001" });
  repo = new Repo(db);
});

const shiftStatus = (id: string) =>
  db.prepare("SELECT status, assignee_id FROM shifts WHERE id = ?").get(id) as { status: string; assignee_id: string | null };

describe("people and shifts", () => {
  it("finds a caregiver by phone within the sandbox", () => {
    expect(repo.findPersonByPhone("demo", "+84900000001")?.firstName).toBe("Lan");
    expect(repo.findPersonByPhone("other", "+84900000001")).toBeNull();
    expect(repo.findPersonByPhone("demo", "+10000000000")).toBeNull();
  });

  it("lists Lan's upcoming shifts in order with client names", () => {
    const shifts = repo.upcomingShifts("cg_lan", NOW, 36);
    expect(shifts.map((s) => s.id)).toEqual(["sh_lan_1", "sh_lan_2"]);
    expect(shifts[0]?.clientName).toBe("Mrs. Alvarez");
    expect(shifts[0]?.street).toBe("Pine Street");
    expect(shifts[0]?.activeCampaignId).toBeNull();
  });
});

describe("createCallout", () => {
  it("opens the shift and creates a CREATED campaign", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: "Dog is friendly", now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.alreadyExisted).toBe(false);
    expect(r.campaign.status).toBe("CREATED");
    expect(shiftStatus("sh_lan_1")).toEqual({ status: "open", assignee_id: null });
    expect(repo.upcomingShifts("cg_lan", NOW, 36)[0]?.activeCampaignId).toBe(r.campaign.id);
  });

  it("is idempotent for a duplicate report", () => {
    const a = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    const b = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    expect(a.ok && b.ok && b.alreadyExisted && a.campaign.id === b.campaign.id).toBe(true);
  });

  it("refuses another caregiver's shift and changes nothing", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_minh", reason: "sick", note: null, now: NOW });
    expect(r).toEqual({ ok: false, error: "not_your_shift" });
    expect(shiftStatus("sh_lan_1")).toEqual({ status: "scheduled", assignee_id: "cg_lan" });
  });

  it("refuses unknown, other-sandbox and past shifts", () => {
    expect(repo.createCallout({ sandboxId: "demo", shiftId: "nope", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW }))
      .toEqual({ ok: false, error: "shift_not_found" });
    expect(repo.createCallout({ sandboxId: "other", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW }))
      .toEqual({ ok: false, error: "shift_not_found" });
    const later = new Date("2026-12-20T00:00:00Z");
    expect(repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: later }))
      .toEqual({ ok: false, error: "shift_in_past" });
  });
});

describe("cancelCallout", () => {
  it("restores the shift to the original caregiver", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error("setup failed");
    expect(repo.cancelCallout({ campaignId: r.campaign.id, caregiverId: "cg_lan", now: NOW })).toEqual({ ok: true });
    expect(shiftStatus("sh_lan_1")).toEqual({ status: "scheduled", assignee_id: "cg_lan" });
    expect(repo.getCampaign(r.campaign.id)?.status).toBe("CANCELLED");
  });

  it("writes who cancelled on the event: the caller took the call-out back", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error("setup failed");
    repo.cancelCallout({ campaignId: r.campaign.id, caregiverId: "cg_lan", now: NOW });
    const row = db.prepare("SELECT payload FROM events WHERE campaign_id = ? AND type = 'campaign.cancelled'").get(r.campaign.id) as { payload: string };
    // The Board shows the green "No open shifts" only for this cancel, so it must be said, never assumed.
    expect(JSON.parse(row.payload)).toEqual({ by: "caller" });
  });

  it("refuses when someone already covered it, or when it isn't yours", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error("setup failed");
    expect(repo.cancelCallout({ campaignId: r.campaign.id, caregiverId: "cg_minh", now: NOW })).toEqual({ ok: false, error: "not_yours" });
    db.prepare("UPDATE shifts SET status='covered', assignee_id='cg_minh' WHERE id='sh_lan_1'").run();
    expect(repo.cancelCallout({ campaignId: r.campaign.id, caregiverId: "cg_lan", now: NOW })).toEqual({ ok: false, error: "too_late" });
  });
});

describe("calls and metrics", () => {
  it("adds the synthetic column to a turns table created before it existed", () => {
    const old = new DatabaseSync(":memory:");
    old.exec(`CREATE TABLE turns (id INTEGER PRIMARY KEY AUTOINCREMENT, call_id TEXT NOT NULL, idx INTEGER NOT NULL,
      user_text TEXT NOT NULL, spoken TEXT NOT NULL, interrupted INTEGER NOT NULL DEFAULT 0, t_prompt INTEGER NOT NULL,
      t_first_delta INTEGER, t_first_send INTEGER, t_done INTEGER NOT NULL, tool_ms TEXT NOT NULL DEFAULT '{}')`);
    migrate(old);
    migrate(old); // idempotent
    const cols = (old.prepare("PRAGMA table_info(turns)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("synthetic");
  });

  it("records calls, turns and tool calls", () => {
    const callId = repo.createCall({ sandboxId: "demo", callSid: "CA1", role: "callout", direction: "inbound", personId: "cg_lan", from: "+84900000001", to: "+15550000000", now: NOW });
    expect(repo.getCall(callId)?.personId).toBe("cg_lan");
    repo.recordTurn(callId, { userText: "hi", spoken: "Hello", interrupted: false, synthetic: false, tPrompt: 1000, tFirstDelta: 1400, tFirstSend: 1410, tDone: 2000, toolMs: {} });
    expect(repo.lastTurn(callId)?.idx).toBe(0);
    expect(repo.latencyRows()).toEqual([{ tPrompt: 1000, tFirstDelta: 1400, tFirstSend: 1410 }]);
    repo.recordTurn(callId, { userText: "[silent]", spoken: "Still there?", interrupted: false, synthetic: true, tPrompt: 5000, tFirstDelta: 5900, tFirstSend: 5910, tDone: 6000, toolMs: {} });
    expect(repo.lastTurn(callId)).toMatchObject({ idx: 1, synthetic: true });
    expect(repo.latencyRows()).toEqual([{ tPrompt: 1000, tFirstDelta: 1400, tFirstSend: 1410 }]);
    repo.recordToolCall({ callId, name: "end_call", input: { outcome: "x" }, result: { ok: true }, ok: true, durationMs: 3, now: NOW });
    expect((db.prepare("SELECT COUNT(*) n FROM tool_calls").get() as { n: number }).n).toBe(1);
    repo.endCall(callId, "completed", NOW);
    expect((db.prepare("SELECT end_reason FROM calls WHERE id=?").get(callId) as { end_reason: string }).end_reason).toBe("completed");
  });
});

const campaignRows = (shiftId: string) =>
  db.prepare("SELECT id, status FROM campaigns WHERE shift_id = ?").all(shiftId) as { id: string; status: string }[];
const eventCount = (type: string) =>
  (db.prepare("SELECT COUNT(*) n FROM events WHERE type = ?").get(type) as { n: number }).n;

describe("authorization and guards", () => {
  it("logLateArrival only accepts the assigned caregiver, and only on an open future scheduled shift", () => {
    const args = { shiftId: "sh_lan_1", etaMinutes: 15, callId: "call_x", now: NOW };
    expect(repo.logLateArrival({ ...args, caregiverId: "cg_minh" })).toBe(false);
    expect(eventCount("shift.late_arrival")).toBe(0);
    expect(repo.logLateArrival({ ...args, caregiverId: "cg_lan" })).toBe(true);
    expect(eventCount("shift.late_arrival")).toBe(1);
  });

  it("logLateArrival refuses an ended shift and a cancelled shift", () => {
    const afterEnd = new Date("2026-12-10T18:00:00Z");
    expect(repo.logLateArrival({ shiftId: "sh_lan_1", caregiverId: "cg_lan", etaMinutes: 5, callId: "call_x", now: afterEnd })).toBe(false);
    db.prepare("UPDATE shifts SET status='cancelled' WHERE id='sh_lan_1'").run();
    expect(repo.logLateArrival({ shiftId: "sh_lan_1", caregiverId: "cg_lan", etaMinutes: 5, callId: "call_x", now: NOW })).toBe(false);
    expect(eventCount("shift.late_arrival")).toBe(0);
  });

  it("setFollowupPreference is owner-only", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error("setup failed");
    expect(repo.setFollowupPreference(r.campaign.id, "cg_minh", "callback")).toBe(false);
    expect(repo.getCampaign(r.campaign.id)?.followupPreference).toBeNull();
    expect(repo.setFollowupPreference(r.campaign.id, "cg_lan", "callback")).toBe(true);
    expect(repo.getCampaign(r.campaign.id)?.followupPreference).toBe("callback");
  });

  it("createCallout refuses a shift that is not scheduled", () => {
    db.prepare("UPDATE shifts SET status='cancelled' WHERE id='sh_lan_2'").run();
    expect(repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_2", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW }))
      .toEqual({ ok: false, error: "shift_not_scheduled" });
    expect(campaignRows("sh_lan_2")).toEqual([]);
  });

  it("cancelCallout returns not_found for an unknown campaign", () => {
    expect(repo.cancelCallout({ campaignId: "cmp_missing", caregiverId: "cg_lan", now: NOW })).toEqual({ ok: false, error: "not_found" });
  });

  it("cancelCallout refuses once the campaign is FILLED by someone else", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error("setup failed");
    db.prepare("UPDATE campaigns SET status='FILLED', filled_by='cg_minh' WHERE id=?").run(r.campaign.id);
    db.prepare("UPDATE shifts SET status='covered', assignee_id='cg_minh' WHERE id='sh_lan_1'").run();
    expect(repo.cancelCallout({ campaignId: r.campaign.id, caregiverId: "cg_lan", now: NOW })).toEqual({ ok: false, error: "too_late" });
    expect(shiftStatus("sh_lan_1")).toEqual({ status: "covered", assignee_id: "cg_minh" });
  });

  it("a duplicate createCallout leaves the shift open with exactly one campaign", () => {
    repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    expect(shiftStatus("sh_lan_1")).toEqual({ status: "open", assignee_id: null });
    expect(campaignRows("sh_lan_1")).toHaveLength(1);
  });
});
