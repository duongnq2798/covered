import type { AddressInfo } from "node:net";
import pino from "pino";
import { afterEach, describe, expect, it } from "vitest";
import { buildLive, type Live } from "../../src/app/live.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { openDb } from "../../src/domain/db.js";
import { ScriptLlm } from "../../src/llm/script.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { purgeSandbox } from "../../src/tryit/runs-repo.js";
import { liveTestConfig } from "../support/twilio-driver.js";
import { openStream } from "./sse-client.js";

const NOW = new Date("2026-12-12T10:00:00Z");
let live: Live;
afterEach(async () => { await live?.stop(); });

async function server(env: Record<string, number> = {}) {
  const clock = new ManualClock(NOW);
  live = await buildLive({ ...liveTestConfig(), ...env, telephony: "fake" }, { db: openDb(":memory:"), clock, llm: new ScriptLlm([]), llmFor: () => new ScriptLlm([{ text: ["Hi Minh."] }, { text: ["Okay."] }]) });
  return { app: live.app, clock };
}
const start = async (app: Live["app"], ip = "1.2.3.4") => {
  const r = await app.inject({ method: "POST", url: "/api/try/runs", remoteAddress: ip });
  return { status: r.statusCode, body: r.json() as { runId: string; writeKey: string; error?: string; message?: string } };
};
const NOT_FOUND = { error: "not_found", message: "No run with this id." };

describe("/api/try/runs", () => {
  it("creates a run; the summary and the receipt work with the run id alone", async () => {
    const { app } = await server();
    const { status, body } = await start(app);
    expect(status).toBe(201);
    expect((await app.inject({ url: `/api/try/runs/${body.runId}` })).statusCode).toBe(200);
    const receipt = await app.inject({ url: `/api/try/runs/${body.runId}/receipt` });
    expect(receipt.statusCode).toBe(200);
    expect(receipt.json()).toMatchObject({ runId: body.runId, booking: null });
  });

  it("answer, say and hang-up need the exact x-try-key; without it 401 and nothing happens", async () => {
    const { app, clock } = await server();
    const { body } = await start(app);
    await clock.advance(1000);
    for (const action of ["answer", "say", "hang-up"]) {
      const none = await app.inject({ method: "POST", url: `/api/try/runs/${body.runId}/${action}`, payload: { text: "yes" } });
      const wrong = await app.inject({ method: "POST", url: `/api/try/runs/${body.runId}/${action}`, headers: { "x-try-key": "k".repeat(43) }, payload: { text: "yes" } });
      expect([none.statusCode, wrong.statusCode]).toEqual([401, 401]);
    }
    const run = live.runs.find(body.runId)!;
    expect(live.tryit.lanes.isOpen(live.runs.minhAttempt(run)!)).toBe(false);
    const ok = await app.inject({ method: "POST", url: `/api/try/runs/${body.runId}/answer`, headers: { "x-try-key": body.writeKey } });
    expect(ok.statusCode).toBe(204);
    const again = await app.inject({ method: "POST", url: `/api/try/runs/${body.runId}/answer`, headers: { "x-try-key": body.writeKey } });
    expect([again.statusCode, again.json()]).toEqual([409, { error: "already_answered", message: expect.any(String) }]);
  });

  it("unknown, malformed and purged run ids answer alike (404, same body)", async () => {
    const { app } = await server();
    const { body } = await start(app);
    purgeSandbox(live.db, live.runs.find(body.runId)!.sandboxId);
    for (const id of ["x", "A".repeat(22), body.runId]) {
      for (const url of [`/api/try/runs/${id}`, `/api/try/runs/${id}/receipt`, `/api/try/runs/${id}/stream`, `/api/try/runs/${id}/status`]) {
        const r = await app.inject({ url });
        expect([url, r.statusCode, r.json()]).toEqual([url, 404, NOT_FOUND]);
      }
      for (const action of ["answer", "say", "hang-up"]) {
        const r = await app.inject({ method: "POST", url: `/api/try/runs/${id}/${action}`, headers: { "x-try-key": "k".repeat(43) }, payload: { text: "yes" } });
        expect([action, r.statusCode, r.json()]).toEqual([action, 404, NOT_FOUND]);
      }
    }
  });

  it("each refusal has its status and exact message", async () => {
    let { app } = await server({ TRY_RUNS_PER_IP_PER_DAY: 1 });
    await start(app, "9.9.9.9");
    expect(await start(app, "9.9.9.9")).toEqual({ status: 429, body: { error: "ip_limit", message: "You've tried it a few times today. Watch a recorded run, or come back tomorrow." } });
    await live.stop();
    ({ app } = await server({ TRY_RUNS_AT_ONCE: 1 }));
    await start(app, "1.1.1.1");
    expect(await start(app, "2.2.2.2")).toEqual({ status: 503, body: { error: "busy", message: "A few people are trying it right now. Try again in a minute." } });
    await live.stop();
    ({ app } = await server({ DAILY_SPEND_CEILING_USD: 0 }));
    expect(await start(app)).toEqual({ status: 503, body: { error: "daily_budget", message: "Today's live demo budget is used up. Watch a recorded run, or come back after midnight UTC." } });
  });

  it("status says how the run ended, how many messages are left and how long a run may last", async () => {
    const { app, clock } = await server({ TRY_RUN_MAX_MINUTES: 1, TRY_MESSAGES_PER_RUN: 20 });
    const { body } = await start(app);
    expect((await app.inject({ url: `/api/try/runs/${body.runId}/status` })).json()).toEqual({ mode: "text", endedAt: null, endReason: null, messagesLeft: 20, maxMinutes: 1 });
    // Minh's phone rings until the judge answers by hand; once answered the lane stays up until the time limit.
    await clock.advance(1000);
    await app.inject({ method: "POST", url: `/api/try/runs/${body.runId}/answer`, headers: { "x-try-key": body.writeKey } });
    await clock.advance(61_000);
    expect((await app.inject({ url: `/api/try/runs/${body.runId}/status` })).json()).toMatchObject({ endReason: "time_limit", messagesLeft: 0 });
  });

  it("say maps each refusal to its status; the trimmed text is what is measured", async () => {
    const { app, clock } = await server({ TRY_MESSAGE_MAX_CHARS: 5, TRY_MESSAGES_PER_RUN: 1 });
    const { body } = await start(app);
    const say = (text: string) => app.inject({ method: "POST", url: `/api/try/runs/${body.runId}/say`, headers: { "x-try-key": body.writeKey }, payload: { text } });
    expect((await say("yes")).statusCode).toBe(409); // not_open: nobody answered yet
    await clock.advance(1000);
    await app.inject({ method: "POST", url: `/api/try/runs/${body.runId}/answer`, headers: { "x-try-key": body.writeKey } });
    expect((await say("   ")).statusCode).toBe(400);
    expect((await say("123456")).statusCode).toBe(400);
    expect((await say("  yes   ")).statusCode).toBe(204); // 7 characters, 3 once trimmed
    expect((await say("yes")).statusCode).toBe(409); // too_many
  });

  it("a run's stream carries only its own campaign's events, never another run's or the demo's", async () => {
    const { app, clock } = await server();
    const a = (await start(app, "1.1.1.1")).body;
    const b = (await start(app, "2.2.2.2")).body;
    await clock.advance(5000); // both runs dial, ring and play their personas
    await app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const s = await openStream(`${base}/api/try/runs/${a.runId}/stream`);
    try {
      const [snap] = await s.next(1);
      expect(snap!.event).toBe("snapshot");
      const snapshot = JSON.parse(snap!.data) as { board: { sandboxId: string } };
      expect(snapshot.board.sandboxId).toBe(live.runs.find(a.runId)!.sandboxId);
      expect(snap!.data).not.toContain(live.runs.find(b.runId)!.sandboxId);
      expect(snap!.data).not.toContain('"sandboxId":"demo"');
    } finally { await s.close(); }
  });
});

const CODE = "judge-code-123";
const JUDGE = "+12015550123";
async function phoneServer(env: Record<string, string> = {}) {
  const clock = new ManualClock(NOW);
  const rest = new FakeTwilioRest();
  const logs: string[] = [];
  const log = pino({ level: "info" }, { write: (s: string) => { logs.push(s); } });
  live = await buildLive(liveTestConfig({ TRY_PHONE_ACCESS_CODE: CODE, ...env }), { db: openDb(":memory:"), clock, rest, log, llm: new ScriptLlm([]), llmFor: () => new ScriptLlm([{ text: ["Okay."] }]), startWaitMs: 50 });
  return { app: live.app, clock, rest, logs };
}
const startPhone = (app: Live["app"], phone: Record<string, unknown>, ip = "1.2.3.4") =>
  app.inject({ method: "POST", url: "/api/try/runs", remoteAddress: ip, payload: { phone } });
const good = { accessCode: CODE, number: JUDGE, country: "US", consent: true };

describe("/api/try phone mode", () => {
  it("options: phone null in fake mode; countries when on; the code is never in the answer", async () => {
    const { app } = await server();
    expect((await app.inject("/api/try/options")).json()).toEqual({ phone: null });
    await live.stop();
    const on = await phoneServer();
    const body = (await on.app.inject("/api/try/options")).body;
    expect(JSON.parse(body)).toEqual({ phone: { countries: ["US", "CA"] } });
    expect(body).not.toContain(CODE);
  });

  it("starts a phone run: 201, status says mode phone; answer and say are refused with phone_run", async () => {
    const { app } = await phoneServer();
    const r = await startPhone(app, good);
    expect(r.statusCode).toBe(201);
    const { runId, writeKey } = r.json() as { runId: string; writeKey: string };
    expect((await app.inject(`/api/try/runs/${runId}/status`)).json()).toMatchObject({ mode: "phone" });
    const answer = await app.inject({ method: "POST", url: `/api/try/runs/${runId}/answer`, headers: { "x-try-key": writeKey } });
    expect(answer.statusCode).toBe(409);
    expect(answer.json()).toMatchObject({ error: "phone_run" });
    const say = await app.inject({ method: "POST", url: `/api/try/runs/${runId}/say`, headers: { "x-try-key": writeKey }, payload: { text: "hi" } });
    expect(say.statusCode).toBe(409);
    expect(say.json()).toMatchObject({ error: "phone_run" });
  });

  it("text status says mode text", async () => {
    const { app } = await server();
    const { body } = await start(app);
    expect((await app.inject(`/api/try/runs/${body.runId}/status`)).json()).toMatchObject({ mode: "text" });
  });

  it.each([
    ["bad_code", { ...good, accessCode: "nope-nope-nope" }, 403],
    ["consent", { ...good, consent: false }, 400],
    ["bad_number", { ...good, number: "12" }, 400],
    ["country", { ...good, number: "+447400123456", country: "GB" }, 400],
    ["bad_number", { accessCode: CODE }, 400], // a malformed phone part
  ])("refuses %s with plain words, makes no call, and the number is never echoed", async (error, phone, code) => {
    const { app, rest } = await phoneServer();
    const r = await startPhone(app, phone);
    expect(r.statusCode).toBe(code);
    expect(r.json()).toMatchObject({ error });
    expect(r.body).not.toContain("447400123456");
    expect(r.body).not.toContain(CODE);
    expect(rest.created).toEqual([]);
  });

  it("phone_off: a phone part in fake mode is refused 503", async () => {
    const { app } = await server();
    const r = await app.inject({ method: "POST", url: "/api/try/runs", payload: { phone: good } });
    expect(r.statusCode).toBe(503);
    expect(r.json()).toMatchObject({ error: "phone_off" });
  });

  it("number_limit names the per-number limit in its words", async () => {
    const { app } = await phoneServer({ TRY_RUNS_PER_IP_PER_DAY: "100" });
    // One live run per number at a time (final review M5): each run ends before the next one to the same number.
    for (const ip of ["1.1.1.1", "1.1.1.2"]) await live.runs.end(((await startPhone(app, good, ip)).json() as { runId: string }).runId, "finished");
    const r = await startPhone(app, good, "1.1.1.3");
    expect(r.statusCode).toBe(429);
    expect(r.json()).toMatchObject({ error: "number_limit", message: "Phone mode is limited to 2 calls per number per day. Try text mode, or come back tomorrow." });
  });

  it("the judge's number is in no log line, no API answer, no stream frame and no receipt", async () => {
    const { app, logs } = await phoneServer();
    const { runId } = (await startPhone(app, good)).json() as { runId: string };
    const bodies = await Promise.all([`/api/try/runs/${runId}`, `/api/try/runs/${runId}/status`, `/api/try/runs/${runId}/receipt`].map((u) => app.inject(u).then((x) => x.body)));
    for (const text of [...bodies, logs.join("\n")]) expect(text).not.toMatch(/2015550123/);
    await app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const s = await openStream(`${base}/api/try/runs/${runId}/stream`);
    try {
      await s.next(1);
      expect(s.raw()).not.toMatch(/2015550123|201 555 0123/);
    } finally { await s.close(); }
  });

  it("a turn in which the judge says their number is masked on the receipt and the stream", async () => {
    const { app, clock } = await phoneServer();
    const { runId } = (await startPhone(app, good)).json() as { runId: string };
    await clock.advance(1000);
    const run = live.runs.find(runId)!;
    const minh = live.runs.minhAttempt(run)!;
    await live.coordinator.laneTurn(minh, { speaker: "person", text: "call me at 201 555 0123" });
    const receipt = (await app.inject(`/api/try/runs/${runId}/receipt`)).json() as { transcript: { text: string }[] };
    const texts = receipt.transcript.map((t) => t.text);
    expect(texts).toContain("call me at ***23");
    expect(JSON.stringify(receipt)).not.toContain("555 0123");
    await app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const s = await openStream(`${base}/api/try/runs/${runId}/stream`);
    try {
      await s.next(1);
      expect(s.raw()).not.toContain("555 0123");
      expect(s.raw()).toContain("***23");
    } finally { await s.close(); }
  });
});
