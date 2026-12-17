import { beforeEach, describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry, type ToolContext } from "../../src/tools/registry.js";

const NOW = new Date("2026-12-10T10:02:00Z");
let db: Db;
let ctx: ToolContext;
let registry: ToolRegistry;

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  const repo = new Repo(db);
  ctx = { sandboxId: "demo", callId: "call_x", role: "callout", personId: "cg_lan", now: () => NOW, repo, requestEnd: vi.fn() };
  registry = new ToolRegistry(calloutTools());
});

const status = (id: string) => (db.prepare("SELECT status FROM shifts WHERE id=?").get(id) as { status: string }).status;

describe("report_callout", () => {
  it("opens the caller's shift and is honest that auto-calling is off in this build", async () => {
    const r = await registry.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ already_reported: false, finding_cover: false, calling: [] });
    expect(r.say).toBe("Your call-out is logged for the office.");
    expect(status("sh_lan_1")).toBe("open");
  });

  it("uses startCampaign when provided", async () => {
    const reg = new ToolRegistry(calloutTools({ startCampaign: async () => ({ calling: ["Minh", "Rosa"] }) }));
    const r = await reg.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, ctx);
    expect(r).toMatchObject({ ok: true, data: { finding_cover: true, calling: ["Minh", "Rosa"] } });
  });

  it("reporting again calls startCampaign again for the same campaign and stays honest", async () => {
    const startCampaign = vi.fn(async (_campaignId: string) => ({ calling: ["Minh"] }));
    const reg = new ToolRegistry(calloutTools({ startCampaign }));
    const input = { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } as const;
    const first = await reg.execute("report_callout", input, ctx);
    const second = await reg.execute("report_callout", input, ctx);
    expect(startCampaign).toHaveBeenCalledTimes(2);
    const id1 = startCampaign.mock.calls[0]?.[0];
    const id2 = startCampaign.mock.calls[1]?.[0];
    expect(id1).toEqual(expect.any(String));
    expect(id2).toBe(id1);
    expect(first).toMatchObject({ ok: true, data: { already_reported: false, finding_cover: true, calling: ["Minh"] } });
    expect(second).toMatchObject({ ok: true, data: { campaign_id: id1, already_reported: true, finding_cover: true, calling: ["Minh"] } });
  });

  it("returns internal_error when startCampaign throws", async () => {
    const reg = new ToolRegistry(calloutTools({ startCampaign: async () => { throw new Error("dialer down"); } }));
    const r = await reg.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, ctx);
    expect(r).toEqual({ ok: false, error: "internal_error", say: "Something went wrong on my end.", retryable: false });
  });

  it("refuses another caregiver's shift and leaves it untouched", async () => {
    const minhCtx = { ...ctx, personId: "cg_minh" };
    const r = await registry.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, minhCtx);
    expect(r).toMatchObject({ ok: false, error: "not_your_shift" });
    expect(status("sh_lan_1")).toBe("scheduled");
  });

  it("refuses unknown callers", async () => {
    const r = await registry.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, { ...ctx, personId: null });
    expect(r).toMatchObject({ ok: false, error: "unknown_caller" });
  });
});

describe("other call-out tools", () => {
  it("cancel_callout restores the shift", async () => {
    const r = await registry.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, ctx);
    if (!r.ok) throw new Error("setup");
    const campaignId = (r.data as { campaign_id: string }).campaign_id;
    expect(await registry.execute("cancel_callout", { campaign_id: campaignId }, ctx)).toMatchObject({ ok: true });
    expect(status("sh_lan_1")).toBe("scheduled");
  });

  it("log_late_arrival only works on the caller's own shift", async () => {
    expect(await registry.execute("log_late_arrival", { shift_id: "sh_lan_1", eta_minutes: 30 }, ctx)).toMatchObject({ ok: true });
    expect(await registry.execute("log_late_arrival", { shift_id: "sh_lan_1", eta_minutes: 30 }, { ...ctx, personId: "cg_minh" }))
      .toMatchObject({ ok: false, error: "cannot_log_late" });
  });

  it("log_late_arrival refuses a shift that has already ended", async () => {
    const afterEnd = { ...ctx, now: () => new Date("2026-12-10T18:00:00Z") };
    expect(await registry.execute("log_late_arrival", { shift_id: "sh_lan_1", eta_minutes: 30 }, afterEnd))
      .toMatchObject({ ok: false, error: "cannot_log_late", retryable: false });
  });

  it("escalate_to_scheduler records an event and does not pretend to dial", async () => {
    const r = await registry.execute("escalate_to_scheduler", { reason: "safety", summary: "Client fell" }, ctx);
    expect(r).toMatchObject({ ok: true, data: { dialing_scheduler: false }, say: "I've logged this for the office." });
    const n = (db.prepare("SELECT COUNT(*) n FROM events WHERE type='escalation.requested'").get() as { n: number }).n;
    expect(n).toBe(1);
  });

  it("end_call asks the session to end", async () => {
    await registry.execute("end_call", { outcome: "reported" }, ctx);
    expect(ctx.requestEnd).toHaveBeenCalledWith("reported");
  });
});
