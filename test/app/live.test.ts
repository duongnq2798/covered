import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { buildLive } from "../../src/app/live.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { loadConfig } from "../../src/config.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { liveTestConfig, TwilioDriver } from "../support/twilio-driver.js";

const NOW = new Date("2026-12-10T10:02:00Z");

const callout = (db: ReturnType<typeof openDb>) => {
  const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
  if (!r.ok) throw new Error(r.error);
  return r.campaign.id;
};

describe("buildLive", () => {
  it("fake telephony: a SIM run fills the shift, labelled sim, with spend metered", async () => {
    const db = openDb(":memory:");
    const clock = new ManualClock(NOW);
    const live = await buildLive(loadConfig({ TELEPHONY: "fake" }), { db, clock, llm: new FakeLlm([]), log: createLogger("silent") });
    const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error(r.error);
    await live.coordinator.start(r.campaign.id);
    for (let i = 0; i < 20; i++) await clock.advance(2000);
    await live.coordinator.idle();
    expect(live.coordinator.board(r.campaign.id)).toMatchObject({ status: "FILLED", source: "sim" });
    expect((await live.app.inject("/api/status")).json()).toMatchObject({ spendMetered: true, spendToday: { ceilingUsd: 5 } });
    expect(live.dispatcher).toBeNull();
    await live.stop();
  });

  it("twilio telephony: dials through the REST seam with signed URLs, labelled live", async () => {
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const live = await buildLive(liveTestConfig(), { db, clock: new ManualClock(NOW), rest, llm: new FakeLlm([]), log: createLogger("silent"), startWaitMs: 50 });
    const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error(r.error);
    expect(await live.coordinator.start(r.campaign.id)).toEqual({ calling: ["Minh", "Grace", "Rosa"] });
    expect(rest.created.map((c) => c.to)).toEqual(["+15550100002", "+15550100004", "+15550100003"]);
    expect(rest.created[0]!.url).toMatch(/^https:\/\/h\.example\/twiml\/outbound\?attempt=/);
    expect(live.coordinator.board(r.campaign.id).source).toBe("live");
    const unsigned = await live.app.inject({ method: "POST", url: "/twilio/status?attempt=x", payload: "CallSid=CA1&CallStatus=ringing", headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(unsigned.statusCode).toBe(403);
    await live.stop();
  });

  it("twilio telephony: a candidate leg gets its relay TwiML, and a machine verdict goes through the lane hub to the voicemail", async () => {
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const live = await buildLive(liveTestConfig(), { db, clock: new ManualClock(NOW), rest, llm: new FakeLlm([]), log: createLogger("silent"), startWaitMs: 50 });
    const id = callout(db);
    await live.coordinator.start(id);
    const minh = live.coordinator.board(id).lanes.find((l) => l.firstName === "Minh")!.attemptId;
    const sid = rest.sidFor(minh);
    const twilio = new TwilioDriver(live.app);
    const twiml = await twilio.outbound(minh, sid, "+15550100002");
    expect(twiml.body).toContain("<ConversationRelay");
    expect(twiml.body).toContain('welcomeGreeting="Hi, this is Covered, the AI scheduling line for Northfield Home Care."');
    expect((await twilio.status(minh, sid, "in-progress")).statusCode).toBe(204);
    expect((await twilio.amd(minh, sid, "machine_end_beep")).statusCode).toBe(204);
    await vi.waitFor(() => expect(rest.updates.some((u) => u.sid === sid && "twiml" in u.update)).toBe(true));
    const vm = rest.updates.find((u) => u.sid === sid && "twiml" in u.update)!.update as { twiml: string };
    expect(vm.twiml).toContain("<Say");
    expect(vm.twiml).not.toMatch(/Alvarez/);
    expect((await twilio.status(minh, sid, "completed", { CallDuration: "40" })).statusCode).toBe(204);
    await live.coordinator.idle();
    expect(live.coordinator.board(id).lanes.find((l) => l.attemptId === minh)?.endedAt).toBeTruthy();
    // The leg is metered from its final callback: one started minute plus AMD.
    expect((await live.app.inject("/api/status")).json().spendToday.twilioUsd).toBeGreaterThan(0);
    await live.stop();
  });

  it("twilio telephony: the ring backstop waits past the AMD fallback, so an answered leg is not cut before its verdict", async () => {
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const clock = new ManualClock(NOW);
    const live = await buildLive(liveTestConfig(), { db, clock, rest, llm: new FakeLlm([]), log: createLogger("silent"), startWaitMs: 50 });
    const id = callout(db);
    await live.coordinator.start(id);
    const lane = (name: string) => live.coordinator.board(id).lanes.find((l) => l.firstName === name)!;
    const [minh, grace] = [lane("Minh").attemptId, lane("Grace").attemptId];
    const twilio = new TwilioDriver(live.app);
    for (const a of [minh, grace]) await twilio.status(a, rest.sidFor(a), "ringing");
    await clock.advance(25_000); // both answer at the ring timeout; AMD (DetectMessageEnd) waits for the beep
    for (const a of [minh, grace]) await twilio.status(a, rest.sidFor(a), "in-progress");
    await clock.advance(34_000); // 59 s after the dial: Minh's verdict comes 34 s after the answer
    await live.coordinator.idle();
    expect(lane("Minh").endedAt).toBeNull();
    expect(lane("Grace").endedAt).toBeNull();
    expect((await twilio.amd(minh, rest.sidFor(minh), "human")).statusCode).toBe(204);
    await live.coordinator.idle();
    expect(lane("Minh").answeredAt).toBeTruthy();
    // Grace's verdict never comes: the backstop (dial + ring timeout + 35 s fallback + 10 s) still ends her leg.
    await clock.advance(12_000);
    await live.coordinator.idle();
    expect(lane("Grace")).toMatchObject({ state: "no_response", endedAt: expect.any(String) });
    expect(rest.updates).toContainEqual({ sid: rest.sidFor(grace), update: { status: "completed" } });
    expect(lane("Minh").endedAt).toBeNull();
    expect(rest.updates.some((u) => u.sid === rest.sidFor(minh))).toBe(false);
    await live.stop();
  });

  it("twilio telephony: a scheduler call with nothing left to say ends with one polite line, and leaves no voicemail", async () => {
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const live = await buildLive(liveTestConfig({ DAILY_SPEND_CEILING_USD: "0" }), { db, clock: new ManualClock(NOW), rest, llm: new FakeLlm([]), log: createLogger("silent"), startWaitMs: 50 });
    const id = callout(db);
    await live.coordinator.start(id);
    await vi.waitFor(() => expect(rest.created.some((c) => c.url.includes("followup="))).toBe(true));
    const leg = rest.created.find((c) => c.url.includes("followup="))!;
    const fid = Number(new URL(leg.url).searchParams.get("followup"));
    // Dana's phone rings; meanwhile the campaign ends (here Lan cancels), so nothing needs Dana by the time she answers.
    await live.coordinator.cancel({ campaignId: id, caregiverId: "cg_lan" });
    const twilio = new TwilioDriver(live.app);
    const twiml = (await twilio.outbound(`fu:${fid}`, leg.sid, leg.to)).body;
    expect(twiml).not.toContain("<ConversationRelay");
    expect(twiml).toMatch(/<Say[^>]*>Hi, this is Covered, the AI scheduling line for Northfield Home Care\. Nothing needs you right now, so I&apos;ll let you go\.<\/Say><Hangup\/>/);
    expect(live.dispatcher!.row(fid)?.status).toBe("skipped"); // the one-per-campaign slot is not used up
    await twilio.status(`fu:${fid}`, leg.sid, "in-progress");
    await twilio.amd(`fu:${fid}`, leg.sid, "machine_end_beep");
    expect(rest.updates.filter((u) => u.sid === leg.sid)).toEqual([]); // the polite line is not replaced by "a shift needs you"
    await live.stop();
  });

  it("twilio telephony: the spend gate stops the wave, yet the scheduler is still called (follow-ups never blocked) and metered", async () => {
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const live = await buildLive(liveTestConfig({ DAILY_SPEND_CEILING_USD: "0" }), { db, clock: new ManualClock(NOW), rest, llm: new FakeLlm([]), log: createLogger("silent"), startWaitMs: 50 });
    const id = callout(db);
    await live.coordinator.start(id);
    expect(live.coordinator.board(id)).toMatchObject({ status: "ESCALATED", escalation: { reason: "spend_ceiling" } });
    expect(rest.created.some((c) => c.url.includes("attempt="))).toBe(false);
    await vi.waitFor(() => expect(rest.created.some((c) => c.url.includes("followup="))).toBe(true));
    const leg = rest.created.find((c) => c.url.includes("followup="))!;
    expect(leg.to).toBe("+15550100009");
    const fid = Number(new URL(leg.url).searchParams.get("followup"));
    const twilio = new TwilioDriver(live.app);
    // boardOf is wired: the scheduler's opening is computed from the campaign's board, not a hang-up.
    const twiml = await twilio.outbound(`fu:${fid}`, leg.sid, leg.to);
    expect(twiml.body).toContain("<ConversationRelay");
    expect(twiml.body).toContain('welcomeGreeting="Hi, this is Covered, the AI scheduling line for Northfield Home Care."');
    expect(new Repo(db).findCallBySid(leg.sid)).toMatchObject({ role: "scheduler", sandboxId: "demo", followupId: fid });
    await twilio.status(`fu:${fid}`, leg.sid, "in-progress");
    await twilio.status(`fu:${fid}`, leg.sid, "completed", { CallDuration: "70" });
    expect((await live.app.inject("/api/status")).json().spendToday).toMatchObject({ ceilingUsd: 0 });
    expect((await live.app.inject("/api/status")).json().spendToday.twilioUsd).toBeGreaterThan(0);
    await live.stop();
  });

  it("twilio telephony: refuses unsafe settings itself, before it seeds, dials or builds anything, naming settings never values", async () => {
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const build = buildLive(liveTestConfig({ VALIDATE_TWILIO_SIGNATURE: "false" }), { db, clock: new ManualClock(NOW), rest, llm: new FakeLlm([]), log: createLogger("silent") });
    await expect(build).rejects.toThrow(/VALIDATE_TWILIO_SIGNATURE must stay true/);
    await expect(build).rejects.not.toThrow(/test-auth-token|ACtest/);
    expect(rest.created).toEqual([]);
    expect(rest.updates).toEqual([]);
    expect(new Repo(db).sandboxExists("demo")).toBe(false);
  });

  it("twilio telephony: an existing demo sandbox gets the owner's phones at boot, and the log names the people, never a number", async () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const rest = new FakeTwilioRest();
    const lines: string[] = [];
    const log = pino({ level: "info" }, { write: (l: string) => { lines.push(l); } });
    const phones = { DEMO_CALLER_PHONE: "+84900000001", DEMO_PHONE_MINH: "+84900000002", DEMO_PHONE_GRACE: "+84900000004", DEMO_PHONE_ROSA: "+84900000003" };
    const live = await buildLive(liveTestConfig(phones), { db, clock: new ManualClock(NOW), rest, llm: new FakeLlm([]), log, startWaitMs: 50 });
    await live.coordinator.start(callout(db));
    expect(rest.created.map((c) => c.to)).toEqual(["+84900000002", "+84900000004", "+84900000003"]);
    const named = lines.map((l) => JSON.parse(l) as { msg: string; people?: string[] }).find((l) => l.msg === "demo people on real phones");
    expect(named?.people).toEqual(["Lan", "Minh", "Rosa", "Grace"]);
    expect(lines.join("\n")).not.toMatch(/8490000000/);
    await live.stop();
  });

  it("refuses to start when two demo people share a number, naming the settings", async () => {
    const build = buildLive(loadConfig({ TELEPHONY: "fake", DEMO_PHONE_MINH: "+84900000002", DEMO_PHONE_ROSA: "+84900000002" }), {
      db: openDb(":memory:"), clock: new ManualClock(NOW), llm: new FakeLlm([]), log: createLogger("silent"),
    });
    await expect(build).rejects.toThrow(/DEMO_PHONE_MINH and DEMO_PHONE_ROSA/);
  });

  it("passes serverDeps through to the server, so the web track can add its own deps without editing live.ts", async () => {
    const live = await buildLive(loadConfig({ TELEPHONY: "fake" }), {
      db: openDb(":memory:"), clock: new ManualClock(NOW), llm: new FakeLlm([]), log: createLogger("silent"), serverDeps: { version: "9.9.9-test" },
    });
    expect((await live.app.inject("/api/status")).json()).toMatchObject({ version: "9.9.9-test" });
    await live.stop();
  });
});

describe("main.ts", () => {
  it("refuses to start TELEPHONY=twilio with unsafe settings, naming them and never printing secret values", () => {
    const env: Record<string, string> = {
      // No .env from the working copy: only what this test sets.
      DOTENV_CONFIG_PATH: join(tmpdir(), "covered-no-such-env-file"),
      TELEPHONY: "twilio", TWILIO_ACCOUNT_SID: "ACsecretsid0001", TWILIO_AUTH_TOKEN: "secret-token-0002",
      TWILIO_PHONE_NUMBER: "+15550001111", PUBLIC_BASE_URL: "http://localhost:8080", VALIDATE_TWILIO_SIGNATURE: "false",
      // A directory cannot be opened as a database: if the guard ever let this through, startup fails before any port opens.
      DB_PATH: tmpdir(), LOG_LEVEL: "info",
    };
    for (const k of ["PATH", "Path", "SystemRoot", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k]!;
    const run = spawnSync(process.execPath, ["--import", "tsx", "src/main.ts"], { cwd: process.cwd(), env, encoding: "utf8", timeout: 20_000 });
    const out = `${run.stdout}${run.stderr}`;
    expect(run.status).toBe(1);
    expect(out).toMatch(/PUBLIC_BASE_URL must be https/);
    expect(out).toMatch(/VALIDATE_TWILIO_SIGNATURE must stay true/);
    expect(out).toMatch(/refusing to start with TELEPHONY=twilio/);
    expect(out).not.toContain("secret-token-0002");
    expect(out).not.toContain("ACsecretsid0001");
    expect(out).not.toMatch(/listening/);
  }, 30_000);
});
