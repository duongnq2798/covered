import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { EventStore } from "../../src/coordination/events.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { buildServer } from "../../src/server.js";
import { runCampaignSim } from "../../src/sim/campaign-sim.js";
import { foldEvents } from "../../src/shared/board-reducer.js";
import type { CampaignListResponse, CampaignSummary } from "../../src/shared/api.js";
import { demoStory, SHIFT, story } from "../shared/story.js";
import { addStory, rig } from "./rig.js";

async function withTwoCampaigns() {
  const r = await rig();
  const filled = addStory(r.events, demoStory().events);
  const other = story("cmp_2");
  other.add(100, { type: "campaign.created", shift: { ...SHIFT, shiftId: "sh_lan_2", clientName: "Mr. Okafor" }, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "family" }, rulesVersion: 1, mode: "ask_first", escalateAt: other.at(580), tz: "America/New_York" });
  const second = addStory(r.events, other.events);
  const elsewhere = story("cmp_9", "another_sandbox");
  elsewhere.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_x", firstName: "Xu", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: elsewhere.at(480), tz: "America/New_York" });
  addStory(r.events, elsewhere.events);
  return { ...r, filled, second };
}

describe("Repo.recentCampaignIds", () => {
  it("lists campaigns of one sandbox, most recently active first", async () => {
    const { repo } = await withTwoCampaigns();
    expect(repo.recentCampaignIds("demo", 10)).toEqual(["cmp_2", "cmp_1"]);
    expect(repo.recentCampaignIds("demo", 1)).toEqual(["cmp_2"]);
    expect(repo.recentCampaignIds("nobody", 10)).toEqual([]);
  });
});

describe("Repo.recentCampaignIds with Plan 1 leftovers", () => {
  it("counts only campaigns that have a campaign.created event, so old ids never crowd out real ones", async () => {
    const { repo, db, events } = await rig();
    addStory(events, demoStory().events);
    for (const id of ["old_1", "old_2"]) {
      db.prepare("INSERT INTO events (sandbox_id, campaign_id, type, payload, at) VALUES ('demo', ?, 'callout.reported', '{}', '2026-12-10T11:00:00.000Z')").run(id);
    }
    expect(repo.recentCampaignIds("demo", 1)).toEqual(["cmp_1"]);
  });
});

describe("GET /api/campaigns", () => {
  it("summarizes each campaign from its folded events", async () => {
    const { app, filled } = await withTwoCampaigns();
    const res = await app.inject({ method: "GET", url: "/api/campaigns" });
    expect(res.statusCode).toBe(200);
    const body = res.json() as CampaignListResponse;
    expect(body.campaigns.map((c) => c.campaignId)).toEqual(["cmp_2", "cmp_1"]);
    expect(body.campaigns[1]).toEqual({
      campaignId: "cmp_1", sandboxId: "demo", shiftId: "sh_lan_1", status: "FILLED", clientName: "Mrs. Alvarez", calloutFirstName: "Lan",
      openedAt: "2026-12-10T10:02:00.000Z", closedAt: "2026-12-10T10:02:17.000Z", timeToFillMs: 17_000, lastEventId: filled.at(-1)!.id, source: "sim",
    } satisfies CampaignSummary);
    expect(body.campaigns[0]).toMatchObject({ status: "CREATED", clientName: "Mr. Okafor", timeToFillMs: null, closedAt: null });
  });

  it("clamps the limit to 1–50 and ignores nonsense", async () => {
    const { app } = await withTwoCampaigns();
    const count = async (q: string) => ((await app.inject({ method: "GET", url: `/api/campaigns${q}` })).json() as CampaignListResponse).campaigns.length;
    expect(await count("?limit=1")).toBe(1);
    expect(await count("?limit=0")).toBe(1);
    expect(await count("?limit=abc")).toBe(2);
    expect(await count("?limit=9999")).toBe(2);
  });
});

describe("GET /api/campaigns/:id and /events", () => {
  it("returns one summary and the full event list", async () => {
    const { app, filled } = await withTwoCampaigns();
    expect((await app.inject({ method: "GET", url: "/api/campaigns/cmp_1" })).json()).toMatchObject({ campaignId: "cmp_1", status: "FILLED" });
    const res = await app.inject({ method: "GET", url: "/api/campaigns/cmp_1/events" });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { campaignId: string; events: typeof filled };
    expect(body.campaignId).toBe("cmp_1");
    expect(body.events).toEqual(filled);
    expect(foldEvents(body.events)).toEqual(foldEvents(filled));
  });

  it("answers 404 JSON for unknown, malformed or oversized ids, and never a 500", async () => {
    const { app } = await withTwoCampaigns();
    for (const id of ["nope", "..%2F..%2Fetc", "a.b", "%00", "x".repeat(81)]) {
      for (const suffix of ["", "/events"]) {
        const res = await app.inject({ method: "GET", url: `/api/campaigns/${id}${suffix}` });
        expect(res.statusCode, `${id}${suffix}`).toBe(404);
        expect(res.headers["content-type"]).toMatch(/application\/json/);
      }
    }
    // Longer than Fastify's maxParamLength (100): the router refuses it before our handler, still as JSON.
    const huge = await app.inject({ method: "GET", url: `/api/campaigns/${"x".repeat(500)}/events` });
    expect(huge.statusCode).toBe(414);
    expect(huge.headers["content-type"]).toMatch(/application\/json/);
    expect((await app.inject({ method: "GET", url: "/api/campaigns/nope" })).json()).toEqual({ error: "not_found", message: "No campaign with this id." });
  });

  it("never reveals a campaign stored under another sandbox: the same 404 as an unknown id", async () => {
    const { app } = await withTwoCampaigns();
    const unknown = (await app.inject({ method: "GET", url: "/api/campaigns/nope" })).json();
    for (const suffix of ["", "/events"]) {
      const res = await app.inject({ method: "GET", url: `/api/campaigns/cmp_9${suffix}` });
      expect(res.statusCode, `cmp_9${suffix}`).toBe(404);
      expect(res.json()).toEqual(unknown);
    }
    const list = (await app.inject({ method: "GET", url: "/api/campaigns" })).json() as CampaignListResponse;
    expect(list.campaigns.map((c) => c.campaignId)).not.toContain("cmp_9");
  });

  it("answers malformed percent-escapes under /api with 400 in the ApiError shape", async () => {
    const { app } = await withTwoCampaigns();
    for (const id of ["%", "%zz", "%E0%A4%A"]) {
      const res = await app.inject({ method: "GET", url: `/api/campaigns/${id}` });
      expect(res.statusCode, id).toBe(400);
      expect(res.headers["content-type"]).toMatch(/application\/json/);
      expect(res.json()).toEqual({ error: "bad_request", message: "The request URL is malformed." });
    }
  });

  it("does not exist on a server built without an event store", async () => {
    const { app } = await rig({ withEvents: false });
    expect((await app.inject({ method: "GET", url: "/api/campaigns" })).statusCode).toBe(404);
  });
});

describe("a real SIM run", () => {
  it("list summary, detail summary and the stored campaigns.status agree", async () => {
    const sim = await runCampaignSim({ now: new Date("2026-12-10T10:02:00Z"), goals: { cg_minh: { kind: "accept" } } });
    const app = await buildServer({ config: loadConfig({}), repo: new Repo(sim.db), llm: new FakeLlm([]), log: createLogger("silent"), events: new EventStore(sim.db) });
    const list = (await app.inject({ method: "GET", url: "/api/campaigns" })).json() as CampaignListResponse;
    const detail = (await app.inject({ method: "GET", url: `/api/campaigns/${sim.campaignId}` })).json() as CampaignSummary;
    const stored = (sim.db.prepare("SELECT status FROM campaigns WHERE id = ?").get(sim.campaignId) as { status: string }).status;
    expect(list.campaigns).toEqual([detail]);
    expect(detail.status).toBe(stored);
    expect(detail.status).toBe("FILLED");
    sim.db.close();
  });
});

describe("GET /api/campaigns scope", () => {
  it("leaves out a campaign that has any event from another sandbox, as the detail route does", async () => {
    const { app, events } = await withTwoCampaigns();
    events.append({ sandboxId: "another_sandbox", campaignId: "cmp_1", at: "2026-12-10T10:02:50.000Z", type: "callout.update", text: "stray" });
    const list = (await app.inject("/api/campaigns")).json<CampaignListResponse>();
    expect(list.campaigns.map((c) => c.campaignId)).toEqual(["cmp_2"]);
    expect((await app.inject("/api/campaigns/cmp_1")).statusCode).toBe(404);
  });
});
