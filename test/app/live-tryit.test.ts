import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLive, dropRunsFromBeforeStart } from "../../src/app/live.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { DEMO_CALL_LINE } from "../../src/conversation/lane-lines.js";
import { ScriptLlm, type ScriptStep } from "../../src/llm/script.js";
import { createLogger } from "../../src/observability/log.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { seedMinhPhone } from "../../db/seed.js";
import { RelayClient } from "../support/relay-client.js";
import { paramOf, greetingPlays } from "../support/relay-helpers.js";
import { liveTestConfig, TwilioDriver } from "../support/twilio-driver.js";

const NOW = new Date("2026-12-12T10:00:00Z");
const log = createLogger("silent");

describe("Try it inside the server process", () => {
  it("fake mode: a run starts, Minh rings for the judge, Rosa and Grace are played by AI", async () => {
    const clock = new ManualClock(NOW);
    const live = await buildLive({ ...liveTestConfig(), telephony: "fake" }, { db: openDb(":memory:"), clock, llm: new ScriptLlm([]), log });
    const res = await live.runs.create("1.2.3.4");
    if (!res.ok) throw new Error(res.reason);
    const run = live.runs.find(res.runId)!;
    const b = live.coordinator.board(run.campaignId);
    expect(b.source).toBe("sim");
    const minh = b.lanes.find((l) => l.firstName === "Minh")!;
    expect(minh.playedByAi).toBe(false);
    expect(b.lanes.filter((l) => l.firstName !== "Minh").every((l) => l.playedByAi)).toBe(true);
    await live.stop();
  });

  it("a judge run's stored turn text keeps no phone number; the demo's turns are stored as said (final review M2)", async () => {
    const clock = new ManualClock(NOW);
    const db = openDb(":memory:");
    const live = await buildLive({ ...liveTestConfig(), telephony: "fake" }, { db, clock, llm: new ScriptLlm([]), log });
    try {
      const res = await live.runs.create("1.2.3.4");
      if (!res.ok) throw new Error(res.reason);
      const run = live.runs.find(res.runId)!;
      await live.coordinator.laneTurn(live.runs.minhAttempt(run)!, { speaker: "person", text: "call me on +1 201 555 0123" });
      const demo = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
      if (!demo.ok) throw new Error(demo.error);
      await live.coordinator.start(demo.campaign.id);
      const demoLane = live.coordinator.board(demo.campaign.id).lanes[0]!;
      await live.coordinator.laneTurn(demoLane.attemptId, { speaker: "person", text: "call me on +1 201 555 0123" });
      const stored = (campaignId: string) => (db.prepare("SELECT payload FROM events WHERE campaign_id = ? AND type = 'attempt.turn'").all(campaignId) as { payload: string }[]).map((e) => (JSON.parse(e.payload) as { text: string }).text);
      expect(stored(run.campaignId)).toContain("call me on ***23");
      expect(stored(run.campaignId).join("\n")).not.toContain("555 0123");
      expect(stored(demo.campaign.id)).toContain("call me on +1 201 555 0123");
    } finally { await live.stop(); }
  });

  it("live mode: a run's calls never reach the Twilio REST seam, and its campaign is sim", async () => {
    const clock = new ManualClock(NOW);
    const rest = new FakeTwilioRest();
    const live = await buildLive({ ...liveTestConfig(), telephony: "twilio" }, { db: openDb(":memory:"), clock, rest, llm: new ScriptLlm([]), log, startWaitMs: 50 });
    const res = await live.runs.create("1.2.3.4");
    if (!res.ok) throw new Error(res.reason);
    const run = live.runs.find(res.runId)!;
    await clock.advance(30_000);
    await live.coordinator.idle();
    expect(rest.created).toEqual([]);
    const b = live.coordinator.board(run.campaignId);
    expect(b.source).toBe("sim");
    // Played off the carrier: Rosa's persona declined, Grace's voicemail picked up, Minh rang out for want of the judge.
    const state = (name: string) => b.lanes.find((l) => l.firstName === name)?.state;
    expect(state("Rosa")).toBe("declined");
    expect(["machine", "voicemail"]).toContain(state("Grace"));
    expect(state("Minh")).toBe("no_answer");
    await live.stop();
  });

  it("live mode: a run nobody answers runs out of people and still places no call, follow-ups included", async () => {
    const clock = new ManualClock(NOW);
    const rest = new FakeTwilioRest();
    const db = openDb(":memory:");
    const live = await buildLive({ ...liveTestConfig(), telephony: "twilio" }, { db, clock, rest, llm: new ScriptLlm([]), log, startWaitMs: 50 });
    const res = await live.runs.create("1.2.3.4");
    if (!res.ok) throw new Error(res.reason);
    const run = live.runs.find(res.runId)!;
    for (let i = 0; i < 70; i++) await clock.advance(5_000); // past the run's 5-minute limit
    await live.coordinator.idle();
    expect(live.runs.find(res.runId)!.endedAt).not.toBeNull();
    expect(rest.created).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM followups WHERE sandbox_id = ?").get(run.sandboxId)).toEqual({ n: 0 });
    await live.stop();
  });

  it("after a restart, a run that was mid-call ends as dropped and its lanes are wrapped up", async () => {
    const dir = mkdtempSync(join(tmpdir(), "covered-tryit-"));
    const path = join(dir, "covered.db");
    const dbs: ReturnType<typeof openDb>[] = [];
    try {
      const clock1 = new ManualClock(NOW);
      const db1 = openDb(path);
      dbs.push(db1);
      const first = await buildLive({ ...liveTestConfig(), telephony: "fake" }, { db: db1, clock: clock1, llm: new ScriptLlm([]), llmFor: () => new ScriptLlm([{ text: ["Hi Minh."] }]), log });
      const res = await first.runs.create("1.2.3.4");
      if (!res.ok) throw new Error(res.reason);
      const run = first.runs.find(res.runId)!;
      const minh = first.runs.minhAttempt(run)!;
      await clock1.advance(1000);
      expect((await first.tryit.lanes.answer({ sandboxId: run.sandboxId, attemptId: minh })).ok).toBe(true);
      await first.stop(); // the process goes away mid-call; its TextSocket is gone with it

      const clock2 = new ManualClock(new Date(NOW.getTime() + 60_000));
      const db2 = openDb(path);
      dbs.push(db2);
      const second = await buildLive({ ...liveTestConfig(), telephony: "fake" }, { db: db2, clock: clock2, llm: new ScriptLlm([]), log });
      await clock2.advance(30_000);
      await second.coordinator.idle();
      const after = second.runs.find(res.runId)!;
      expect(after.endReason).toBe("dropped");
      expect(second.coordinator.board(run.campaignId).lanes.every((l) => l.endedAt)).toBe(true);
      // Ruling R23: the restart is why the calls stopped; nobody took the call-out back.
      const said = second.coordinator.board(run.campaignId).timeline.map((t) => t.text);
      expect(said).toContain("Covered stopped the calls: the server restarted.");
      expect(said.join("\n")).not.toContain("took the call-out back");
      await second.stop();
    } finally {
      for (const db of dbs) { try { db.close(); } catch { /* already closed */ } }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("phone mode", () => {
    const CODE = "judge-code-123";
    const JUDGE = "+12015550123";
    const phone = { accessCode: CODE, number: JUDGE, country: "US", consent: true };
    const cfg = () => liveTestConfig({ TRY_PHONE_ACCESS_CODE: CODE });

    it("a phone run asks Twilio for exactly one call: Minh's, to the judge's number; a text run asks for none", async () => {
      const rest = new FakeTwilioRest();
      const live = await buildLive(cfg(), { db: openDb(":memory:"), clock: new ManualClock(NOW), rest, llm: new ScriptLlm([]), log, startWaitMs: 50 });
      const text = await live.runs.create("1.1.1.1");
      expect(text.ok).toBe(true);
      expect(rest.created).toEqual([]);
      const r = await live.runs.create("1.1.1.2", phone);
      if (!r.ok) throw new Error(r.reason);
      expect(rest.created.map((c) => c.to)).toEqual([JUDGE]);
      expect(rest.created[0]!.url).toMatch(/\/twiml\/outbound\?attempt=/);
      const run = live.runs.find(r.runId)!;
      expect(live.coordinator.board(run.campaignId).source).toBe("sim");
      await live.stop();
    });

    it("the phone run ends when the judge hangs up, and the number is erased", async () => {
      const clock = new ManualClock(NOW);
      const rest = new FakeTwilioRest();
      const db = openDb(":memory:");
      const live = await buildLive(cfg(), { db, clock, rest, llm: new ScriptLlm([]), log, startWaitMs: 50 });
      const r = await live.runs.create("1.1.1.2", phone);
      if (!r.ok) throw new Error(r.reason);
      const run = live.runs.find(r.runId)!;
      const minh = live.runs.minhAttempt(run)!;
      const sid = rest.sidFor(minh);
      const tw = new TwilioDriver(live.app);
      await tw.outbound(minh, sid, JUDGE);
      await tw.status(minh, sid, "initiated");
      await tw.status(minh, sid, "ringing");
      await tw.status(minh, sid, "in-progress");
      await tw.status(minh, sid, "completed", { CallDuration: "3" });
      for (let i = 0; i < 12; i++) await clock.advance(5_000);
      await live.coordinator.idle();
      expect(live.runs.find(r.runId)!.endReason).toBe("finished");
      expect(db.prepare("SELECT phone FROM caregivers WHERE id = ?").get(`${r.runId.slice(0, 8)}_cg_minh`)).toEqual({ phone: seedMinhPhone() });
      const held = db.prepare("SELECT COUNT(*) AS n FROM calls WHERE from_number = ? OR to_number = ?").get(JUDGE, JUDGE);
      expect(held).toEqual({ n: 0 });
      await live.stop();
    });

    it("a restart during a phone call ends the run dropped and ends the real call by its sid", async () => {
      const db = openDb(":memory:");
      const rest1 = new FakeTwilioRest();
      const first = await buildLive(cfg(), { db, clock: new ManualClock(NOW), rest: rest1, llm: new ScriptLlm([]), log, startWaitMs: 50 });
      const r = await first.runs.create("1.1.1.2", phone);
      if (!r.ok) throw new Error(r.reason);
      const minh = first.runs.minhAttempt(first.runs.find(r.runId)!)!;
      const sid = rest1.sidFor(minh);
      const tw = new TwilioDriver(first.app);
      await tw.outbound(minh, sid, JUDGE);
      await tw.status(minh, sid, "in-progress");
      await first.stop();
      const rest2 = new FakeTwilioRest();
      const second = await buildLive(cfg(), { db, clock: new ManualClock(NOW), rest: rest2, llm: new ScriptLlm([]), log, startWaitMs: 50 });
      expect(second.runs.find(r.runId)).toMatchObject({ endReason: "dropped" });
      expect(rest2.updates).toContainEqual({ sid, update: { status: "completed" } });
      await second.stop();
    });
    it("a restart while Minh's phone still rings (Twilio never fetched the TwiML) ends the real call by its sid, and never on the fake phone", async () => {
      const db = openDb(":memory:");
      const rest1 = new FakeTwilioRest();
      const first = await buildLive(cfg(), { db, clock: new ManualClock(NOW), rest: rest1, llm: new ScriptLlm([]), log, startWaitMs: 50 });
      const r = await first.runs.create("1.1.1.2", phone);
      if (!r.ok) throw new Error(r.reason);
      const run = first.runs.find(r.runId)!;
      const minh = first.runs.minhAttempt(run)!;
      const sid = rest1.sidFor(minh);
      expect(db.prepare("SELECT COUNT(*) AS n FROM calls WHERE attempt_id = ?").get(minh)).toEqual({ n: 0 }); // ringing: no calls row yet
      await first.stop();
      const rest2 = new FakeTwilioRest();
      const second = await buildLive(cfg(), { db, clock: new ManualClock(NOW), rest: rest2, llm: new ScriptLlm([]), log, startWaitMs: 50 });
      expect(second.runs.find(r.runId)).toMatchObject({ endReason: "dropped" });
      expect(rest2.updates).toContainEqual({ sid, update: { status: "completed" } });
      // The judge's fake phone reported nothing for the real leg: only Twilio's own callback may end it.
      const board = second.coordinator.board(run.campaignId);
      expect(board.lanes.find((l) => l.attemptId === minh)!.endedAt).toBeNull();
      await second.stop();
    });

    it("a restart ends the stale phone leg by its sid even when ending the run throws", async () => {
      const stale: string[] = [];
      const errors: string[] = [];
      const lane = { attemptId: "att_minh", endedAt: null, answeredAt: null };
      await dropRunsFromBeforeStart({
        runsRepo: { live: () => [{ id: "run1", campaignId: "cmp1" }] } as never,
        runs: { end: async () => { throw new Error("disk full"); } } as never,
        coordinator: { board: () => ({ lanes: [lane] }) } as never,
        judgeFake: { live: () => [], deliver: async () => { throw new Error("the fake phone must not hear of a phone leg"); } } as never,
        onError: (_e, where) => { errors.push(where); },
        isPhoneLeg: () => true, phoneLegSid: () => "CA_stale",
        endStaleCall: async (sid) => { stale.push(sid); },
      });
      expect(stale).toEqual(["CA_stale"]);
      expect(errors).toEqual(["drop of run run1"]);
    });

    it("Twilio fetching Minh's TwiML after the run ended gets a hang-up, and no number is stored", async () => {
      const db = openDb(":memory:");
      const rest1 = new FakeTwilioRest();
      const first = await buildLive(cfg(), { db, clock: new ManualClock(NOW), rest: rest1, llm: new ScriptLlm([]), log, startWaitMs: 50 });
      const r = await first.runs.create("1.1.1.2", phone);
      if (!r.ok) throw new Error(r.reason);
      const minh = first.runs.minhAttempt(first.runs.find(r.runId)!)!;
      const sid = rest1.sidFor(minh);
      await first.stop();
      // The restart ends the run and erases the number; the judge picks up before Twilio has the end, so Twilio fetches the TwiML.
      const live = await buildLive(cfg(), { db, clock: new ManualClock(NOW), rest: new FakeTwilioRest(), llm: new ScriptLlm([]), log, startWaitMs: 50 });
      try {
        expect(live.runs.find(r.runId)).toMatchObject({ endReason: "dropped" });
        const res = await new TwilioDriver(live.app).outbound(minh, sid, JUDGE);
        expect(res.body).toContain("<Hangup/>");
        expect(res.body).not.toContain("ConversationRelay");
        const rows = db.prepare("SELECT from_number, to_number FROM calls WHERE attempt_id = ?").all(minh) as { from_number: string | null; to_number: string | null }[];
        expect(rows.every((c) => c.from_number === null && c.to_number === null)).toBe(true);
        expect(db.prepare("SELECT COUNT(*) AS n FROM calls WHERE from_number = ? OR to_number = ?").get(JUDGE, JUDGE)).toEqual({ n: 0 });
      } finally { await live.stop(); }
    });

    it("a judge sandbox's calls row never keeps a number, even while the run is live", async () => {
      const db = openDb(":memory:");
      const rest = new FakeTwilioRest();
      const live = await buildLive(cfg(), { db, clock: new ManualClock(NOW), rest, llm: new ScriptLlm([]), log, startWaitMs: 50 });
      try {
        const r = await live.runs.create("1.1.1.2", phone);
        if (!r.ok) throw new Error(r.reason);
        const minh = live.runs.minhAttempt(live.runs.find(r.runId)!)!;
        const res = await new TwilioDriver(live.app).outbound(minh, rest.sidFor(minh), JUDGE);
        expect(res.body).toContain("ConversationRelay"); // the live run's leg is served as before
        expect(db.prepare("SELECT from_number, to_number FROM calls WHERE attempt_id = ?").all(minh)).toEqual([{ from_number: null, to_number: null }]);
      } finally { await live.stop(); }
    });

    it("a phone run whose Claude spend passes its cap ends spend_cap during the call: Minh's leg is hung up and the number erased", async () => {
      const rest = new FakeTwilioRest();
      const db = openDb(":memory:");
      const spendy: ScriptStep[] = [{ text: ["Hello."], usage: { inputTokens: 200_000, outputTokens: 0 } }]; // $0.80, over the 0.75 cap
      const live = await buildLive(cfg(), {
        db, rest, clock: new ManualClock(NOW), llm: new ScriptLlm([]), log, startWaitMs: 50, amdFallbackMs: 60_000,
        llmFor: (role) => new ScriptLlm(role === "candidate" ? spendy : []),
        relayTiming: { msPerChar: 1, maxEndDelayMs: 200 },
      });
      await live.app.listen({ port: 0, host: "127.0.0.1" });
      const port = (live.app.server.address() as AddressInfo).port;
      try {
        const r = await live.runs.create("1.1.1.2", phone);
        if (!r.ok) throw new Error(r.reason);
        const row = live.runs.find(r.runId)!;
        const minh = live.runs.minhAttempt(row)!;
        const sid = rest.sidFor(minh);
        const tw = new TwilioDriver(live.app);
        const xml = (await tw.outbound(minh, sid, JUDGE)).body;
        await tw.status(minh, sid, "in-progress");
        const relay = await RelayClient.open(port, { callSid: sid, customParameters: { callId: paramOf(xml, "callId"), role: "candidate", attemptId: minh } });
        await greetingPlays();
        await tw.amd(minh, sid, "human");
        await relay.waitFor(() => relay.texts().includes("can you take"));
        relay.say("Hmm, tell me more."); // the first turn the model answers: its usage ($0.80) passes the cap
        await vi.waitFor(() => expect(live.runs.find(r.runId)!.endReason).toBe("spend_cap"), { timeout: 4_000 });
        await vi.waitFor(() => expect(rest.updates).toContainEqual({ sid, update: { status: "completed" } }));
        expect(db.prepare("SELECT phone FROM caregivers WHERE id = ?").get(`${r.runId.slice(0, 8)}_cg_minh`)).toEqual({ phone: seedMinhPhone() });
        relay.hangUp();
      } finally { await live.stop(); }
    });

    describe("the judge's call", () => {
      afterEach(() => { vi.useRealTimers(); });
      const MINH_SCRIPT: ScriptStep[] = [
        { toolCalls: [{ id: "m1", name: "accept_shift", input: {} }] },
        (items) => {
          const r = [...items].reverse().find((i) => i.kind === "tool_results");
          const say = r && r.kind === "tool_results" ? (JSON.parse(r.results[0]!.content) as { say?: string }).say : null;
          return { text: [say ?? "Booked."], toolCalls: [{ id: "m2", name: "end_call", input: { outcome: "booked" } }] };
        },
      ];

      async function start() {
        vi.useFakeTimers({ toFake: ["Date"], now: NOW, shouldAdvanceTime: true });
        const rest = new FakeTwilioRest();
        const live = await buildLive(cfg(), {
          db: openDb(":memory:"), rest, clock: new ManualClock(NOW), llm: new ScriptLlm([]), log, startWaitMs: 50, amdFallbackMs: 60_000,
          llmFor: (role) => new ScriptLlm(role === "candidate" ? MINH_SCRIPT : []),
          relayTiming: { msPerChar: 1, maxEndDelayMs: 200 },
        });
        await live.app.listen({ port: 0, host: "127.0.0.1" });
        const port = (live.app.server.address() as AddressInfo).port;
        const r = await live.runs.create("1.1.1.2", phone);
        if (!r.ok) throw new Error(r.reason);
        const row = live.runs.find(r.runId)!;
        const minh = live.runs.minhAttempt(row)!;
        const sid = rest.sidFor(minh);
        const tw = new TwilioDriver(live.app);
        const xml = (await tw.outbound(minh, sid, JUDGE)).body;
        expect((await tw.status(minh, sid, "in-progress")).statusCode).toBe(204);
        return { live, rest, port, row, minh, sid, tw, xml };
      }

      it("a phone run: Covered speaks the demo sentence, then the offer; the judge says yes and is booked for real", async () => {
        const { live, port, row, minh, sid, tw, xml } = await start();
        try {
          const relay = await RelayClient.open(port, { callSid: sid, customParameters: { callId: paramOf(xml, "callId"), role: "candidate", attemptId: minh } });
          await greetingPlays();
          await tw.amd(minh, sid, "human");
          await relay.waitFor(() => relay.texts().includes("can you take"));
          const heard = relay.texts();
          expect(heard.indexOf(DEMO_CALL_LINE)).toBeGreaterThanOrEqual(0);
          expect(heard.indexOf(DEMO_CALL_LINE)).toBeLessThan(heard.indexOf("Minh,"));
          relay.say("Yes, I can take it.");
          await relay.waitFor(() => relay.ended() !== null);
          expect(live.coordinator.board(row.campaignId).receipt?.attemptId).toBe(minh); // booked through accept_shift
          relay.hangUp();
        } finally { await live.stop(); }
      });

      it("a phone run: a voicemail on the judge's phone gets no message, and the leg is hung up", async () => {
        const { live, rest, row, minh, sid, tw } = await start();
        try {
          await tw.amd(minh, sid, "machine_end_beep");
          await vi.waitFor(() => expect(rest.updates).toContainEqual({ sid, update: { status: "completed" } }));
          expect(rest.updates.some((u) => u.sid === sid && "twiml" in u.update)).toBe(false);
          // The fact is in the data (final review C1): the verdict says no message was left, and the lane is never shown
          // leaving or having left one. Twilio then reports the hung-up call completed.
          const lane = () => live.coordinator.board(row.campaignId).lanes.find((l) => l.attemptId === minh)!;
          expect(lane().state).not.toBe("machine");
          expect(lane().answeredAt).toBeNull();
          await tw.status(minh, sid, "completed", { CallDuration: "4" });
          await live.coordinator.idle();
          expect(lane().state).toBe("no_answer");
          const said = live.coordinator.board(row.campaignId).timeline.map((t) => t.text);
          expect(said).toContain("Minh's voicemail picked up; Covered left no message.");
          expect(said.join("\n")).not.toContain("Left a message for Minh.");
          const receipt = (await live.app.inject({ url: `/api/try/runs/${row.id}/receipt` })).json() as { steps: { text: string }[] };
          const steps = receipt.steps.map((st) => st.text);
          expect(steps).toContain("Minh's voicemail picked up; Covered left no message.");
          expect(steps.join("\n")).not.toContain("Left a message for Minh.");
        } finally { await live.stop(); }
      });
    });
  });
});
