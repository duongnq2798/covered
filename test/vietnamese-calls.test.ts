import twilio from "twilio";
import { describe, expect, it, vi } from "vitest";
import { applyDemoCallerLanguage } from "../db/demo-language.js";
import { seedSandbox } from "../db/seed.js";
import { FollowupDispatcher } from "../src/app/followups.js";
import { loadConfig } from "../src/config.js";
import { calloutGreeting } from "../src/conversation/context.js";
import { openingGreeting } from "../src/conversation/lane-lines.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import type { Person } from "../src/domain/types.js";
import { FakeLlm } from "../src/llm/fake.js";
import { calloutSystemPrompt } from "../src/llm/prompts/callout.js";
import { followupSystemPrompt, spokenTimeVi } from "../src/llm/prompts/followup.js";
import { createLogger } from "../src/observability/log.js";
import { callLang, voiceFor, waitLine } from "../src/relay/voices.js";
import { followupKit } from "../src/app/kits/followup-kit.js";
import { gateOnVerdict } from "../src/app/kits/amd-gate.js";
import { EventEmitter } from "node:events";
import { RelaySession } from "../src/relay/session.js";
import { buildServer } from "../src/server.js";
import { buildRelayTwiml } from "../src/telephony/twiml.js";
import { answer, harness } from "./coordination/harness.js";
import { liveTestConfig } from "./support/twilio-driver.js";

const config = loadConfig({});
const AGENCY = "Northfield Home Care";
const lanVi: Person = { id: "cg_lan", sandboxId: "demo", kind: "caregiver", firstName: "Lan", phone: "+84900000001", preferredLanguage: "vi-VN" };

describe("a call's language comes from the person's saved language", () => {
  it("is Vietnamese only for a vi-* saved language; everything else stays English", () => {
    expect(callLang("vi-VN")).toBe("vi");
    expect(callLang("vi")).toBe("vi");
    expect(callLang("en-US")).toBe("en");
    expect(callLang("es-US")).toBe("en");
    expect(callLang(undefined)).toBe("en");
    expect(callLang(null)).toBe("en");
  });

  it("a Vietnamese call listens and speaks vi-VN through Google (the voice spike: Google heard Vietnamese, Deepgram did not)", () => {
    expect(voiceFor("callout", config, "vi")).toMatchObject({ language: "vi-VN", ttsProvider: "Google", voice: "vi-VN-Chirp3-HD-Kore", transcriptionProvider: "Google" });
    expect(voiceFor("followup", config, "vi")).toMatchObject({ language: "vi-VN", transcriptionProvider: "Google", welcomeGreetingInterruptible: "none" });
    expect(voiceFor("callout", config)).toMatchObject({ language: "en-US", ttsProvider: "ElevenLabs", transcriptionProvider: "Deepgram" });
    expect(voiceFor("callout", loadConfig({ TTS_VOICE_VI: "vi-VN-Chirp3-HD-Leda" }), "vi").voice).toBe("vi-VN-Chirp3-HD-Leda");
  });

  it("writes the language, voice and speech recognition into the TwiML", () => {
    const xml = buildRelayTwiml({ wsUrl: "wss://h/relay", actionUrl: "https://h/a", greeting: "Chào", parameters: {}, voice: voiceFor("callout", config, "vi") });
    expect(xml).toContain('language="vi-VN"');
    expect(xml).toContain('ttsProvider="Google"');
    expect(xml).toContain('voice="vi-VN-Chirp3-HD-Kore"');
    expect(xml).toContain('transcriptionProvider="Google"');
    const en = buildRelayTwiml({ wsUrl: "wss://h/relay", actionUrl: "https://h/a", greeting: "Hi", parameters: {}, voice: voiceFor("callout", config) });
    expect(en).toContain('transcriptionProvider="Deepgram"');
  });
});

describe("Vietnamese wording", () => {
  it("greets a Vietnamese caller in Vietnamese and still says it is an AI", () => {
    expect(calloutGreeting(AGENCY, lanVi, "vi")).toBe("Chào Lan, đây là Covered, tổng đài xếp lịch bằng AI của Northfield Home Care. Lan gọi về ca làm phải không?");
    expect(calloutGreeting(AGENCY, lanVi)).toBe("Hi Lan, it's Covered, Northfield Home Care's AI scheduling line. Calling about a shift?");
    expect(openingGreeting(AGENCY, "vi")).toBe("Xin chào, đây là Covered, tổng đài xếp lịch bằng AI của Northfield Home Care.");
  });

  it("tells the model to speak Vietnamese, keeps tool inputs in English, and leaves the English prompt alone", () => {
    for (const p of [calloutSystemPrompt(AGENCY, "vi"), followupSystemPrompt(AGENCY, "vi")]) {
      expect(p).toMatch(/Speak natural spoken Vietnamese for the whole call/);
      expect(p).toMatch(/in English, for the office/);
    }
    expect(calloutSystemPrompt(AGENCY, "vi")).toMatch(/Never call end_call in the same step as report_callout/);
    expect(calloutSystemPrompt(AGENCY, "vi")).toMatch(/"Vâng", "ừ", "đúng rồi"[^\n]*clear yes\. A bare "dạ"/);
    expect(calloutSystemPrompt(AGENCY)).not.toMatch(/Vietnamese/);
    expect(followupSystemPrompt(AGENCY)).not.toMatch(/Vietnamese/);
  });

  it("says times the Vietnamese way", () => {
    const at = (h: number, m = 0) => `2026-12-10T${String(h + 5).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`; // New York is UTC-5 in December
    expect(spokenTimeVi(at(8), "America/New_York")).toBe("8 giờ sáng");
    expect(spokenTimeVi(at(8, 30), "America/New_York")).toBe("8 giờ 30 sáng");
    expect(spokenTimeVi(at(12), "America/New_York")).toBe("12 giờ trưa");
    expect(spokenTimeVi(at(16), "America/New_York")).toBe("4 giờ chiều");
    expect(spokenTimeVi(at(19), "America/New_York")).toBe("7 giờ tối");
    expect(spokenTimeVi("2026-12-11T03:00:00Z", "America/New_York")).toBe("10 giờ đêm");
    expect(spokenTimeVi("2026-12-11T05:00:00Z", "America/New_York")).toBe("12 giờ đêm");
  });
});

describe("the demo caller's saved language (DEMO_CALLER_LANGUAGE)", () => {
  it("sets Lan's language in the demo sandbox, and unset puts English back", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    const lang = () => (db.prepare("SELECT preferred_language AS l FROM caregivers WHERE id = 'cg_lan' AND sandbox_id = 'demo'").get() as { l: string }).l;
    applyDemoCallerLanguage(db, { sandboxId: "demo", language: "vi-VN" });
    expect(lang()).toBe("vi-VN");
    applyDemoCallerLanguage(db, { sandboxId: "demo", language: undefined });
    expect(lang()).toBe("en-US");
  });

  it("accepts only en-US or vi-VN", () => {
    expect(loadConfig({ DEMO_CALLER_LANGUAGE: "vi-VN" }).DEMO_CALLER_LANGUAGE).toBe("vi-VN");
    expect(() => loadConfig({ DEMO_CALLER_LANGUAGE: "fr-FR" })).toThrow();
  });
});

describe("POST /twiml/inbound for a Vietnamese caller", () => {
  const TOKEN = "test_auth_token_0000000000000000";
  const BASE = "https://h.example";
  it("opens the relay in Vietnamese with the Vietnamese greeting", async () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date(), callerPhone: "+84900000001" });
    applyDemoCallerLanguage(db, { sandboxId: "demo", language: "vi-VN" });
    const app = await buildServer({ config: loadConfig({ PUBLIC_BASE_URL: BASE, TWILIO_AUTH_TOKEN: TOKEN }), repo: new Repo(db), llm: new FakeLlm([]), log: createLogger("silent") });
    const params = { CallSid: "CA-vi", From: "+84900000001", To: "+15550000000" };
    const res = await app.inject({
      method: "POST", url: "/twiml/inbound", payload: new URLSearchParams(params).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilio.getExpectedTwilioSignature(TOKEN, `${BASE}/twiml/inbound`, params) },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('language="vi-VN"');
    expect(res.body).toContain('transcriptionProvider="Google"');
    expect(res.body).toContain("Chào Lan, đây là Covered");
  });
});

describe("the callback call to a Vietnamese caller", () => {
  it("greets, says the news and picks the voice in Vietnamese; the family call stays English", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    applyDemoCallerLanguage(h.db, { sandboxId: "demo", language: "vi-VN" });
    const id = h.callout();
    h.db.prepare("UPDATE campaigns SET followup_preference = 'callback' WHERE id = ?").run(id);
    await h.coord.start(id);
    await h.clock.advance(4000);
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    await h.coord.idle();
    const dialer = { placeFollowup: async () => ({ ok: true as const, callSid: "CAfu" }), leaveMessage: async () => {}, setFollowupHandlers: () => {} };
    const d = new FollowupDispatcher({ db: h.db, repo: new Repo(h.db), events: h.events, dialer, config: liveTestConfig(), clock: h.clock, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } });
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    const eventOf = (kind: string) => (h.db.prepare("SELECT event_id FROM followups WHERE kind = ?").get(kind) as { event_id: number }).event_id;

    const callback = d.opening(eventOf("callback"))!;
    expect(callback.lang).toBe("vi");
    expect(callback.greeting).toBe("Xin chào, đây là Covered, tổng đài xếp lịch bằng AI của Northfield Home Care.");
    expect(callback.news).toMatch(/^Covered gọi lại cho Lan đây\. Tin vui: Minh sẽ làm thay ca với bà Alvarez lúc \d{1,2} giờ( \d{2})? (sáng|trưa|chiều|tối|đêm)\.$/);

    // The waiting line ("One moment." in English) is Vietnamese on this call too (live run 2026-12-15: it was English).
    const kit = followupKit({ dispatcher: d, config: liveTestConfig() });
    const session = kit.open({ followupId: eventOf("callback"), role: "followup" } as never, {} as never)!;
    expect(session.fillerLine).toBe("Dạ, chờ em một chút nhé.");

    const family = d.opening(eventOf("family"))!;
    expect(family.lang ?? "en").toBe("en");
    expect(family.news).toMatch(/^Sofia, Lan can't make it/);
  });
});

describe("the waiting line follows the call's language", () => {
  it("is English or Vietnamese", () => {
    expect(waitLine("en")).toBe("One moment.");
    expect(waitLine("vi")).toBe("Dạ, chờ em một chút nhé.");
  });

  it("the answering-machine gate says the call's own waiting line while a person waits for the verdict", async () => {
    vi.useFakeTimers();
    try {
      const said: string[] = [];
      const engine = { handleUtterance: vi.fn(async () => {}), dispose: vi.fn(), speakLine: vi.fn() } as never;
      let verdict!: (v: "human") => void;
      const wait = new Promise<"human">((r) => { verdict = r; });
      gateOnVerdict(engine, { say: (t: string) => { said.push(t); } } as never, { known: () => false, wait: () => wait, onHuman: () => {} }, { firstLine: null, fillerLine: "Dạ, chờ em một chút nhé." });
      void (engine as { handleUtterance: (t: string) => Promise<void> }).handleUtterance("alo");
      await vi.advanceTimersByTimeAsync(1600);
      expect(said).toEqual(["Dạ, chờ em một chút nhé."]);
      verdict("human");
    } finally { vi.useRealTimers(); }
  });
});

describe("relay frames are logged without their words (live run 2026-12-15: Lan's reply never showed up)", () => {
  it("logs each caller frame's type, whether it is final, and its length, never the text", async () => {
    class Sock extends EventEmitter { send() {} close() { this.emit("close"); } frame(o: unknown) { this.emit("message", Buffer.from(JSON.stringify(o))); } }
    const socket = new Sock();
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    new RelaySession({ socket: socket as never, log, createEngine: async () => ({ greeting: "", handleUtterance: async () => {}, interrupt: () => {}, dispose: () => {} }) as never });
    socket.frame({ type: "setup", sessionId: "VX1", callSid: "CA1", customParameters: { callId: "call_x" } });
    await new Promise((r) => setTimeout(r, 5));
    socket.frame({ type: "prompt", voicePrompt: "Dạ em cảm ơn", lang: "vi-VN", last: true });
    socket.frame({ type: "interrupt", utteranceUntilInterrupt: "Covered gọi", durationUntilInterruptMs: 900 });
    const frames = log.info.mock.calls.filter((c) => c[1] === "relay frame").map((c) => c[0]);
    expect(frames).toEqual([
      { callId: "call_x", frame: "prompt", last: true, chars: 12, lang: "vi-VN", grows: null },
      { callId: "call_x", frame: "interrupt", last: null, chars: 11, lang: null, grows: null },
    ]);
    expect(JSON.stringify(log.info.mock.calls)).not.toContain("cảm ơn");
  });
});

describe("a reseed clears the demo's follow-up calls (live run 2026-12-15: try 1's Dana row outlived the reseed)", () => {
  it("leaves no follow-up rows of the reseeded sandbox, and keeps other sandboxes' rows", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    const add = (sb: string, id: number) => db.prepare("INSERT INTO followups (event_id, sandbox_id, campaign_id, kind, to_name, line, status, created_at, updated_at) VALUES (?, ?, ?, 'scheduler', 'Dana', 'l', 'failed', 't', 't')").run(id, sb, `cmp_${id}`);
    add("demo", 9001);
    add("run_other", 9002);
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    expect(db.prepare("SELECT sandbox_id FROM followups").all()).toEqual([{ sandbox_id: "run_other" }]);
  });
});
