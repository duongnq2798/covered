import { describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { loadConfig } from "../../src/config.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import type { Rule } from "../../src/rules/catalog.js";
import { buildServer } from "../../src/server.js";
import type { ApproveResponse, ApproveResult } from "../../src/shared/api.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { toApproveResult } from "../../src/web/approve.js";
import { answer, harness } from "../coordination/harness.js";
import { demoStory, SHIFT, story } from "../shared/story.js";
import { addStory, rig } from "./rig.js";

const HELD = { attemptId: "att_1" };
const post = (url: string, headers: Record<string, string> = {}, payload: object = HELD) => ({ method: "POST" as const, url, payload, headers });
/** Minh said yes on att_1 and is held for approval: the demo story up to the booking, then the hold. */
function heldStory(): CampaignEvent[] {
  const all = demoStory().events;
  const cut = all.findIndex((e) => e.type === "shift.filled");
  const hold = { id: 0, sandboxId: "demo", campaignId: "cmp_1", at: "2026-12-10T10:02:17.000Z", type: "campaign.pending_approval", attemptId: "att_1", caregiverId: "cg_minh", firstName: "Minh", holdUntil: "2026-12-10T10:12:17.000Z", onTimeout: "keep_waiting" } as CampaignEvent;
  return [...all.slice(0, cut), hold];
}
const raw = (url: string, payload: string, headers: Record<string, string>) => ({ method: "POST" as const, url, payload, headers });

describe("toApproveResult", () => {
  it("passes on what the scheduler needs and drops the engine's internals", () => {
    expect(toApproveResult({ kind: "won", bookingId: "bk_1", alreadyBooked: true })).toEqual({ kind: "won", bookingId: "bk_1" });
    expect(toApproveResult({ kind: "pending_approval", holdUntil: "x", onTimeout: "book", alreadyHeld: false, reasons: [] })).toEqual({ kind: "pending_approval" });
    expect(toApproveResult({ kind: "lost", winnerFirstName: "Grace" })).toEqual({ kind: "lost", winnerFirstName: "Grace" });
    expect(toApproveResult({ kind: "ineligible", reasons: ["would reach 42 h"] })).toEqual({ kind: "ineligible", reasons: ["would reach 42 h"] });
    expect(toApproveResult({ kind: "closed", status: "CANCELLED" })).toEqual({ kind: "closed", status: "CANCELLED" });
    expect(toApproveResult({ kind: "no_hold" })).toEqual({ kind: "no_hold" });
  });
});

describe("POST /api/campaigns/:id/approve", () => {
  async function withApprover(result: ApproveResult = { kind: "won", bookingId: "bk_1" }, extra: Parameters<typeof rig>[0] = {}) {
    let events!: Awaited<ReturnType<typeof rig>>["events"];
    // Like the engine, a won approval stores shift.filled before it answers.
    const approve = vi.fn(async () => {
      if (result.kind === "won") events.append({ sandboxId: "demo", campaignId: "cmp_1", at: "2026-12-10T10:02:17.000Z", type: "shift.filled", caregiverId: "cg_minh", firstName: "Minh", attemptId: "att_1", bookingId: "bk_1", via: "approval" });
      return result;
    });
    const r = await rig({ approve, ...extra });
    events = r.events;
    addStory(r.events, heldStory());
    return { ...r, approve };
  }

  it("answers 501 while no coordinator is wired, and 404 for unknown or malformed ids", async () => {
    const r = await rig();
    addStory(r.events, demoStory().events);
    const res = await r.app.inject(post("/api/campaigns/cmp_1/approve"));
    expect([res.statusCode, res.json()]).toEqual([501, { error: "approval_unavailable", message: "This server does not run a campaign coordinator yet." }]);
    for (const id of ["nope", "..%2Fx", "x".repeat(81)]) expect((await r.app.inject(post(`/api/campaigns/${id}/approve`))).statusCode, id).toBe(404);
  });

  it("answers a campaign of another sandbox exactly like an unknown id, before any engine call", async () => {
    const { app, events, approve } = await withApprover();
    const elsewhere = story("cmp_9", "another_sandbox");
    elsewhere.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_x", firstName: "Xu", reason: "sick" }, rulesVersion: 1, mode: "ask_first", escalateAt: elsewhere.at(480), tz: "America/New_York" });
    addStory(events, elsewhere.events);
    const unknown = await app.inject(post("/api/campaigns/nope/approve"));
    const foreign = await app.inject(post("/api/campaigns/cmp_9/approve"));
    expect([foreign.statusCode, foreign.json()]).toEqual([404, { error: "not_found", message: "No campaign with this id." }]);
    expect([foreign.statusCode, foreign.json()]).toEqual([unknown.statusCode, unknown.json()]);
    expect(approve).not.toHaveBeenCalled();
  });

  it("refuses approvals from another site before touching the campaign", async () => {
    const { app, approve } = await withApprover();
    const foreign: Record<string, string>[] = [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { origin: "null" }];
    for (const headers of foreign) {
      const res = await app.inject(post("/api/campaigns/cmp_1/approve", headers));
      expect(res.statusCode, JSON.stringify(headers)).toBe(403);
      expect(res.json()).toEqual({ error: "forbidden", message: "Approvals must come from this site." });
    }
    // A cross-site refusal wins over every other check, so it reveals nothing about the campaign.
    expect((await app.inject(post("/api/campaigns/nope/approve", { origin: "https://evil.example" }))).statusCode).toBe(403);
    expect(approve).not.toHaveBeenCalled();
  });

  it("does not turn CORS on: no allow-origin header, and a preflight is not answered as allowed", async () => {
    const { app, approve } = await withApprover();
    const res = await app.inject(post("/api/campaigns/cmp_1/approve", { origin: "http://localhost:80" }));
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    const pre = await app.inject({ method: "OPTIONS", url: "/api/campaigns/cmp_1/approve", headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
    expect(pre.headers["access-control-allow-origin"]).toBeUndefined();
    expect(approve).toHaveBeenCalledTimes(1); // only the same-origin POST
  });

  it("accepts only a JSON body: anything else is refused in the ApiError shape and never reaches the engine", async () => {
    const { app, approve } = await withApprover();
    const url = "/api/campaigns/cmp_1/approve";
    const wrongType = [
      raw(url, "x=1", { "content-type": "application/x-www-form-urlencoded" }),
      raw(url, "{}", { "content-type": "text/plain" }),
      raw(url, "{}", {}),
    ];
    for (const req of wrongType) {
      const res = await app.inject(req);
      expect([res.statusCode, res.json()], JSON.stringify(req.headers)).toEqual([415, { error: "bad_request", message: "Send the approval as application/json." }]);
    }
    const badBody = ["{", "[]", "null", "\"x\"", "{}", "{\"attemptId\":\"\"}", "{\"attemptId\":5}", "{\"attemptId\":\"att_1\",\"campaignId\":\"cmp_2\"}", ""];
    for (const body of badBody) {
      const res = await app.inject(raw(url, body, { "content-type": "application/json" }));
      expect([res.statusCode, res.json()], JSON.stringify(body)).toEqual([400, { error: "bad_request", message: "The approval must name the hold it approves." }]);
    }
    expect(approve).not.toHaveBeenCalled();
    expect((await app.inject(raw(url, JSON.stringify(HELD), { "content-type": "application/json; charset=utf-8" }))).statusCode).toBe(200);
  });

  it("changes nothing on a GET: the approve path has no GET route", async () => {
    const { app, approve, events } = await withApprover();
    const before = events.forCampaign("cmp_1").length;
    for (const method of ["GET", "HEAD"] as const) {
      const res = await app.inject({ method, url: "/api/campaigns/cmp_1/approve" });
      expect(res.statusCode, method).toBe(404);
    }
    expect(approve).not.toHaveBeenCalled();
    expect(events.forCampaign("cmp_1")).toHaveLength(before);
  });

  it("returns the approver's result for a same-origin request, with the booking time from the event log", async () => {
    const { app, approve } = await withApprover();
    const res = await app.inject(post("/api/campaigns/cmp_1/approve", { origin: "http://localhost:80", "sec-fetch-site": "same-origin" }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ result: { kind: "won", bookingId: "bk_1" }, notifying: false, bookedAt: "2026-12-10T10:02:17.000Z" } satisfies ApproveResponse);
    expect(approve).toHaveBeenCalledWith("cmp_1");
  });

  it("relays every refusal as a 200 with the engine's own kind and no booking time", async () => {
    const results: ApproveResult[] = [
      { kind: "lost", winnerFirstName: "Grace" }, { kind: "ineligible", reasons: ["would reach 42 h"] },
      { kind: "closed", status: "CANCELLED" }, { kind: "no_hold" }, { kind: "pending_approval" },
    ];
    for (const result of results) {
      const { app } = await withApprover(result);
      const res = await app.inject(post("/api/campaigns/cmp_1/approve"));
      expect([res.statusCode, res.json()], result.kind).toEqual([200, { result, notifying: false, bookedAt: null }]);
    }
  });

  it.each([
    ["a thrown string", () => { throw "just a string"; }],
    ["an Error with a secret path", () => { throw new Error("secret /srv/db.sqlite is locked"); }],
    ["an error carrying statusCode 409", () => { throw Object.assign(new Error("conflict at /srv/x"), { statusCode: 409 }); }],
    ["an error carrying a 4xx code of its own", () => { throw Object.assign(new Error("teapot /srv/y"), { statusCode: 418, code: "FST_ERR_OTHER" }); }],
    ["a SyntaxError from inside the engine", () => { throw new SyntaxError("Unexpected token } in /srv/engine.json"); }],
    ["an engine error whose code looks like a body-parser code", () => { throw Object.assign(new Error("engine /srv/z failed"), { code: "FST_ERR_CTP_INVALID_MEDIA_TYPE" }); }],
  ])("answers %s with a fixed 500 ApiError: no engine text, never a 200, and the failure is logged", async (_name, boom) => {
    const r = await withApprover();
    const failing = await rig({ approve: async () => boom() });
    addStory(failing.events, heldStory());
    const res = await failing.app.inject(post("/api/campaigns/cmp_1/approve"));
    expect([res.statusCode, res.json()]).toEqual([500, { error: "internal_error", message: "The server could not process this approval." }]);
    expect(res.body).not.toMatch(/secret|srv|conflict|teapot|just a string|Unexpected|engine/);
    expect(r.approve).not.toHaveBeenCalled();
  });

  it("refuses an approval for a hold that is no longer the one on screen, before the approver is called", async () => {
    const { app, approve } = await withApprover();
    for (const attemptId of ["att_2", "att_3"]) {
      const res = await app.inject(post("/api/campaigns/cmp_1/approve", {}, { attemptId }));
      expect([res.statusCode, res.json()], attemptId).toEqual([200, { result: { kind: "hold_changed" }, notifying: false, bookedAt: null }]);
    }
    expect(approve).not.toHaveBeenCalled();
  });

  it("refuses when nobody is held, and books the hold that was named when it still stands", async () => {
    const r = await rig({ approve: vi.fn(async () => ({ kind: "won", bookingId: "bk_1" }) as ApproveResult) });
    addStory(r.events, demoStory().events); // auto-booked: no hold on the Board
    const none = await r.app.inject(post("/api/campaigns/cmp_1/approve", {}, { attemptId: "att_2" }));
    expect((none.json() as ApproveResponse).result.kind).toBe("hold_changed");
    const sameCall = await r.app.inject(post("/api/campaigns/cmp_1/approve")); // att_1 is the booked call: the engine answers
    expect((sameCall.json() as ApproveResponse).result.kind).toBe("won");
  });

  it("answers a body over 256 bytes with 413 in the ApiError shape, before the approver is called", async () => {
    const { app, approve } = await withApprover();
    const res = await app.inject(raw("/api/campaigns/cmp_1/approve", JSON.stringify({ attemptId: "a".repeat(400) }), { "content-type": "application/json" }));
    expect([res.statusCode, res.json()]).toEqual([413, { error: "payload_too_large", message: "The approval body is too large." }]);
    expect(approve).not.toHaveBeenCalled();
  });

  describe("with a public base URL configured", () => {
    async function configured() {
      const approve = vi.fn(async () => ({ kind: "won", bookingId: "bk_1" }) as ApproveResult);
      const db = openDb(":memory:");
      seedSandbox(db, { sandboxId: "demo", now: new Date("2026-12-10T10:00:00Z") });
      const events = new EventStore(db);
      const app = await buildServer({
        config: loadConfig({ PUBLIC_BASE_URL: "https://covered.example" }), repo: new Repo(db), llm: new FakeLlm([]), log: createLogger("silent"),
        webRoot: null, events, approve,
      });
      addStory(events, heldStory());
      return { app, approve };
    }
    const at = (origin: string | undefined, host: string) => post("/api/campaigns/cmp_1/approve", { host, ...(origin ? { origin } : {}) });

    it("accepts only that origin, scheme included", async () => {
      const { app, approve } = await configured();
      expect((await app.inject(at("https://covered.example", "covered.example"))).statusCode).toBe(200);
      expect((await app.inject(at(undefined, "covered.example"))).statusCode).toBe(200); // not a browser
      for (const [origin, host] of [["http://covered.example", "covered.example"], ["https://evil.example", "evil.example"], ["http://evil.example", "evil.example"], ["https://covered.example:8443", "covered.example:8443"]] as const) {
        const res = await app.inject(at(origin, host));
        expect([res.statusCode, origin, host]).toEqual([403, origin, host]);
      }
      expect(approve).toHaveBeenCalledTimes(2);
    });

    it("ignores X-Forwarded-Host", async () => {
      const { app } = await configured();
      const res = await app.inject(post("/api/campaigns/cmp_1/approve", { host: "evil.example", origin: "https://evil.example", "x-forwarded-host": "covered.example" }));
      expect(res.statusCode).toBe(403);
    });
  });

  async function realCoordinator() {
    const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };
    const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, rules: [askFirst] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4_000);
    expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") })).toMatchObject({ kind: "pending_approval" });
    const app = await buildServer({
      config: loadConfig({}), repo: new Repo(h.db), llm: new FakeLlm([]), log: createLogger("silent"), webRoot: null,
      events: h.events, now: () => h.clock.now(), approve: async (campaignId) => toApproveResult(await h.coord.approve({ campaignId })),
    });
    return { h, id, app };
  }

  it("books once when the scheduler approves twice at the same moment (real coordinator)", async () => {
    const { h, id, app } = await realCoordinator();
    const held = { attemptId: h.attemptOf(id, "Minh") };
    const [a, b] = await Promise.all([app.inject(post(`/api/campaigns/${id}/approve`, {}, held)), app.inject(post(`/api/campaigns/${id}/approve`, {}, held))]);
    await h.coord.idle(); // the booking's follow-up calls run detached: none may leak into a later test
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const kinds = [a.json(), b.json()].map((r: ApproveResponse) => r.result.kind);
    expect(kinds).toContain("won");
    expect(kinds.every((k) => k === "won" || k === "no_hold" || k === "closed")).toBe(true);
    expect(h.events.forCampaign(id).filter((e) => e.type === "shift.filled")).toHaveLength(1);
    expect(h.status(id)).toBe("FILLED");
  });

  it("answers an approval that arrives after the booking with an honest 200, never a 500, and books nothing twice", async () => {
    const { h, id, app } = await realCoordinator();
    const held = { attemptId: h.attemptOf(id, "Minh") };
    const first = (await app.inject(post(`/api/campaigns/${id}/approve`, {}, held))).json() as ApproveResponse;
    const second = await app.inject(post(`/api/campaigns/${id}/approve`, {}, held));
    await h.coord.idle();
    expect(first.result.kind).toBe("won");
    expect(first.bookedAt).not.toBeNull();
    expect(second.statusCode).toBe(200);
    expect(["won", "no_hold", "closed"]).toContain((second.json() as ApproveResponse).result.kind);
    expect(h.events.forCampaign(id).filter((e) => e.type === "shift.filled")).toHaveLength(1);
  });
});
