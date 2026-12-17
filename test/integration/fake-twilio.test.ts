import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { buildLive } from "../../src/app/live.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { openDb } from "../../src/domain/db.js";
import type { Role } from "../../src/domain/types.js";
import { checkContracts } from "../../src/eval/contracts.js";
import { contractInputFrom } from "../../src/eval/runner.js";
import type { ConversationItem } from "../../src/llm/types.js";
import { createLogger } from "../../src/observability/log.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { fakeSid, FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { ScriptLlm, type ScriptStep } from "../../src/llm/script.js";
import { RelayClient } from "../support/relay-client.js";
import { greetingPlays, paramOf, unxml, until } from "../support/relay-helpers.js";
import { liveTestConfig, signedPost, TwilioDriver } from "../support/twilio-driver.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const PRICE = { min: 0.084, amd: 0.0075, inTok: 4 / 1e6, outTok: 20 / 1e6 };
/** Task 12: a closing line is never clipped; `end` follows it after len × 70 + 600 ms, capped at maxCloseMs (8 s). */
const closeBoundMs = (line: string) => Math.min(line.length * 70 + 600, 8000);
/** Timer and socket slack on a loaded test machine. */
const MARGIN_MS = 750;

/** The last tool result the model saw, parsed (what a real model reads before its next words). */
const lastResult = (items: readonly ConversationItem[]) => {
  const r = [...items].reverse().find((i) => i.kind === "tool_results");
  return r && r.kind === "tool_results" ? (JSON.parse(r.results[0]!.content) as { say?: string; data?: Record<string, unknown> }) : null;
};
const campaignIdIn = (items: readonly ConversationItem[]) =>
  String(items.flatMap((i) => (i.kind === "tool_results" ? i.results : [])).map((r) => JSON.parse(r.content) as { data?: { campaign_id?: string } })
    .find((r) => r.data?.campaign_id)?.data?.campaign_id);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SCRIPTS: Partial<Record<Role, ScriptStep[][]>> = {
  callout: [[
    { toolCalls: [{ id: "c1", name: "report_callout", input: { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } }] },
    (items) => ({ text: [`${lastResult(items)?.say ?? ""} Want a call back once it's covered?`] }),
    (items) => ({ toolCalls: [{ id: "c2", name: "set_followup_preference", input: { campaign_id: campaignIdIn(items), preference: "callback" } }] }),
    { text: ["Will do. Feel better, bye!"], toolCalls: [{ id: "c3", name: "end_call", input: { outcome: "reported, callback" } }] },
  ]],
  candidate: [
    [ // Minh
      { toolCalls: [{ id: "m1", name: "accept_shift", input: {} }], usage: { inputTokens: 1000, outputTokens: 50 } },
      (items) => ({ text: [lastResult(items)?.say ?? "Sorry."], toolCalls: [{ id: "m2", name: "end_call", input: { outcome: "booked" } }] }),
    ],
    [ // Rosa: a long, slow reply that is still streaming when Minh says yes
      { text: ["Sure, ", "let me ", "tell you ", "a bit ", "more about ", "the shift ", "so you ", "can decide."], delayMs: 300 },
    ],
  ],
  family: [[
    { toolCalls: [{ id: "f1", name: "confirm_heard", input: {} }] },
    { text: ["You're welcome. Take care, bye!"], toolCalls: [{ id: "f2", name: "end_call", input: { outcome: "heard" } }] },
  ]],
  followup: [[
    { toolCalls: [{ id: "b1", name: "confirm_heard", input: {} }] },
    { text: ["Glad to help. Rest up, bye!"], toolCalls: [{ id: "b2", name: "end_call", input: { outcome: "heard" } }] },
  ]],
};

describe("real-call story against a fake Twilio (Plan 2b exit criterion)", () => {
  it("call-out, three legs with AMD, booking, lost-race wrap-up, family and callback follow-ups, replays", async () => {
    // The coordinator runs on the ManualClock; the engine's tool context, call records and relay metering read the wall clock.
    // Both start at NOW (only Date is faked, and it keeps moving in real time), so the seeded shift is still ahead.
    vi.useFakeTimers({ toFake: ["Date"], now: NOW, shouldAdvanceTime: true });
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const next: Record<string, number> = {}; // each relay session of a role takes that role's next script, in connect order
    const live = await buildLive(liveTestConfig(), {
      db, rest, clock: new ManualClock(NOW), llm: new ScriptLlm([]), log: createLogger("silent"),
      llmFor: (role) => { const i = next[role] ?? 0; next[role] = i + 1; return new ScriptLlm(SCRIPTS[role]?.[i] ?? []); },
      relayTiming: { msPerChar: 1, maxEndDelayMs: 200 }, startWaitMs: 200, amdFallbackMs: 60_000,
    });
    await live.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (live.app.server.address() as AddressInfo).port;
    const tw = new TwilioDriver(live.app);
    /** The campaign's stored events, as the coordinator wrote them. */
    const stored = (campaignId: string) => (db.prepare("SELECT type, payload FROM events WHERE campaign_id = ? ORDER BY id").all(campaignId) as { type: string; payload: string }[])
      .map((r): Record<string, unknown> & { type: string } => ({ ...(JSON.parse(r.payload) as Record<string, unknown>), type: r.type }));
    try {
      // 1. The call-out. Lan calls in and reports sick; Covered dials three caregivers, and Lan asks for a callback.
      const inbound = await signedPost(live.app, "/twiml/inbound", { CallSid: fakeSid(100), From: "+15550100001", To: "+15550001111" });
      const lan = await RelayClient.open(port, { callSid: fakeSid(100), customParameters: { callId: paramOf(inbound.body, "callId"), role: "callout" } });
      await greetingPlays();
      lan.say("Hi, I'm sick and can't make my shift this morning.");
      await until(() => rest.created.length === 3, 4000, "call-out: three legs dialed");
      await lan.waitFor(() => lan.texts().includes("call back"));
      lan.say("Yes, please.");
      await lan.waitFor(() => lan.ended() !== null);
      lan.hangUp();

      const campaignId = (db.prepare("SELECT id FROM campaigns").get() as { id: string }).id;
      const board = () => live.coordinator.board(campaignId);
      const att = (n: string) => board().lanes.find((l) => l.firstName === n)!.attemptId;
      const sid = (n: string) => rest.sidFor(att(n));
      const turnsOf = (n: string, speaker: "agent" | "person") =>
        stored(campaignId).filter((e) => e.type === "attempt.turn" && e.attemptId === att(n) && e.speaker === speaker).map((e) => String(e.text));
      expect(rest.created.map((c) => c.to)).toEqual(["+15550100002", "+15550100004", "+15550100003"]);

      // 2. The three legs. Each rings and is answered. Grace reaches a machine and gets the non-identifying voicemail.
      for (const n of ["Minh", "Grace", "Rosa"]) {
        for (const s of ["initiated", "ringing", "in-progress"]) expect((await tw.status(att(n), sid(n), s)).statusCode).toBe(204);
      }
      await tw.outbound(att("Grace"), sid("Grace"), "+15550100004");
      await tw.amd(att("Grace"), sid("Grace"), "machine_end_beep");
      const graceUpdates = rest.updates.filter((u) => u.sid === sid("Grace"));
      expect(graceUpdates).toEqual([{ sid: sid("Grace"), update: { twiml: expect.stringContaining("Hi, this is Covered, the AI scheduling line") } }]);
      // Ruling (Tasks 11, 14): a voicemail names no client, caregiver, time or address.
      const voicemail = graceUpdates[0]!.update;
      expect("twiml" in voicemail ? voicemail.twiml : "").not.toMatch(/Alvarez|Pine Street|Grace|\bLan\b|today|tomorrow|\d{1,2}(:\d\d)? ?[AP]M/i);

      // Minh's relay connects before his AMD result (Review Focus 1); Rosa's AMD comes before her relay.
      const minhXml = (await tw.outbound(att("Minh"), sid("Minh"), "+15550100002")).body;
      expect(unxml(minhXml)).toContain('welcomeGreeting="Hi, this is Covered, the AI scheduling line for Northfield Home Care."');
      expect(unxml(minhXml)).not.toMatch(/Minh|Alvarez|a\.m\.|today/);
      const minh = await RelayClient.open(port, { callSid: sid("Minh"), customParameters: { callId: paramOf(minhXml, "callId"), role: "candidate", attemptId: att("Minh") } });
      await tw.amd(att("Rosa"), sid("Rosa"), "human");
      const rosaXml = (await tw.outbound(att("Rosa"), sid("Rosa"), "+15550100003")).body;
      const rosa = await RelayClient.open(port, { callSid: sid("Rosa"), customParameters: { callId: paramOf(rosaXml, "callId"), role: "candidate", attemptId: att("Rosa") } });
      await until(() => live.coordinator.board(campaignId).lanes.every((l) => l.turns.length > 0), 4000, "AMD: every lane has its opening");

      // 3. The race. Rosa asks a question; while her reply streams, Minh says yes, before his AMD verdict.
      rosa.say("What's the shift like?");
      await rosa.waitFor(() => rosa.texts().includes("let me"));
      minh.say("Yes, I can take it.");
      // Ruling (Task 13): words before the verdict are held: not booked, not recorded, not yet seen by the model.
      await sleep(150);
      expect(stored(campaignId).map((e) => e.type)).not.toContain("shift.filled");
      expect(turnsOf("Minh", "person")).toEqual([]);
      await tw.amd(att("Minh"), sid("Minh"), "human");
      await minh.waitFor(() => minh.ended() !== null);
      expect(turnsOf("Minh", "person")).toEqual(["Yes, I can take it."]);
      expect(minh.texts()).toContain("You're booked");

      // Rosa hears the closing line, nothing more of her turn, and her call ends once the line has played (Review Focus 3).
      await rosa.waitFor(() => rosa.ended() !== null, 8000 + MARGIN_MS);
      const closing = rosa.frames.findIndex((f) => f.msg.type === "text" && String(f.msg.token).includes("Someone else has just taken this shift"));
      expect(closing).toBeGreaterThan(-1);
      const closingLine = String(rosa.frames[closing]!.msg.token).trim();
      expect(rosa.frames.slice(closing + 1).filter((f) => f.msg.type === "text")).toEqual([]);
      expect(rosa.texts()).not.toContain("can decide.");
      expect(rosa.ended()!.at - rosa.frames[closing]!.at).toBeLessThanOrEqual(closeBoundMs(closingLine) + MARGIN_MS);
      expect(rosa.ended()!.at - rosa.frames[closing]!.at).toBeGreaterThanOrEqual(closeBoundMs(closingLine) - 50); // never clipped
      expect(rosa.ended()!.reason).toBe("lost_race");
      minh.hangUp();
      rosa.hangUp();
      for (const [n, sec] of [["Minh", "95"], ["Rosa", "70"], ["Grace", "30"]] as const) await tw.status(att(n), sid(n), "completed", { CallDuration: sec });

      // 4. Follow-ups. The family (Sofia) and callback (Lan) calls are placed, answered, heard and ended.
      await until(() => rest.created.length === 5, 4000, "follow-ups: two legs placed");
      for (const [to, role, words] of [["+15550100040", "family", "Lan can't make it today"], ["+15550100001", "followup", "Good news: Minh is covering"]] as const) {
        const c = rest.created.find((x) => x.to === to)!;
        const key = `fu:${new URL(c.url).searchParams.get("followup")}`;
        await tw.status(key, c.sid, "in-progress");
        const xml = unxml((await tw.outbound(key, c.sid, to)).body);
        // Ruling (I2): the greeting that plays on connect is the AI disclosure alone; the news waits for the AMD verdict.
        expect(xml).toContain('welcomeGreeting="Hi, this is Covered, the AI scheduling line for Northfield Home Care."');
        expect(xml).not.toContain(words);
        const call = await RelayClient.open(port, { callSid: c.sid, customParameters: { callId: paramOf(xml, "callId"), role, followupId: paramOf(xml, "followupId") } });
        await sleep(100);
        expect(call.texts()).toBe("");
        await tw.amd(key, c.sid, "human");
        await call.waitFor(() => call.texts().includes(words));
        expect(call.texts()).not.toMatch(/\b(sick|ill|unwell)\b/i); // commitment 6: never why ("will" is not "ill")
        await greetingPlays();
        call.say("Oh, thank you for letting me know.");
        await call.waitFor(() => call.ended() !== null);
        call.hangUp();
        await tw.status(key, c.sid, "completed", { CallDuration: "20" });
      }

      // 5. Replays change nothing (Review Focus 2), spend included (Task 10).
      await live.coordinator.idle();
      const before = { spend: live.spend.today(), events: stored(campaignId).length, created: rest.created.length, updates: rest.updates.length };
      expect((await tw.status(att("Minh"), sid("Minh"), "completed", { CallDuration: "95" })).statusCode).toBe(204);
      expect((await tw.status(att("Grace"), sid("Grace"), "completed", { CallDuration: "30" })).statusCode).toBe(204);
      // A second, different final status for an ended leg passes the per-event dedupe but is still metered at most once per CallSid.
      expect((await tw.status(att("Rosa"), sid("Rosa"), "canceled", { CallDuration: "70" })).statusCode).toBe(204);
      expect((await tw.amd(att("Grace"), sid("Grace"), "human")).statusCode).toBe(204);
      expect((await tw.amd(att("Minh"), sid("Minh"), "human")).statusCode).toBe(204);
      expect((await tw.outbound(att("Minh"), sid("Minh"), "+15550100002")).body).toContain("<Hangup/>");
      const fu = rest.created.find((x) => x.to === "+15550100040")!;
      expect((await tw.status(`fu:${new URL(fu.url).searchParams.get("followup")}`, fu.sid, "completed", { CallDuration: "20" })).statusCode).toBe(204);
      await live.coordinator.idle();
      expect({ spend: live.spend.today(), events: stored(campaignId).length, created: rest.created.length, updates: rest.updates.length }).toEqual(before);

      // The Board and the database agree with the story.
      const b = board();
      expect(b).toMatchObject({ status: "FILLED", source: "live" });
      expect(Object.fromEntries(b.lanes.map((l) => [l.firstName, l.state]))).toEqual({ Minh: "won", Grace: "voicemail", Rosa: "lost_race" });
      // Ruling (Task 13): the machine leg has no person turns; its only words are the voicemail line.
      expect(turnsOf("Grace", "person")).toEqual([]);
      expect(turnsOf("Grace", "agent")).toEqual([expect.stringContaining("Hi, this is Covered, the AI scheduling line")]);
      const types = stored(campaignId).map((e) => e.type);
      expect(types.filter((t) => t === "shift.filled")).toHaveLength(1);
      const events = (await live.app.inject(`/api/campaigns/${campaignId}/events`)).json().events as CampaignEvent[];
      const ix = (pred: (e: CampaignEvent) => boolean) => events.findIndex(pred);
      expect(ix((e) => e.type === "shift.filled")).toBeGreaterThan(-1);
      expect(ix((e) => e.type === "shift.filled")).toBeLessThan(ix((e) => e.type === "attempt.outcome" && e.attemptId === att("Rosa") && e.outcome === "lost_race"));
      expect(db.prepare("SELECT call_sid, event FROM twilio_events GROUP BY call_sid, event HAVING COUNT(*) > 1").all()).toEqual([]);
      expect(db.prepare("SELECT kind, status FROM followups ORDER BY kind").all()).toEqual([{ kind: "callback", status: "done" }, { kind: "family", status: "done" }]);
      expect(db.prepare("SELECT role, COUNT(*) n, SUM(ended_at IS NOT NULL) ended FROM calls GROUP BY role ORDER BY role").all()).toEqual([
        { role: "callout", n: 1, ended: 1 }, { role: "candidate", n: 3, ended: 3 }, { role: "family", n: 1, ended: 1 }, { role: "followup", n: 1, ended: 1 },
      ]);
      // Lan's inbound call (1 started minute, metered at relay close) + Minh 95 s + Rosa 70 s + Grace 30 s + two 20 s follow-ups.
      const twilioUsd = (1 + 2 + 2 + 1 + 1 + 1) * PRICE.min + 5 * PRICE.amd;
      expect(live.spend.today().twilioUsd).toBeCloseTo(twilioUsd, 6);
      expect(live.spend.today().llmUsd).toBeCloseTo(1000 * PRICE.inTok + 50 * PRICE.outTok, 6); // only Minh's scripted turn reports usage
      // Every eight-commitment check holds for the real lanes (the same checks the SIM eval runs).
      const input = contractInputFrom({ db, campaignId, events });
      expect(new Set(input.turns.map((t) => t.attemptId))).toEqual(new Set(["Minh", "Grace", "Rosa"].map(att)));
      expect(checkContracts(input)).toEqual([]);
    } finally {
      await live.stop();
      vi.useRealTimers();
    }
  }, 30_000);
});
