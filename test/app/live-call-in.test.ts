import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLive, type Live } from "../../src/app/live.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { openDb } from "../../src/domain/db.js";
import { ScriptLlm, type ScriptStep } from "../../src/llm/script.js";
import { createLogger } from "../../src/observability/log.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { CALL_IN_ROLE } from "../../src/tryit/call-in.js";
import { RelayClient } from "../support/relay-client.js";
import { greetingPlays, paramOf, unxml } from "../support/relay-helpers.js";
import { liveTestConfig, signedPost } from "../support/twilio-driver.js";

const NOW = new Date("2026-12-12T10:00:00Z");
const log = createLogger("silent");
/** Test values only: a fictional access code, and fictional numbers from the 555-01xx range. */
const CODE = "4821-0937-5566";
const KEYS = "482109375566";
const JUDGE = "+12015550123";
const AGENCY = "+15550001111";

let sidN = 0;
const sid = () => `CA${(++sidN).toString(16).padStart(32, "0")}`;

/** Twilio's side of the judge's call: the inbound webhook, then the code prompt's answer. */
const ring = (live: Live, callSid: string, from = JUDGE) => signedPost(live.app, "/twiml/inbound", { CallSid: callSid, AccountSid: "ACtest", From: from, To: AGENCY, CallStatus: "ringing", Direction: "inbound" });
const answer = (live: Live, callSid: string, given: { Digits?: string; SpeechResult?: string }, n = 1, from = JUDGE) =>
  signedPost(live.app, `/twiml/try/code?n=${n}`, { CallSid: callSid, AccountSid: "ACtest", From: from, To: AGENCY, ...given });
const said = (xml: string) => [...xml.matchAll(/<Say[^>]*>([^<]*)<\/Say>/g)].map((m) => unxml(m[1]!)).join(" ");

describe("Try it by calling in", () => {
  afterEach(() => { vi.useRealTimers(); });

  /** The call-out script: the judge's first words make Covered report the call-out; then it says the tool's words, no end_call. */
  function calloutScript(shiftId: () => string): ScriptStep[] {
    return [
      () => ({ text: ["One sec."], toolCalls: [{ id: "c1", name: "report_callout", input: { shift_id: shiftId(), reason_category: "sick", handover_note: null } }] }),
      (items) => {
        const r = [...items].reverse().find((i) => i.kind === "tool_results");
        const say = r && r.kind === "tool_results" ? (JSON.parse(r.results[0]!.content) as { say?: string }).say : null;
        return { text: [say ?? "Done."] };
      },
      ...Array.from({ length: 10 }, () => ({ text: ["Still here."] })),
    ];
  }

  async function start(env: Record<string, string> = {}, script?: (shiftId: () => string) => ScriptStep[]) {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW, shouldAdvanceTime: true });
    const rest = new FakeTwilioRest();
    const clock = new ManualClock(NOW);
    const db = openDb(":memory:");
    const shift = { id: "" };
    const live = await buildLive(liveTestConfig({ TRY_PHONE_ACCESS_CODE: CODE, DEMO_CALLER_PHONE: "+15550002222", ...env }), {
      db, rest, clock, llm: new ScriptLlm([]), log, startWaitMs: 50,
      llmFor: (role) => new ScriptLlm(role === "callout" ? (script ?? calloutScript)(() => shift.id) : []),
      relayTiming: { msPerChar: 1, maxEndDelayMs: 200, maxCloseMs: 200, silenceMs: 60_000 },
    });
    await live.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (live.app.server.address() as AddressInfo).port;
    return { live, rest, clock, db, port, shift };
  }

  it("a caller the demo roster does not know is asked for the access code, by keypad or voice; nothing is stored yet", async () => {
    const { live, db } = await start();
    try {
      const res = await ring(live, sid());
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('<Gather input="dtmf speech" action="https://h.example/twiml/try/code?n=1"');
      expect(said(res.body)).toMatch(/^Hi, this is Covered, an AI scheduling line/);
      expect(db.prepare("SELECT COUNT(*) AS n FROM runs").get()).toEqual({ n: 0 });
      expect(db.prepare("SELECT COUNT(*) AS n FROM calls").get()).toEqual({ n: 0 });
    } finally { await live.stop(); }
  });

  it("the demo's own caller still reaches Covered at once, as before", async () => {
    const { live } = await start();
    try {
      const res = await ring(live, sid(), "+15550002222");
      expect(res.body).toContain("<ConversationRelay");
      expect(res.body).not.toContain("<Gather");
    } finally { await live.stop(); }
  });

  it("with phone mode off (no access code), an unknown caller gets the unknown-caller path, as before", async () => {
    const { live } = await start({ TRY_PHONE_ACCESS_CODE: "" });
    try {
      const res = await ring(live, sid());
      expect(res.body).toContain("<ConversationRelay");
      expect(res.body).toContain("Who am I speaking with?");
      const code = await answer(live, sid(), { Digits: KEYS });
      expect(said(code.body)).toBe("The demo line is off right now. Goodbye.");
      expect(code.body).toContain("<Hangup/>");
    } finally { await live.stop(); }
  });

  it("an unsigned code answer is refused", async () => {
    const { live } = await start();
    try {
      const res = await live.app.inject({ method: "POST", url: "/twiml/try/code?n=1", payload: `From=${encodeURIComponent(JUDGE)}&Digits=${KEYS}`, headers: { "content-type": "application/x-www-form-urlencoded" } });
      expect(res.statusCode).toBe(403);
    } finally { await live.stop(); }
  });

  it("a wrong code is asked for again twice, then the call ends; an empty answer is asked again and never counted", async () => {
    const { live, db } = await start();
    try {
      const call = sid();
      const empty = await answer(live, call, {}, 1);
      expect(empty.body).toContain("code?n=2");
      expect(said(empty.body)).not.toMatch(/isn't right/);
      const first = await answer(live, call, { Digits: "1234" }, 1);
      expect(first.body).toContain("code?n=2");
      expect(said(first.body)).toMatch(/^That code isn't right\./);
      const last = await answer(live, call, { Digits: "1234" }, 3);
      expect(last.body).not.toContain("<Gather");
      expect(said(last.body)).toBe("That code isn't right. Goodbye.");
      expect(db.prepare("SELECT COUNT(*) AS n FROM tryit_phone_refusals").get()).toEqual({ n: 2 });
      expect(db.prepare("SELECT COUNT(*) AS n FROM runs").get()).toEqual({ n: 0 });
      const keys = (db.prepare("SELECT ip_hash FROM tryit_phone_refusals").all() as { ip_hash: string }[]).map((r) => r.ip_hash).join(" ");
      expect(keys).not.toContain("2015550123");
    } finally { await live.stop(); }
  });

  it("past the day's wrong codes for a number, even the right code is refused", async () => {
    const { live } = await start({ TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY: "2" });
    try {
      await answer(live, sid(), { Digits: "1" });
      await answer(live, sid(), { Digits: "2" });
      const res = await answer(live, sid(), { Digits: KEYS });
      expect(said(res.body)).toBe("Too many wrong codes today. Please try again tomorrow. Goodbye.");
    } finally { await live.stop(); }
  });

  it("a caller with no caller ID cannot start a run", async () => {
    const { live, db } = await start();
    try {
      const res = await answer(live, sid(), { Digits: KEYS }, 1, "anonymous");
      expect(said(res.body)).toMatch(/caller ID/);
      expect(db.prepare("SELECT COUNT(*) AS n FROM runs").get()).toEqual({ n: 0 });
    } finally { await live.stop(); }
  });

  it("the right code, spoken, starts a run too", async () => {
    const { live, db } = await start();
    try {
      const res = await answer(live, sid(), { SpeechResult: "Four eight two one, zero nine three seven, five five six six." });
      expect(res.body).toContain("<ConversationRelay");
      expect(db.prepare("SELECT mode FROM runs").all()).toEqual([{ mode: "call_in" }]);
    } finally { await live.stop(); }
  });

  it("the judge plays Lan: reports the call-out by voice, stays on the line, hears who covers, and no call reaches the carrier", async () => {
    const { live, rest, clock, db, port, shift } = await start();
    try {
      const callSid = sid();
      const res = await answer(live, callSid, { Digits: KEYS });
      expect(res.statusCode).toBe(200);
      expect(said(res.body)).toBe(CALL_IN_ROLE);
      expect(unxml(res.body)).toContain('welcomeGreeting="Hi Lan, it\'s Covered');
      const callId = paramOf(res.body, "callId");
      const run = db.prepare("SELECT id, sandbox_id AS sandboxId, mode, campaign_id AS campaignId, phone_hash AS phoneHash FROM runs").get() as { id: string; sandboxId: string; mode: string; campaignId: string; phoneHash: string };
      expect(run.mode).toBe("call_in");
      expect(run.campaignId).toBe("");
      expect(run.phoneHash).toBeTruthy();
      shift.id = `${run.id.slice(0, 8)}_sh_lan_1`;

      const relay = await RelayClient.open(port, { callSid, customParameters: { callId, role: "callout" } });
      await greetingPlays();
      relay.say("Hi, it's Lan. I'm sick and can't make my shift today.");
      await relay.waitFor(() => relay.texts().includes("Stay on the line"));
      expect(relay.texts()).toMatch(/I'm calling .*Minh.* now\. Stay on the line: I'll tell you who takes it\./);
      const campaignId = (db.prepare("SELECT campaign_id AS c FROM runs").get() as { c: string }).c;
      expect(campaignId).not.toBe("");

      // The race plays out on the judge sandbox's fake phone: Rosa declines, Grace's voicemail, Minh (AI) says yes.
      for (let i = 0; i < 40 && !relay.texts().includes("is covering"); i++) {
        await clock.advance(1000);
        await live.coordinator.idle();
        await new Promise((r) => setTimeout(r, 5));
      }
      await relay.waitFor(() => relay.ended() !== null);
      expect(relay.texts()).toMatch(/Minh is covering .* You're all set\. That's the end of this demo\./);
      expect(relay.ended()?.reason).toBe("try_done");

      const board = live.coordinator.board(campaignId);
      expect(board.status).toBe("FILLED");
      expect(board.lanes.find((l) => l.firstName === "Minh")?.playedByAi).toBe(true);
      expect(rest.created).toEqual([]); // nobody, the judge included, gets an outbound call
      expect(db.prepare("SELECT COUNT(*) AS n FROM followups WHERE sandbox_id = ?").get(run.sandboxId)).toEqual({ n: 0 });

      // The number is stored nowhere: not on the calls row, the caregivers, the events, or the run.
      const everything = JSON.stringify([
        db.prepare("SELECT * FROM calls WHERE sandbox_id = ?").all(run.sandboxId),
        db.prepare("SELECT * FROM caregivers WHERE sandbox_id = ?").all(run.sandboxId),
        db.prepare("SELECT * FROM events WHERE sandbox_id = ?").all(run.sandboxId),
        db.prepare("SELECT * FROM runs").all(),
      ]);
      expect(everything).not.toContain("2015550123");

      relay.hangUp();
      // The run ends once the campaign is settled and every lane has wrapped up (on the simulated clock).
      const endReason = () => (db.prepare("SELECT end_reason AS r FROM runs").get() as { r: string | null }).r;
      for (let i = 0; i < 30 && endReason() === null; i++) {
        await clock.advance(1000);
        await live.coordinator.idle();
        await new Promise((r) => setTimeout(r, 5));
      }
      expect(endReason()).toBe("finished");
      // No web surface: a call-in run's id answers 404 everywhere.
      expect((await live.app.inject({ url: `/api/try/runs/${run.id}/status` })).statusCode).toBe(404);
    } finally { await live.stop(); }
  });

  it("a judge who hangs up before reporting anything ends the run; one live run per number; 2 a day", async () => {
    const { live, db } = await start();
    try {
      const first = sid();
      const xml = (await answer(live, first, { Digits: KEYS })).body;
      expect(xml).toContain("<ConversationRelay");
      const busy = await answer(live, sid(), { Digits: KEYS });
      expect(said(busy.body)).toBe("A few people are trying the demo right now. Please call again in a minute. Goodbye.");
      await signedPost(live.app, `/relay/ended?callId=${encodeURIComponent(paramOf(xml, "callId"))}`, { CallSid: first, AccountSid: "ACtest", SessionStatus: "ended" });
      await vi.waitFor(() => expect(db.prepare("SELECT end_reason AS r FROM runs").all()).toEqual([{ r: "finished" }]));
      const second = sid();
      const xml2 = (await answer(live, second, { Digits: KEYS })).body;
      await signedPost(live.app, `/relay/ended?callId=${encodeURIComponent(paramOf(xml2, "callId"))}`, { CallSid: second, AccountSid: "ACtest", SessionStatus: "ended" });
      await vi.waitFor(() => expect(db.prepare("SELECT COUNT(*) AS n FROM runs WHERE ended_at IS NOT NULL").get()).toEqual({ n: 2 }));
      const third = await answer(live, sid(), { Digits: KEYS });
      expect(said(third.body)).toBe("This phone has had its demo calls for today. Please try again tomorrow. Goodbye.");
    } finally { await live.stop(); }
  });

  it("the run's time limit closes the judge's call with that reason", async () => {
    const { live, clock, db, port } = await start({}, () => Array.from({ length: 10 }, () => ({ text: ["Which shift?"] })));
    try {
      const callSid = sid();
      const xml = (await answer(live, callSid, { Digits: KEYS })).body;
      const relay = await RelayClient.open(port, { callSid, customParameters: { callId: paramOf(xml, "callId"), role: "callout" } });
      await greetingPlays();
      for (let i = 0; i < 6; i++) await clock.advance(60_000);
      await relay.waitFor(() => relay.ended() !== null);
      expect(relay.texts()).toContain("This demo has reached its time limit, so I'm ending the call. Goodbye.");
      expect(relay.ended()?.reason).toBe("try_ended");
      expect(db.prepare("SELECT end_reason AS r FROM runs").get()).toEqual({ r: "time_limit" });
      relay.hangUp();
    } finally { await live.stop(); }
  });

  it("the run's spending limit, its live call included, closes the judge's call with that reason", async () => {
    const { live, clock, db, port } = await start({ TRY_RUN_LLM_CAP_USD: "0.05" }, () => Array.from({ length: 10 }, () => ({ text: ["Which shift?"] })));
    try {
      const callSid = sid();
      const xml = (await answer(live, callSid, { Digits: KEYS })).body;
      const relay = await RelayClient.open(port, { callSid, customParameters: { callId: paramOf(xml, "callId"), role: "callout" } });
      await greetingPlays();
      const sandboxId = (db.prepare("SELECT sandbox_id AS s FROM runs").get() as { s: string }).s;
      await clock.advance(1000);
      live.runs.checkSpend(sandboxId); // as after any recorded usage: one started minute of the call is past the cap
      await relay.waitFor(() => relay.ended() !== null);
      expect(relay.texts()).toContain("This demo has reached its spending limit, so I'm ending the call. Goodbye.");
      expect(db.prepare("SELECT end_reason AS r FROM runs").get()).toEqual({ r: "spend_cap" });
      relay.hangUp();
    } finally { await live.stop(); }
  });

  it("the Try page is told the number to call, and never offers to call a +1 number", async () => {
    const { live } = await start();
    try {
      const body = (await live.app.inject({ url: "/api/try/options" })).json();
      expect(body).toEqual({ phone: null, callIn: { number: AGENCY, display: expect.any(String) } });
      expect(JSON.stringify(body)).not.toContain(CODE);
    } finally { await live.stop(); }
    const other = await start({ TRY_PHONE_COUNTRIES: "US,CA,VN" });
    try {
      expect((await other.live.app.inject({ url: "/api/try/options" })).json().phone).toEqual({ countries: ["VN"] });
    } finally { await other.live.stop(); }
  });

  it("a phone run whose call Twilio refuses with 21216 says so on its status", async () => {
    const { live, rest } = await start();
    try {
      rest.failNext = Object.assign(new Error("Account not allowed to call +1"), { code: 21216 });
      const r = await live.runs.create("1.1.1.9", { accessCode: CODE, number: JUDGE, country: "US", consent: true });
      if (!r.ok) throw new Error(r.reason);
      await live.coordinator.idle();
      const status = (await live.app.inject({ url: `/api/try/runs/${r.runId}/status` })).json();
      expect(status.callError).toBe("us_calls_blocked");
      const text = await live.runs.create("1.1.1.8");
      if (!text.ok) throw new Error(text.reason);
      expect((await live.app.inject({ url: `/api/try/runs/${text.runId}/status` })).json().callError).toBeNull();
    } finally { await live.stop(); }
  });
});
