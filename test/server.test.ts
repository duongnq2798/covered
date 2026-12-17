import type { AddressInfo } from "node:net";
import twilio from "twilio";
import WebSocket from "ws";
import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../db/seed.js";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import { FakeLlm, type FakeStep } from "../src/llm/fake.js";
import { SpendGovernor } from "../src/ops/spend.js";
import { createLogger } from "../src/observability/log.js";
import { buildServer, isLookupablePhone } from "../src/server.js";

const TOKEN = "test_auth_token_0000000000000000";
const BASE = "https://h.example";
let repo: Repo;
let testDb: ReturnType<typeof openDb>;

beforeEach(() => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date(), callerPhone: "+84900000001" });
  testDb = db;
  repo = new Repo(db);
});

async function server(steps: FakeStep[] = []) {
  const config = loadConfig({ PUBLIC_BASE_URL: BASE, TWILIO_AUTH_TOKEN: TOKEN });
  return buildServer({ config, repo, llm: new FakeLlm(steps), log: createLogger("silent") });
}

function signedPost(path: string, params: Record<string, string>) {
  const sig = twilio.getExpectedTwilioSignature(TOKEN, `${BASE}${path}`, params);
  return {
    method: "POST" as const, url: path,
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sig },
    payload: new URLSearchParams(params).toString(),
  };
}

describe("phone lookup guard", () => {
  it("only accepts E.164 numbers", () => {
    expect(isLookupablePhone("+84900000001")).toBe(true);
    expect(isLookupablePhone("Anonymous")).toBe(false);
    expect(isLookupablePhone("client:demo-lan")).toBe(false);
    expect(isLookupablePhone("+266696687")).toBe(true);
    expect(isLookupablePhone(undefined)).toBe(false);
  });
});

describe("POST /twiml/inbound", () => {
  it("greets a known caller by name and opens ConversationRelay", async () => {
    const app = await server();
    const res = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA1", From: "+84900000001", To: "+15550000000" }));
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/xml");
    expect(res.body).toContain('url="wss://h.example/relay"');
    expect(res.body).toContain("Hi Lan, it&apos;s Covered");
    expect(res.body).toMatch(/<Parameter name="callId" value="call_[0-9a-f-]+"\/>/);
  });

  it("uses the generic greeting for anonymous, client or unknown callers", async () => {
    const app = await server();
    for (const from of ["Anonymous", "client:someone", "+19999999999"]) {
      const res = await app.inject(signedPost("/twiml/inbound", { CallSid: `CA-${from}`, From: from, To: "+15550000000" }));
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain("Who am I speaking with?");
    }
  });

  it("rejects an unsigned request", async () => {
    const app = await server();
    const res = await app.inject({
      method: "POST", url: "/twiml/inbound",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "CallSid=CA1&From=%2B84900000001",
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("other routes", () => {
  it("hangs up after the relay ends and records the reason", async () => {
    const app = await server();
    const inbound = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA9", From: "+84900000001", To: "+1" }));
    const callId = /value="(call_[^"]+)"/.exec(inbound.body)?.[1] ?? "";
    const res = await app.inject(signedPost(`/relay/ended?callId=${callId}`, { CallSid: "CA9", SessionStatus: "completed" }));
    expect(res.body).toContain("<Hangup/>");
    expect(repo.getCall(callId)).not.toBeNull();
    expect(repo.callEndReason(callId)).toBe("completed");
  });

  it("rejects /relay/ended with a bad signature", async () => {
    const app = await server();
    const res = await app.inject({
      method: "POST", url: "/relay/ended?callId=x",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "bad" },
      payload: "SessionStatus=completed",
    });
    expect(res.statusCode).toBe(403);
  });

  it("is idempotent for a retried CallSid", async () => {
    const app = await server();
    const params = { CallSid: "CA-retry", From: "+84900000001", To: "+1" };
    const a = await app.inject(signedPost("/twiml/inbound", params));
    const b = await app.inject(signedPost("/twiml/inbound", params));
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const id = (r: { body: string }) => /value="(call_[^"]+)"/.exec(r.body)?.[1];
    expect(id(a)).toBeDefined();
    expect(id(a)).toBe(id(b));
    expect(repo.findCallBySid("CA-retry")?.id).toBe(id(a));
  });

  it("serves health and latency metrics", async () => {
    const app = await server();
    expect((await app.inject({ method: "GET", url: "/healthz" })).json()).toEqual({ ok: true });
    expect((await app.inject({ method: "GET", url: "/api/metrics/latency" })).json()).toMatchObject({ turns: 0 });
  });
});

describe("VALIDATE_TWILIO_SIGNATURE default", () => {
  it("is on unless explicitly disabled", () => {
    expect(loadConfig({}).VALIDATE_TWILIO_SIGNATURE).toBe(true);
  });
});

describe("GET /relay websocket", () => {
  async function listen(steps: FakeStep[] = []) {
    const app = await server(steps);
    await app.listen({ port: 0, host: "127.0.0.1" });
    return { app, port: (app.server.address() as AddressInfo).port };
  }
  const wsSig = () => twilio.getExpectedTwilioSignature(TOKEN, "wss://h.example/relay", {});

  it("refuses an unsigned or badly signed upgrade with 403", async () => {
    const { app, port } = await listen();
    try {
      for (const headers of [{}, { "x-twilio-signature": "bad" }]) {
        const status = await new Promise<number>((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers });
          ws.on("unexpected-response", (_req, res) => { resolve(res.statusCode ?? 0); ws.terminate(); });
          ws.on("open", () => { ws.close(); reject(new Error("upgraded")); });
          ws.on("error", () => {});
        });
        expect(status).toBe(403);
      }
    } finally {
      await app.close();
    }
  });

  it("upgrades with a valid signature and closes a setup for an unknown call", async () => {
    const { app, port } = await listen();
    try {
      const code = await new Promise<number>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": wsSig() } });
        ws.on("open", () => ws.send(JSON.stringify({ type: "setup", sessionId: "s", callSid: "CA1", customParameters: { callId: "call_nope" } })));
        ws.on("close", (c) => resolve(c));
        ws.on("error", reject);
      });
      expect(code).toBe(1008);
    } finally {
      await app.close();
    }
  });

  it("marks the call ended when the relay socket closes, even without the action callback", async () => {
    const { app, port } = await listen([{ text: ["ok"] }]);
    try {
      const inbound = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA-close", From: "+84900000001", To: "+15550000000" }));
      const callId = /value="(call_[^"]+)"/.exec(inbound.body)?.[1] ?? "";
      const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": wsSig() } });
      await new Promise<void>((resolve, reject) => { ws.on("open", () => resolve()); ws.on("error", reject); });
      ws.send(JSON.stringify({ type: "setup", sessionId: "VX-close", callSid: "CA-close", customParameters: { callId } }));
      await new Promise((r) => setTimeout(r, 50));
      expect(repo.isCallEnded(callId)).toBe(false);
      ws.close();
      await expect.poll(() => repo.callEndReason(callId)).toBe("caller_hangup");
    } finally {
      await app.close();
    }
  });

  it("meters an inbound call-out once, when the relay socket closes", async () => {
    const spend = new SpendGovernor({ repo, clock: { now: () => new Date() } as never, prices: { twilioPerMinUsd: 0.084, amdPerCallUsd: 0.0075, llmInPerMTokUsd: 4, llmOutPerMTokUsd: 20 }, dailyCeilingUsd: 5, campaignCapUsd: 1 });
    const config = loadConfig({ PUBLIC_BASE_URL: BASE, TWILIO_AUTH_TOKEN: TOKEN });
    const app = await buildServer({ config, repo, llm: new FakeLlm([{ text: ["ok"] }]), log: createLogger("silent"), spend });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const port = (app.server.address() as AddressInfo).port;
    try {
      const inbound = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA-meter", From: "+84900000001", To: "+15550000000" }));
      const callId = /value="(call_[^"]+)"/.exec(inbound.body)?.[1] ?? "";
      testDb.prepare("UPDATE calls SET started_at = ? WHERE id = ?").run(new Date(Date.now() - 90_000).toISOString(), callId);
      const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": wsSig() } });
      await new Promise<void>((resolve, reject) => { ws.on("open", () => resolve()); ws.on("error", reject); });
      ws.send(JSON.stringify({ type: "setup", sessionId: "VX-meter", callSid: "CA-meter", customParameters: { callId } }));
      await new Promise((r) => setTimeout(r, 50));
      ws.close();
      await expect.poll(() => repo.callEndReason(callId)).toBe("caller_hangup");
      expect(spend.today().twilioUsd).toBeCloseTo(2 * 0.084); // 90 s: two started minutes, no AMD for an inbound call
      // The action callback arriving later ends nothing and meters nothing more.
      await app.inject(signedPost(`/relay/ended?callId=${callId}`, { CallSid: "CA-meter", SessionStatus: "completed" }));
      expect(spend.today().twilioUsd).toBeCloseTo(2 * 0.084);
    } finally {
      await app.close();
    }
  });

  it("meters an inbound call-out once when /relay/ended arrives before the socket closes", async () => {
    const spend = new SpendGovernor({ repo, clock: { now: () => new Date() } as never, prices: { twilioPerMinUsd: 0.084, amdPerCallUsd: 0.0075, llmInPerMTokUsd: 4, llmOutPerMTokUsd: 20 }, dailyCeilingUsd: 5, campaignCapUsd: 1 });
    const config = loadConfig({ PUBLIC_BASE_URL: BASE, TWILIO_AUTH_TOKEN: TOKEN });
    const app = await buildServer({ config, repo, llm: new FakeLlm([{ text: ["ok"] }]), log: createLogger("silent"), spend });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const port = (app.server.address() as AddressInfo).port;
    try {
      const inbound = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA-meter2", From: "+84900000001", To: "+15550000000" }));
      const callId = /value="(call_[^"]+)"/.exec(inbound.body)?.[1] ?? "";
      testDb.prepare("UPDATE calls SET started_at = ? WHERE id = ?").run(new Date(Date.now() - 90_000).toISOString(), callId);
      const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": wsSig() } });
      await new Promise<void>((resolve, reject) => { ws.on("open", () => resolve()); ws.on("error", reject); });
      ws.send(JSON.stringify({ type: "setup", sessionId: "VX-meter2", callSid: "CA-meter2", customParameters: { callId } }));
      await new Promise((r) => setTimeout(r, 50));
      // Twilio does not order the action callback against the socket close: here the callback wins.
      await app.inject(signedPost(`/relay/ended?callId=${callId}`, { CallSid: "CA-meter2", SessionStatus: "completed" }));
      expect(repo.callEndReason(callId)).toBe("completed");
      expect(spend.today().twilioUsd).toBeCloseTo(2 * 0.084);
      ws.close();
      await new Promise((r) => setTimeout(r, 100));
      expect(spend.today().twilioUsd).toBeCloseTo(2 * 0.084); // the close that follows meters nothing more
      await app.inject(signedPost(`/relay/ended?callId=${callId}`, { CallSid: "CA-meter2", SessionStatus: "completed" }));
      expect(spend.today().twilioUsd).toBeCloseTo(2 * 0.084); // nor does a replayed callback
    } finally {
      await app.close();
    }
  });

  it("does not end a live call when a second, refused session for it closes", async () => {
    const { app, port } = await listen();
    try {
      const inbound = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA-dup", From: "+84900000001", To: "+15550000000" }));
      const callId = /value="(call_[^"]+)"/.exec(inbound.body)?.[1] ?? "";
      const open = async () => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": wsSig() } });
        await new Promise<void>((resolve, reject) => { ws.on("open", () => resolve()); ws.on("error", reject); });
        return ws;
      };
      const first = await open();
      first.send(JSON.stringify({ type: "setup", sessionId: "VX-1", callSid: "CA-dup", customParameters: { callId } }));
      await new Promise((r) => setTimeout(r, 50));
      const second = await open();
      const code = await new Promise<number>((resolve) => {
        second.on("close", (c) => resolve(c));
        second.send(JSON.stringify({ type: "setup", sessionId: "VX-2", callSid: "CA-dup", customParameters: { callId } }));
      });
      expect(code).toBe(1008);
      await new Promise((r) => setTimeout(r, 50));
      expect(repo.isCallEnded(callId)).toBe(false);
      first.close();
    } finally {
      await app.close();
    }
  });

  it("runs a call end to end: TwiML, signed relay, prompt, streamed reply, end_call, ended row", async () => {
    const { app, port } = await listen([
      { text: ["Thanks Lan, ", "bye."], toolCalls: [{ id: "tu_end", name: "end_call", input: { outcome: "caller_done" } }] },
    ]);
    try {
      const inbound = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA-e2e", From: "+84900000001", To: "+15550000000" }));
      expect(inbound.statusCode).toBe(200);
      const callId = /<Parameter name="callId" value="(call_[^"]+)"\/>/.exec(inbound.body)?.[1];
      expect(callId).toBeDefined();

      const frames: Record<string, unknown>[] = [];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": wsSig() } });
      const gotEnd = new Promise<void>((resolve, reject) => {
        ws.on("message", (data) => {
          const f = JSON.parse(String(data)) as Record<string, unknown>;
          frames.push(f);
          if (f.type === "end") resolve();
        });
        ws.on("error", reject);
        ws.on("close", () => reject(new Error("socket closed before end")));
      });
      await new Promise<void>((resolve, reject) => { ws.on("open", () => resolve()); ws.on("error", reject); });
      ws.send(JSON.stringify({ type: "setup", sessionId: "VX-e2e", callSid: "CA-e2e", customParameters: { callId } }));
      await new Promise((r) => setTimeout(r, 50));
      ws.send(JSON.stringify({ type: "prompt", voicePrompt: "That's all, thanks", lang: "en-US", last: true }));
      await gotEnd;

      expect(frames.filter((f) => f.type === "text").map((f) => f.token).join("")).toBe("Thanks Lan, bye.");
      expect(frames.filter((f) => f.type === "text").at(-1)).toMatchObject({ last: true });
      const end = frames.at(-1)!;
      expect(end.type).toBe("end");
      expect(JSON.parse(String(end.handoffData))).toEqual({ reason: "caller_done" });

      ws.close(); // Twilio closes the socket after end
      await expect.poll(() => repo.callEndReason(callId!)).toBe("caller_done");
      expect(repo.lastTurn(callId!)).toMatchObject({ userText: "That's all, thanks", spoken: "Thanks Lan, bye.", synthetic: false });
    } finally {
      await app.close();
    }
  });
});
