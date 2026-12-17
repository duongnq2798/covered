import type { AddressInfo } from "node:net";
import twilio from "twilio";
import { buildLive, type Live } from "../app/live.js";
import { loadConfig } from "../config.js";
import { ManualClock } from "../coordination/clock.js";
import { openDb } from "../domain/db.js";
import type { Role } from "../domain/types.js";
import { ScriptLlm, type ScriptStep } from "../llm/script.js";
import { createLogger } from "../observability/log.js";
import type { Rule } from "../rules/catalog.js";
import { addRules } from "../sim/campaign-sim.js";
import { fakeSid, FakeTwilioRest } from "../telephony/fake-twilio-rest.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const BASE = "https://h.example";
const TOKEN = "eval-auth-token";

export interface RigCall {
  /** What Twilio spoke first: the TwiML's welcome greeting, as spoken. */
  opening: string;
  say(t: string): void;
  press(d: string): void;
  texts(): string;
  ended(): boolean;
  /** Every frame the server sent, in order. */
  frames(): { type: string; token?: string; at: number }[];
  waitFor(pred: () => boolean, ms?: number): Promise<void>;
}
export interface RelayRig {
  live: Live;
  port: number;
  rest: FakeTwilioRest;
  campaignId(): string;
  att(name: string): string;
  sid(name: string): string;
  callout(lines: string[]): Promise<void>;
  /** Waits until the caller's call-out has ended (she said goodbye and Covered sent `end`). */
  calloutEnded(): Promise<void>;
  /** "pending": the relay connects but AMD has not spoken yet; deliver the verdict later with `verdict`. */
  answerLeg(name: string, by: "human" | "machine" | "pending"): Promise<RigCall | null>;
  verdict(name: string, by: "human" | "machine"): Promise<void>;
  /** The follow-up call to a number: placed, connected and AMD-answered. `by: "machine"` returns null after the voicemail update. */
  answerFollowup(to: string, by?: "human" | "machine"): Promise<RigCall | null>;
  /** The TwiML the server replaced a live call with (the voicemail), once it has. */
  voicemailOf(callSid: string): Promise<string>;
  stop(): Promise<void>;
}

const waitFor = async (pred: () => boolean, ms = 4000, what = "condition") => {
  const t0 = performance.now();
  while (!pred()) {
    if (performance.now() - t0 > ms) throw new Error(`${what} not met within ${ms} ms`);
    await new Promise((r) => setTimeout(r, 10));
  }
};
/** One turn of the event loop: lets work that needs no I/O (the engine factory) settle. */
const yieldLoop = () => new Promise<void>((r) => setImmediate(r));
const unxml = (s: string) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const greetingOf = (xml: string) => unxml(/welcomeGreeting="([^"]*)"/.exec(xml)?.[1] ?? "");
const param = (xml: string, name: string) => new RegExp(`<Parameter name="${name}" value="([^"]+)"/>`).exec(xml)?.[1] ?? "";

/**
 * The engine's tool context and call records read the wall clock while the coordinator runs on a ManualClock. Both start at
 * NOW (the wall clock keeps moving), so the seeded shift is still ahead whenever the suite runs. Restored by `stop`.
 */
function pinWallClockAt(start: Date): () => void {
  const RealDate = Date;
  const offset = start.getTime() - RealDate.now();
  class PinnedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(RealDate.now() + offset);
      else super(...(args as [number]));
    }
    static override now(): number { return RealDate.now() + offset; }
  }
  globalThis.Date = PinnedDate as unknown as DateConstructor;
  return () => { globalThis.Date = RealDate; };
}

/**
 * The real server with a fake Twilio and scripted models, for eval scenarios that need the relay path (spec §9).
 * Signature validation stays on, as buildLive requires for TELEPHONY=twilio; the rig signs what it sends. It is not a
 * security test (Task 10 owns that). It uses Node's global WebSocket, so `src/` imports no test-only package.
 */
export async function startRelayRig(o: {
  rules?: Rule[]; scripts: Partial<Record<Role, ScriptStep[][]>>;
  /** Runs the real spend governor with this daily ceiling (0 = already used up), so a new wave is refused for real. */
  spendCeilingUsd?: number;
  /** "production": the relay's own playback timing (a goodbye plays whole before the hang-up). Default: fast, for scenarios that do not time it. */
  timing?: "fast" | "production";
}): Promise<RelayRig> {
  const restoreClock = pinWallClockAt(NOW);
  const db = openDb(":memory:");
  const rest = new FakeTwilioRest();
  const next: Record<string, number> = {}; // each relay session of a role takes that role's next script, in connect order
  const config = loadConfig({ PUBLIC_BASE_URL: BASE, TWILIO_ACCOUNT_SID: "ACeval", TWILIO_AUTH_TOKEN: TOKEN, TWILIO_PHONE_NUMBER: "+15550001111", TELEPHONY: "twilio", ...(o.spendCeilingUsd !== undefined ? { DAILY_SPEND_CEILING_USD: String(o.spendCeilingUsd) } : {}) });
  let live: Live;
  try {
    live = await buildLive(config, {
      db, rest, clock: new ManualClock(NOW), llm: new ScriptLlm([]), log: createLogger("silent"), startWaitMs: 200, amdFallbackMs: 60_000,
      relayTiming: o.timing === "production" ? {} : { msPerChar: 1, maxEndDelayMs: 200 },
      llmFor: (role) => { const i = next[role] ?? 0; next[role] = i + 1; return new ScriptLlm(o.scripts[role]?.[i] ?? []); },
    });
    if (o.rules?.length) addRules(db, "demo", o.rules, NOW);
    await live.app.listen({ port: 0, host: "127.0.0.1" });
  } catch (err) {
    restoreClock();
    throw err;
  }
  const port = (live.app.server.address() as AddressInfo).port;
  const post = (url: string, params: Record<string, string>) => live.app.inject({
    method: "POST", url, payload: new URLSearchParams(params).toString(),
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilio.getExpectedTwilioSignature(TOKEN, `${BASE}${url}`, params) },
  });
  const campaignId = () => (db.prepare("SELECT id FROM campaigns ORDER BY created_at DESC LIMIT 1").get() as { id: string }).id;
  const att = (name: string) => live.coordinator.board(campaignId()).lanes.find((l) => l.firstName === name)!.attemptId;
  const sid = (name: string) => rest.sidFor(att(name));
  const sockets: WebSocket[] = [];
  const callIds: string[] = [];

  const open = async (callSid: string, params: Record<string, string>, opening = ""): Promise<RigCall> => {
    // Node's WebSocket (undici) takes request headers in its second argument; the relay upgrade must be signed.
    const signature = twilio.getExpectedTwilioSignature(TOKEN, "wss://h.example/relay", {});
    const ws = new (WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => WebSocket)(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": signature } });
    sockets.push(ws);
    callIds.push(params.callId!);
    const frames: { type: string; token?: string; at: number }[] = [];
    ws.onmessage = (ev) => {
      const f = JSON.parse(String(ev.data)) as { type: string; token?: string };
      frames.push({ ...f, at: performance.now() });
      // Like Twilio: an `end` frame ends the call, so the server records it (a callback waits for the caller's call to end).
      if (f.type === "end") ws.close();
    };
    await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error("relay socket error")); });
    ws.send(JSON.stringify({ type: "setup", sessionId: `VX${callSid.slice(-8)}`, callSid, customParameters: params }));
    // The server drops a prompt that arrives before the session has bound its engine, and sends no frame to say it has. A
    // candidate leg shows it (its opening is on the board); the others bind without I/O, so a loop turn or two is enough.
    if (params.attemptId) await waitFor(() => live.coordinator.board(campaignId()).lanes.find((l) => l.attemptId === params.attemptId)?.turns.length ? true : false, 4000, "candidate session bound");
    else for (let i = 0; i < 3; i++) await yieldLoop();
    const texts = () => frames.filter((f) => f.type === "text").map((f) => f.token ?? "").join("");
    return {
      opening,
      say: (t) => ws.send(JSON.stringify({ type: "prompt", voicePrompt: t, last: true })),
      press: (d) => ws.send(JSON.stringify({ type: "dtmf", digit: d })),
      texts, frames: () => frames, ended: () => frames.some((f) => f.type === "end"),
      waitFor: (pred, ms) => waitFor(pred, ms, `relay (heard: ${texts()})`),
    };
  };

  const followupCall = (to: string) => {
    const c = rest.created.find((x) => x.to === to && new URL(x.url).searchParams.has("followup"));
    if (!c) throw new Error(`no follow-up call to ${to}`);
    return { c, id: new URL(c.url).searchParams.get("followup")! };
  };

  return {
    live, port, rest, campaignId, att, sid,
    async callout(lines) {
      const xml = (await post("/twiml/inbound", { CallSid: fakeSid(900), From: "+15550100001", To: config.TWILIO_PHONE_NUMBER })).body;
      const call = await open(fakeSid(900), { callId: param(xml, "callId"), role: "callout" });
      for (const line of lines) {
        const before = call.texts().length;
        call.say(line);
        await call.waitFor(() => call.texts().length > before);
      }
      await waitFor(() => rest.created.length > 0, 4000, "first dial");
    },
    async calloutEnded() {
      await waitFor(() => db.prepare("SELECT 1 FROM calls WHERE role = 'callout' AND ended_at IS NULL").get() === undefined, 6000, "the call-out's end");
    },
    async answerLeg(name, by) {
      const a = att(name), s = sid(name);
      for (const st of ["ringing", "in-progress"]) await post(`/twilio/status?attempt=${a}`, { CallSid: s, CallStatus: st });
      const xml = (await post(`/twiml/outbound?attempt=${a}`, { CallSid: s, To: "+15550100000" })).body;
      if (by === "machine") {
        await post(`/twilio/amd?attempt=${a}`, { CallSid: s, AnsweredBy: "machine_end_beep" });
        return null;
      }
      const call = await open(s, { callId: param(xml, "callId"), role: "candidate", attemptId: a }, greetingOf(xml));
      if (by === "human") await post(`/twilio/amd?attempt=${a}`, { CallSid: s, AnsweredBy: "human" });
      return call;
    },
    async verdict(name, by) {
      await post(`/twilio/amd?attempt=${att(name)}`, { CallSid: sid(name), AnsweredBy: by === "machine" ? "machine_end_beep" : "human" });
    },
    async answerFollowup(to, by = "human") {
      await waitFor(() => rest.created.some((c) => c.to === to && c.url.includes("followup=")), 4000, `a follow-up to ${to}`);
      const { c, id } = followupCall(to);
      await post(`/twilio/status?followup=${id}`, { CallSid: c.sid, CallStatus: "in-progress" });
      const xml = (await post(`/twiml/outbound?followup=${id}`, { CallSid: c.sid, To: to })).body;
      if (by === "machine") {
        await post(`/twilio/amd?followup=${id}`, { CallSid: c.sid, AnsweredBy: "machine_end_beep" });
        return null;
      }
      const call = await open(c.sid, { callId: param(xml, "callId"), role: param(xml, "role"), followupId: id }, greetingOf(xml));
      await post(`/twilio/amd?followup=${id}`, { CallSid: c.sid, AnsweredBy: "human" });
      return call;
    },
    async voicemailOf(callSid) {
      const find = () => rest.updates.find((u) => u.sid === callSid && "twiml" in u.update);
      await waitFor(() => find() !== undefined, 4000, `a voicemail update for ${callSid}`);
      const u = find()!.update;
      return "twiml" in u ? u.twiml : "";
    },
    async stop() {
      try {
        // Hang up first and let the server see every close while the database is still open.
        await Promise.all(sockets.map((ws) => (ws.readyState === WebSocket.CLOSED ? Promise.resolve() : new Promise<void>((r) => { ws.addEventListener("close", () => r()); ws.close(); }))));
        // The server notices a hang-up a moment after the client closes; its close handler needs the database open.
        const opened = [...callIds];
        await waitFor(() => opened.every((id) => (db.prepare("SELECT ended_at FROM calls WHERE id = ?").get(id) as { ended_at: string | null } | undefined)?.ended_at), 3000, "server-side hang-ups").catch(() => undefined);
        await live.coordinator.idle();
        try { await live.stop(); } finally { db.close(); }
      } finally {
        restoreClock(); // whatever threw above, the global Date is never left pinned
      }
    },
  };
}
