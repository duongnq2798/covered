import formbody from "@fastify/formbody";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { Repo } from "../../src/domain/repo.js";
import { registerOutboundTwiml } from "../../src/telephony/outbound.js";
import { harness } from "../coordination/harness.js";
import { fakeSid } from "../../src/telephony/fake-twilio-rest.js";
import { liveTestConfig, TwilioDriver } from "../support/twilio-driver.js";

async function rig() {
  const h = harness();
  const id = h.callout();
  await h.coord.start(id);
  const repo = new Repo(h.db);
  const app = Fastify();
  await app.register(formbody);
  registerOutboundTwiml(app, {
    config: liveTestConfig(), repo, now: () => h.clock.now(),
    shiftOf: (cid) => { const s = h.coord.board(cid).shift; return s ? { clientName: s.clientName, startAt: s.startAt } : null; },
    followupCall: (fid) => (fid === 7 ? { sandboxId: "demo", role: "family", personId: null, greeting: "Hi, this is Covered, the AI scheduling line for Northfield Home Care.", news: "Sofia, Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m." } : null),
  });
  return { h, id, repo, app, twilio: new TwilioDriver(app), minh: h.attemptOf(id, "Minh") };
}

describe("POST /twiml/outbound", () => {
  it("creates the candidate call row before answering, and carries callId and attemptId to the relay", async () => {
    const { twilio, minh, repo } = await rig();
    const res = await twilio.outbound(minh, fakeSid(1), "+15550100002");
    expect(res.statusCode).toBe(200);
    const call = repo.findCallBySid(fakeSid(1))!;
    expect(call).toMatchObject({ role: "candidate", direction: "outbound", personId: "cg_minh", attemptId: minh });
    expect(res.body).toContain(`<Parameter name="callId" value="${call.id}"/>`);
    expect(res.body).toContain(`<Parameter name="attemptId" value="${minh}"/>`);
    // The greeting plays before the AMD verdict: the AI disclosure, and no name, client, time or address (ruling I2).
    expect(res.body).toContain('welcomeGreeting="Hi, this is Covered, the AI scheduling line for Northfield Home Care."');
    expect(res.body).not.toMatch(/Minh|Alvarez|a\.m\.|today|Street|Ave|Rd\b/);
  });

  it("reuses the row on a replay, and hangs up on a decided attempt or a follow-up no longer owed", async () => {
    const { twilio, minh, repo, h } = await rig();
    await twilio.outbound(minh, fakeSid(1), "+15550100002");
    await twilio.outbound(minh, fakeSid(1), "+15550100002");
    expect(h.db.prepare("SELECT COUNT(*) n FROM calls WHERE call_sid = ?").get(fakeSid(1))).toEqual({ n: 1 });
    h.db.prepare("UPDATE attempts SET status = 'declined' WHERE id = ?").run(minh);
    expect((await twilio.outbound(minh, fakeSid(2), "+15550100002")).body).toContain("<Hangup/>");
    expect((await twilio.outbound("fu:8", fakeSid(3), "+15550100040")).body).toContain("<Hangup/>");
    expect(repo.findCallBySid(fakeSid(3))).toBeNull();
  });

  it("serves a family follow-up with role family and its followup id", async () => {
    const { twilio, repo } = await rig();
    const res = await twilio.outbound("fu:7", fakeSid(4), "+15550100040");
    expect(res.body).toContain('welcomeGreeting="Hi, this is Covered, the AI scheduling line for Northfield Home Care."');
    expect(res.body).not.toMatch(/Sofia|Lan|Minh|Alvarez/); // the news waits for the verdict
    expect(repo.findCallBySid(fakeSid(4))).toMatchObject({ role: "family", followupId: 7, attemptId: null });
  });

  it("serves a candidate leg of a sandbox other than the demo one, taking the sandbox from the attempt's campaign", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    const repo = new Repo(h.db);
    const app = Fastify();
    await app.register(formbody);
    // The process's demo sandbox is another one: this campaign is, say, a judge's or an agency's.
    registerOutboundTwiml(app, {
      config: liveTestConfig({ DEMO_SANDBOX_ID: "showcase" }), repo, now: () => h.clock.now(),
      shiftOf: (cid) => { const s = h.coord.board(cid).shift; return s ? { clientName: s.clientName, startAt: s.startAt } : null; },
    });
    const minh = h.attemptOf(id, "Minh");
    const res = await new TwilioDriver(app).outbound(minh, fakeSid(5), "+15550100002");
    expect(res.body).not.toContain("<Hangup/>");
    expect(res.body).toContain("<ConversationRelay");
    expect(repo.findCallBySid(fakeSid(5))).toMatchObject({ sandboxId: "demo", role: "candidate", attemptId: minh });
    expect((await new TwilioDriver(app).outbound("att_unknown", fakeSid(6), "+15550100002")).body).toContain("<Hangup/>");
  });

  it("refuses an unsigned request", async () => {
    const { app, minh } = await rig();
    expect((await app.inject({ method: "POST", url: `/twiml/outbound?attempt=${minh}`, payload: "CallSid=CA1", headers: { "content-type": "application/x-www-form-urlencoded" } })).statusCode).toBe(403);
  });
});
