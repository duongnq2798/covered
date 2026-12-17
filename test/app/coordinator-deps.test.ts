import { describe, expect, it, vi } from "vitest";
import { calloutDepsFor, coordinatorOnError } from "../../src/app/coordinator-deps.js";
import { Repo } from "../../src/domain/repo.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry, type ToolContext } from "../../src/tools/registry.js";
import { answer, harness } from "../coordination/harness.js";

const ctxFor = (h: ReturnType<typeof harness>): ToolContext => ({
  sandboxId: "demo", callId: "call_lan", role: "callout", personId: "cg_lan", now: () => h.clock.now(), repo: new Repo(h.db), requestEnd: vi.fn(),
});
const report = { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null };

describe("callout tools wired to the coordinator", () => {
  it("report_callout starts the campaign and names who is being called; cancel_callout wraps calls up", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const registry = new ToolRegistry(calloutTools(calloutDepsFor(h.coord)));
    const ctx = ctxFor(h);
    const r = await registry.execute("report_callout", report, ctx);
    expect(r).toMatchObject({ ok: true, say: "I'm calling Minh, Grace and Rosa now.", data: { finding_cover: true, calling: ["Minh", "Grace", "Rosa"] } });
    const campaignId = (r as { data: { campaign_id: string } }).data.campaign_id;
    const again = await registry.execute("report_callout", report, ctx);
    expect(again).toMatchObject({ ok: true, say: "That call-out was already logged and I'm working on it." });
    expect(h.dialer.dialed).toHaveLength(3);

    await h.clock.advance(4000);
    expect(await registry.execute("cancel_callout", { campaign_id: campaignId }, ctx)).toMatchObject({ ok: true, say: "Done, the shift is back with you." });
    await h.clock.advance(1000);
    expect(h.status(campaignId)).toBe("CANCELLED");
    expect(h.wrapUps.map((w) => w.reason)).toEqual(["closed"]);
  });

  it("only names people whose phones are actually being called: every dial failed -> no 'calling' claim", async () => {
    const fail = { kind: "dial_error", error: "boom" } as const;
    const h = harness({ scripts: new Proxy({}, { get: () => fail }) }); // every phone refuses the call
    const registry = new ToolRegistry(calloutTools(calloutDepsFor(h.coord)));
    const r = await registry.execute("report_callout", report, ctxFor(h));
    const campaignId = (r as { data: { campaign_id: string } }).data.campaign_id;
    expect(h.coord.board(campaignId).escalation).not.toBeNull();
    expect(r).toMatchObject({ ok: true, data: { calling: [], finding_cover: false } });
    const say = (r as { say: string }).say;
    expect(say).toBe("I've passed this to Dana, who will take it from here.");
    expect(say).not.toMatch(/calling|Minh|Grace|Rosa/);
  });

  it("a repeat report after the campaign escalated tells the same truth: not working on it, not finding cover", async () => {
    const fail = { kind: "dial_error", error: "boom" } as const;
    const h = harness({ scripts: new Proxy({}, { get: () => fail }) });
    const registry = new ToolRegistry(calloutTools(calloutDepsFor(h.coord)));
    const first = await registry.execute("report_callout", report, ctxFor(h));
    const again = await registry.execute("report_callout", report, ctxFor(h));
    expect(again).toMatchObject({ ok: true, data: { already_reported: true, calling: [], finding_cover: false }, say: "I've passed this to Dana, who will take it from here." });
    expect((first as { say: string }).say).toBe((again as { say: string }).say);
  });

  it("a call-out after the shift started: the caller hears the board's own line, nobody is called", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    await h.clock.advanceTo(new Date("2026-12-10T14:00:00Z"));
    const registry = new ToolRegistry(calloutTools(calloutDepsFor(h.coord)));
    const r = await registry.execute("report_callout", report, ctxFor(h));
    const campaignId = (r as { data: { campaign_id: string } }).data.campaign_id;
    expect(h.dialer.dialed).toEqual([]);
    expect(r).toMatchObject({ ok: true, data: { calling: [], finding_cover: false } });
    expect((r as { say: string }).say).toBe(h.coord.board(campaignId).callerHears?.text);
    expect((r as { say: string }).say).toBe("Your shift has already started, so I've passed this straight to Dana instead of calling around.");
  });

  it("names only the lanes still live when some dials failed", async () => {
    const h = harness({ scripts: { cg_minh: answer(), cg_grace: { kind: "dial_error", error: "boom" } } });
    const registry = new ToolRegistry(calloutTools(calloutDepsFor(h.coord)));
    const r = await registry.execute("report_callout", report, ctxFor(h));
    expect(r).toMatchObject({ ok: true, say: "I'm calling Minh and Rosa now.", data: { calling: ["Minh", "Rosa"] } });
  });

  it("cancel_callout on an unknown campaign is a clean not-found, not a crash", async () => {
    const h = harness();
    const registry = new ToolRegistry(calloutTools(calloutDepsFor(h.coord)));
    expect(await registry.execute("cancel_callout", { campaign_id: "camp_nope" }, ctxFor(h))).toMatchObject({ ok: false, error: "not_found", say: "I couldn't find that call-out." });
  });

  it("coordinatorOnError sends coordinator errors to the app logger instead of dropping them", () => {
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const err = new Error("dial blew up");
    coordinatorOnError(log)(err, "dial");
    expect(log.error).toHaveBeenCalledWith({ err, where: "dial" }, "coordinator dial failed");
  });
});
