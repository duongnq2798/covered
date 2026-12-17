import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { buildServer } from "../../src/server.js";
import { canApprove, canReadTranscripts, type StaffAuth, type StaffSession } from "../../src/web/staff-auth.js";
import { answer, harness } from "../coordination/harness.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { maskEvent } from "../../src/web/redact.js";
import { openStream } from "./sse-client.js";

const dana: StaffSession = { staffId: "st_1", sandboxId: "demo", name: "Dana", role: "scheduler" };
const authAs = (s: StaffSession | null): StaffAuth => ({ sessionFor: (_req: FastifyRequest) => s });

async function world(o: { kind?: "demo" | "agency"; session?: StaffSession | null; https?: boolean; limits?: Record<string, number> } = {}) {
  const h = harness({ scripts: { cg_minh: answer() } });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  await h.coord.laneTurn(h.attemptOf(id, "Minh"), { speaker: "person", text: "call me at +1 555 010 0002 instead" });
  if (o.kind === "agency") h.db.prepare("UPDATE sandboxes SET kind = 'agency' WHERE id = 'demo'").run();
  const app = await buildServer({
    config: loadConfig({ PUBLIC_BASE_URL: o.https ? "https://h.example" : "http://localhost:8080" }),
    repo: new Repo(h.db), llm: new FakeLlm([]), log: createLogger("silent"), events: h.events, webRoot: null,
    staffAuth: authAs(o.session ?? null), limits: o.limits,
    approve: async () => ({ kind: "hold_changed" }) as never,
  });
  return { h, id, app };
}

describe("staff gates (pure)", () => {
  it("agency needs a session of that sandbox; demo is masked and approvable", () => {
    expect(canReadTranscripts("agency", null, "demo")).toBe("denied");
    expect(canReadTranscripts("agency", { ...dana, sandboxId: "other" }, "demo")).toBe("denied");
    expect(canReadTranscripts("agency", dana, "demo")).toBe("full");
    expect(canReadTranscripts("demo", null, "demo")).toBe("masked");
    expect(canApprove("agency", null, "demo")).toBe(false);
    expect(canApprove("agency", dana, "demo")).toBe(true);
    expect(canApprove("demo", null, "demo")).toBe(true);
  });
});

describe("transcript exposure", () => {
  it("demo: events keep names and mask phone numbers", async () => {
    const { app, id } = await world();
    const res = await app.inject(`/api/campaigns/${id}/events`);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Minh");
    expect(res.body).toContain("call me at ***02 instead");
    expect(res.body).not.toContain("010 0002");
  });

  it("agency: 401 sign_in_required without a session, 403 for another sandbox's staff, full text for its own", async () => {
    for (const [session, status] of [[null, 401], [{ ...dana, sandboxId: "other" }, 403], [dana, 200]] as const) {
      const { app, id } = await world({ kind: "agency", session });
      for (const url of [`/api/campaigns/${id}/events`, `/api/campaigns/${id}`, `/api/campaigns/${id}/stream`, "/api/campaigns"]) {
        if (status === 200 && url.endsWith("/stream")) continue; // a granted stream never ends; covered by the cap test below
        const res = await app.inject(url);
        expect(res.statusCode, `${url} with ${JSON.stringify(session)}`).toBe(status);
        if (status === 401) expect(res.json()).toMatchObject({ error: "sign_in_required" });
      }
      if (status === 200) expect((await app.inject(`/api/campaigns/${id}/events`)).body).toContain("+1 555 010 0002");
      const approve = await app.inject({ method: "POST", url: `/api/campaigns/${id}/approve`, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, payload: { attemptId: "x" } });
      expect(approve.statusCode).toBe(status);
    }
  });
});

describe("rate limits, stream caps and HSTS", () => {
  it("answers 429 rate_limited past the demo approval budget", async () => {
    const { app, id } = await world({ limits: { approvalsPerMinute: 2 } });
    const post = () => app.inject({ method: "POST", url: `/api/campaigns/${id}/approve`, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, payload: { attemptId: "x" } });
    expect((await post()).statusCode).toBe(200);
    expect((await post()).statusCode).toBe(200);
    const third = await post();
    expect(third.statusCode).toBe(429);
    expect(third.json()).toMatchObject({ error: "rate_limited" });
  });

  it("caps concurrent streams per IP with 429", async () => {
    const { app, id } = await world({ limits: { streamsPerIp: 1 } });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/campaigns/${id}/stream`;
    const first = await openStream(url);
    const second = await fetch(url, { headers: { accept: "text/event-stream" } });
    expect(second.status).toBe(429);
    first.close();
    await app.close();
  });

  it("sends HSTS on every response when the public URL is https", async () => {
    const secure = (await world({ https: true })).app;
    expect((await secure.inject("/healthz")).headers["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");
    const plain = (await world()).app;
    expect((await plain.inject("/healthz")).headers["strict-transport-security"]).toBeUndefined();
  });
});

describe("structural masking", () => {
  it("masks a phone number in an outcome reason, and any nested or future free-text string", () => {
    const e = { id: 1, sandboxId: "demo", campaignId: "cmp_1", at: "2026-12-10T10:02:00.000Z", type: "attempt.outcome", attemptId: "att_1", outcome: "declined", reason: "says to call +1 415 555 0134 later" } as unknown as CampaignEvent;
    const m = maskEvent(e) as unknown as { reason: string; at: string; attemptId: string };
    expect(m.reason).toBe("says to call ***34 later");
    expect([m.at, m.attemptId]).toEqual([e.at, "att_1"]);
    const future = { ...e, type: "future.thing", note: { lines: ["ring 415-555-0134"] } } as unknown as CampaignEvent;
    expect(JSON.stringify(maskEvent(future))).not.toContain("555-0134");
  });

  it("leaves every event of the recorded demo run unchanged (no false masking of ids, times or number-free text)", () => {
    const run = JSON.parse(readFileSync(new URL("../../web/src/runs/demo-run.json", import.meta.url), "utf8")) as { events: CampaignEvent[] };
    expect(run.events.length).toBeGreaterThan(10);
    for (const e of run.events) expect(maskEvent(e)).toEqual(e);
  });

  it("masks phone numbers on the demo SSE stream, in the snapshot and in later deltas", async () => {
    const { app, id, h } = await world();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const s = await openStream(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/campaigns/${id}/stream`);
    await s.next(1);
    expect(s.raw()).toContain("***02");
    expect(s.raw()).not.toContain("010 0002");
    await h.coord.laneTurn(h.attemptOf(id, "Minh"), { speaker: "person", text: "or try +1 555 010 0099" });
    await s.readUntil((raw) => raw.includes("or try ***99"), 3000, "a masked delta");
    expect(s.raw()).not.toContain("010 0099");
    s.close();
    await app.close();
  });
});
