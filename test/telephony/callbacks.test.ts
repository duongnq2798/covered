import formbody from "@fastify/formbody";
import Fastify from "fastify";
import twilio from "twilio";
import { describe, expect, it, vi } from "vitest";
import { CampaignCoordinator } from "../../src/coordination/campaign.js";
import { Repo } from "../../src/domain/repo.js";
import { SpendGovernor } from "../../src/ops/spend.js";
import { registerTwilioCallbacks } from "../../src/telephony/callbacks.js";
import { TwilioDialer } from "../../src/telephony/twilio-dialer.js";
import { harness, TZ } from "../coordination/harness.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { BASE, liveTestConfig, signedPost, TOKEN, TwilioDriver } from "../support/twilio-driver.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

async function rig() {
  const h = harness();
  const rest = new FakeTwilioRest();
  const config = liveTestConfig();
  const dialer = new TwilioDialer({ rest, from: config.TWILIO_PHONE_NUMBER, baseUrl: config.baseUrl, maxLegs: 6, log });
  const coord = new CampaignCoordinator({ db: h.db, events: h.events, dialer, clock: h.clock, tz: TZ });
  const repo = new Repo(h.db);
  const spend = new SpendGovernor({ repo, clock: h.clock, prices: { twilioPerMinUsd: 0.084, amdPerCallUsd: 0.0075, llmInPerMTokUsd: 4, llmOutPerMTokUsd: 20 }, dailyCeilingUsd: 5, campaignCapUsd: 1 });
  const app = Fastify();
  await app.register(formbody);
  registerTwilioCallbacks(app, { config, repo, dialer, spend, now: () => h.clock.now() });
  const id = h.callout();
  await coord.start(id);
  const minh = h.attemptOf(id, "Minh");
  return { h, rest, coord, app, id, minh, sid: rest.sidFor(minh), tw: new TwilioDriver(app), repo, spend, dialer };
}

describe("Twilio callbacks", () => {
  it("rejects an unsigned or wrongly signed callback with 403 and changes nothing", async () => {
    const { app, minh, sid, coord, id } = await rig();
    const res = await app.inject({ method: "POST", url: `/twilio/status?attempt=${minh}`, payload: `CallSid=${sid}&CallStatus=ringing`, headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "bad" } });
    expect(res.statusCode).toBe(403);
    expect(coord.board(id).lanes.find((l) => l.attemptId === minh)?.state).toBe("dialing");
  });

  it("answers 404 for an unknown leg or a CallSid that is not the leg's", async () => {
    const { tw, minh } = await rig();
    expect((await tw.status("att_nope", "CA1", "ringing")).statusCode).toBe(404);
    expect((await tw.status(minh, "CAnot-this-leg", "in-progress")).statusCode).toBe(404);
  });

  it("out-of-order and duplicate callbacks record each fact once; an ended lane never comes back", async () => {
    const { tw, minh, sid, coord, id, h, spend } = await rig();
    expect((await tw.status(minh, sid, "ringing")).statusCode).toBe(204);
    expect((await tw.status(minh, sid, "ringing")).statusCode).toBe(204);
    expect((await tw.status(minh, sid, "completed", { CallDuration: "0" })).statusCode).toBe(204);
    await tw.status(minh, sid, "in-progress");
    await tw.amd(minh, sid, "human");
    await tw.status(minh, sid, "completed", { CallDuration: "0" });
    await coord.idle();
    const types = h.types(id).filter((t) => t.startsWith("attempt.") && t !== "attempt.dialing");
    expect(types.filter((t) => t === "attempt.ringing")).toHaveLength(1);
    expect(types.filter((t) => t === "attempt.ended")).toHaveLength(1);
    expect(types).not.toContain("attempt.answered");
    expect(coord.board(id).lanes.find((l) => l.attemptId === minh)?.endedAt).not.toBeNull();
    expect(h.db.prepare("SELECT COUNT(*) n FROM twilio_events WHERE call_sid = ?").get(sid)).toEqual({ n: 5 }); // ringing, completed, meter marker, in-progress, amd: replays not stored
    expect(spend.today().totalUsd).toBeCloseTo(0.0075); // "completed" means answered by Twilio: AMD billed, 0 minutes
  });

  it("meters a finished answered leg once, by started minute", async () => {
    const { tw, minh, sid, spend, repo, id } = await rig();
    await tw.status(minh, sid, "in-progress");
    await tw.amd(minh, sid, "human");
    await tw.status(minh, sid, "completed", { CallDuration: "75" });
    await tw.status(minh, sid, "completed", { CallDuration: "75" });
    expect(spend.today().twilioUsd).toBeCloseTo(2 * 0.084 + 0.0075);
    expect(repo.campaignSpend(id)).toBeCloseTo(2 * 0.084 + 0.0075);
  });

  it("verifies the signature over the full URL, query string included", async () => {
    const { app, minh, sid } = await rig();
    // Signed for another attempt's URL, sent to this one: refused.
    const res = await signedPost(app, `/twilio/status?attempt=${minh}x`, { CallSid: sid, CallStatus: "ringing" });
    expect(res.statusCode).toBe(404); // a valid signature for that URL, but no such leg
    const forged = await app.inject({ method: "POST", url: `/twilio/status?attempt=${minh}`, payload: `CallSid=${sid}&CallStatus=ringing`,
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilio.getExpectedTwilioSignature(TOKEN, `${BASE}/twilio/status?attempt=${minh}x`, { CallSid: sid, CallStatus: "ringing" }) } });
    expect(forged.statusCode).toBe(403);
  });

  it("PF7: a failed handling does not record the key, so Twilio's retry is processed", async () => {
    const { tw, minh, sid, dialer, h } = await rig();
    const orig = dialer.onStatus.bind(dialer);
    let first = true;
    dialer.onStatus = async (...a) => { if (first) { first = false; throw new Error("boom"); } return orig(...a); };
    expect((await tw.status(minh, sid, "ringing")).statusCode).toBe(500);
    expect(h.db.prepare("SELECT COUNT(*) n FROM twilio_events WHERE call_sid = ?").get(sid)).toEqual({ n: 0 });
    expect((await tw.status(minh, sid, "ringing")).statusCode).toBe(204);
    expect(h.db.prepare("SELECT COUNT(*) n FROM twilio_events WHERE call_sid = ?").get(sid)).toEqual({ n: 1 });
  });

  it("a rejected signature records nothing, and the same callback properly signed is then processed", async () => {
    const { app, tw, minh, sid, h } = await rig();
    await app.inject({ method: "POST", url: `/twilio/status?attempt=${minh}`, payload: `CallSid=${sid}&CallStatus=ringing`, headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "bad" } });
    expect(h.db.prepare("SELECT COUNT(*) n FROM twilio_events WHERE call_sid = ?").get(sid)).toEqual({ n: 0 });
    expect((await tw.status(minh, sid, "ringing")).statusCode).toBe(204);
    expect(h.db.prepare("SELECT COUNT(*) n FROM twilio_events WHERE call_sid = ?").get(sid)).toEqual({ n: 1 });
  });

  describe("metering is once per CallSid, from the callback when the dialer forgot the leg", () => {
    const callRow = (r: Awaited<ReturnType<typeof rig>>) => r.repo.createCall({ sandboxId: "demo", callSid: r.sid, role: "candidate", direction: "outbound", personId: null, from: null, to: null, attemptId: r.minh, now: new Date() });

    it("bills a final callback that arrives after the leg was ended by the dialer, once even when delivered twice", async () => {
      const r = await rig();
      callRow(r);
      await r.dialer.hangupKey(r.minh); // cancel end: the dialer forgets the leg and meters nothing
      expect(r.spend.today().totalUsd).toBe(0);
      expect((await r.tw.status(r.minh, r.sid, "completed", { CallDuration: "42" })).statusCode).toBe(204);
      expect(r.spend.today().totalUsd).toBeCloseTo(0.084 + 0.0075);
      expect(r.repo.campaignSpend(r.id)).toBeCloseTo(0.084 + 0.0075);
      expect((await r.tw.status(r.minh, r.sid, "completed", { CallDuration: "42" })).statusCode).toBe(204);
      expect(r.spend.today().totalUsd).toBeCloseTo(0.084 + 0.0075);
    });

    it("answers 404 and meters nothing for a final callback whose CallSid has no call row", async () => {
      const r = await rig();
      await r.dialer.hangupKey(r.minh);
      expect((await r.tw.status(r.minh, r.sid, "completed", { CallDuration: "42" })).statusCode).toBe(404);
      expect(r.spend.today().totalUsd).toBe(0);
    });

    it("a failure after the spend was written does not double-bill Twilio's retry", async () => {
      const r = await rig();
      callRow(r);
      await r.tw.status(r.minh, r.sid, "in-progress");
      await r.tw.amd(r.minh, r.sid, "human");
      const end = r.repo.endCall.bind(r.repo);
      let first = true;
      r.repo.endCall = (...a) => { if (first) { first = false; throw new Error("boom"); } return end(...a); };
      expect((await r.tw.status(r.minh, r.sid, "completed", { CallDuration: "42" })).statusCode).toBe(500);
      const once = r.spend.today().totalUsd;
      expect(once).toBeCloseTo(0.084 + 0.0075);
      expect((await r.tw.status(r.minh, r.sid, "completed", { CallDuration: "42" })).statusCode).toBe(204);
      expect(r.spend.today().totalUsd).toBeCloseTo(once);
      expect(r.repo.isCallEnded(r.repo.findCallBySid(r.sid)!.id)).toBe(true);
    });
  });
});
