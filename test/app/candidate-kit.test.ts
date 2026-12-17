import { afterEach, describe, expect, it, vi } from "vitest";
import { makeEngineFactory } from "../../src/app/callout-engine.js";
import { candidateKit } from "../../src/app/kits/candidate-kit.js";
import { LaneHub } from "../../src/app/lane-hub.js";
import { Repo } from "../../src/domain/repo.js";
import type { SetupMessage } from "../../src/relay/protocol.js";
import { voiceFor } from "../../src/relay/voices.js";
import { harness } from "../coordination/harness.js";
import { fakeSid } from "../../src/telephony/fake-twilio-rest.js";
import { ScriptLlm, type ScriptStep } from "../../src/llm/script.js";
import { liveTestConfig } from "../support/twilio-driver.js";

/** The engine stores each tool result as JSON text inside the item, so read it back rather than matching the escaped string. */
const wonIn = (item: unknown): boolean => {
  const it = item as { kind?: string; results?: { content: string }[] } | undefined;
  return it?.kind === "tool_results" && (it.results ?? []).some((r) => (JSON.parse(r.content) as { data?: { result?: string } }).data?.result === "won");
};

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

async function rig(steps: ScriptStep[], o: { hub?: unknown } = {}) {
  const h = harness();
  const id = h.callout();
  await h.coord.start(id);
  const minh = h.attemptOf(id, "Minh");
  const repo = new Repo(h.db);
  const config = liveTestConfig();
  const callId = repo.createCall({ sandboxId: "demo", callSid: fakeSid(1), role: "candidate", direction: "outbound", personId: "cg_minh", from: null, to: null, attemptId: minh, now: h.clock.now() });
  const hub = new LaneHub({ dialer: { leaveMessage: async () => {}, hangup: async () => {} }, agency: config.AGENCY_NAME, voice: voiceFor("candidate", config), log });
  hub.bindCoordinator(h.coord);
  const hubForKit = (o.hub ?? hub) as LaneHub;
  const usage: number[] = [];
  const factory = makeEngineFactory({
    repo, config, llm: new ScriptLlm([]), log, llmFor: () => new ScriptLlm(steps),
    kits: { candidate: candidateKit({ repo, config, coordinator: h.coord, hub: hubForKit, now: () => h.clock.now() }) },
    onUsage: (_s, u) => usage.push(u.outputTokens),
  });
  const said: string[] = [];
  const setup = { type: "setup", sessionId: "VX1", callSid: fakeSid(1), customParameters: { callId, role: "candidate", attemptId: minh } } as SetupMessage;
  const control = { closeWith: vi.fn(), callSid: fakeSid(1) };
  const verdict = (by: "human" | "machine") => hub.onAnswered({ attemptId: minh, campaignId: id, sandboxId: "demo", caregiverId: "cg_minh", firstName: "Minh", by, playedByAi: true });
  return { h, id, minh, repo, hub, callId, verdict, factory, setup, control, said, usage, speaker: { say: (t: string) => { if (t) said.push(t); } } };
}

describe("candidate kit", () => {
  it("books on a clear yes, then shows the opening, the yes, the tool and the reply on the lane", async () => {
    const r = await rig([
      { toolCalls: [{ id: "t1", name: "accept_shift", input: {} }], usage: { inputTokens: 900, outputTokens: 12 } },
      (items) => ({ text: [wonIn(items.at(-1)) ? "You're booked. Thank you so much!" : "Sorry."], usage: { inputTokens: 950, outputTokens: 9 } }),
    ]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    expect(engine).not.toBeNull();
    await r.verdict("human");
    await engine!.handleUtterance("Yes, I can do it.");
    await r.h.coord.idle();
    expect(r.h.types(r.id)).toContain("shift.filled");
    const lane = r.h.events.forCampaign(r.id).flatMap((e) => {
      if (e.type === "attempt.turn" && e.attemptId === r.minh) return [`${e.speaker}: ${e.text}`];
      if (e.type === "attempt.tool" && e.attemptId === r.minh) return [`tool ${e.name} ${e.summary}`];
      return [];
    });
    expect(lane).toEqual([
      "agent: Hi, this is Covered, the AI scheduling line for Northfield Home Care.",
      "agent: Minh, you've worked with Mrs. Alvarez before: can you take a shift there today at 8 a.m.?",
      "person: Yes, I can do it.",
      "tool accept_shift won",
      "agent: You're booked. Thank you so much!",
    ]);
    expect(r.usage).toEqual([12, 9]);
  });

  it("tells Claude when the shift ends and how long it is, so 'how long is the visit?' gets a true answer", async () => {
    let facts = "";
    const r = await rig([
      (items) => {
        facts = JSON.stringify(items);
        return { text: ["It's four hours, until 12 p.m."] };
      },
    ]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    await r.verdict("human");
    await engine!.handleUtterance("How long is the visit?");
    // Lan's shift with Mrs. Alvarez is 8 a.m. to 12 p.m. in the seed.
    expect(facts).toContain("Shift: today at 8 a.m. until 12 p.m. (4 hours)");
  });

  it("refuses a relay for a decided attempt, a CallSid mismatch, or a second session", async () => {
    const r = await rig([]);
    expect(await r.factory({ ...r.setup, callSid: fakeSid(9) }, r.speaker, () => {}, r.control)).toBeNull();
    expect(await r.factory(r.setup, r.speaker, () => {}, r.control)).not.toBeNull();
    expect(await r.factory(r.setup, r.speaker, () => {}, r.control)).toBeNull();
    r.h.db.prepare("UPDATE attempts SET status = 'declined' WHERE id = ?").run(r.minh);
    const fresh = await rig([]);
    fresh.h.db.prepare("UPDATE attempts SET status = 'declined' WHERE id = ?").run(fresh.minh);
    expect(await fresh.factory(fresh.setup, fresh.speaker, () => {}, fresh.control)).toBeNull();
  });
});

const laneOf = (r: Awaited<ReturnType<typeof rig>>) => r.h.events.forCampaign(r.id).flatMap((e) => {
  if (e.type === "attempt.turn" && e.attemptId === r.minh) return [`${e.speaker}: ${e.text}`];
  if (e.type === "attempt.tool" && e.attemptId === r.minh) return [`tool ${e.name}`];
  return [];
});

describe("candidate kit: the AMD verdict gates the conversation", () => {
  it("voicemail words before a machine verdict: not a turn, not recorded, no tool runs", async () => {
    const llm: ScriptStep[] = [{ toolCalls: [{ id: "t1", name: "decline_shift", input: { reason: "not available" } }] }];
    const r = await rig(llm);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    const heard = engine!.handleUtterance("Hi, you've reached Minh. I'm not available, leave a message.");
    await r.verdict("machine");
    await heard;
    await r.h.coord.idle();
    expect(laneOf(r).filter((x) => !x.startsWith("agent"))).toEqual([]);
    expect(r.repo.lastTurn(r.callId)).toBeNull();
    expect(r.h.types(r.id)).not.toContain("attempt.outcome");
    expect(r.h.db.prepare("SELECT status FROM attempts WHERE id = ?").get(r.minh)).not.toEqual({ status: "declined" });
  });

  it("a yes before the human verdict waits for it, is then recorded, and accept runs", async () => {
    const r = await rig([
      { toolCalls: [{ id: "t1", name: "accept_shift", input: {} }] },
      { text: ["You're booked."] },
    ]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    const heard = engine!.handleUtterance("Yes I can take it");
    await new Promise((x) => setTimeout(x, 20));
    expect(laneOf(r).filter((x) => x.startsWith("person"))).toEqual([]);
    expect(r.h.types(r.id)).not.toContain("shift.filled");
    await r.verdict("human");
    await heard;
    await r.h.coord.idle();
    expect(laneOf(r)).toContain("person: Yes I can take it");
    expect(r.h.types(r.id)).toContain("shift.filled");
  });
});

const OFFER = "Minh, you've worked with Mrs. Alvarez before: can you take a shift there today at 8 a.m.?";

describe("candidate kit: the offer (name, client, time) is spoken only after AMD says a person is there (ruling I2)", () => {
  it("a machine verdict after the greeting never produces the offer: not spoken, not on the lane, not in the history", async () => {
    const r = await rig([{ text: ["Should never be said."] }]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    expect(r.said).toEqual([]);
    const heard = engine!.handleUtterance("Hi, you've reached Minh. Leave a message.");
    await r.verdict("machine");
    await heard;
    await r.h.coord.idle();
    expect(r.said.join(" ")).not.toMatch(/Alvarez|8 a\.m\.|Minh/);
    expect(laneOf(r)).toEqual(["agent: Hi, this is Covered, the AI scheduling line for Northfield Home Care.", "agent: Hi, this is Covered, the AI scheduling line for Northfield Home Care, with a question about a shift. Please call us back."]);
    expect(JSON.stringify(engine!.items)).not.toContain("Alvarez before");
  });

  it("a human verdict produces the offer once, before the words the person said while AMD listened", async () => {
    const r = await rig([{ text: ["Great, so is that a yes?"] }]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    const heard = engine!.handleUtterance("Hello, is this about a shift?");
    await r.verdict("human");
    await r.verdict("human"); // a duplicate verdict says nothing more
    await heard;
    await r.h.coord.idle();
    expect(r.said).toEqual([OFFER, "Great, so is that a yes?"]);
    expect(laneOf(r)).toEqual([
      "agent: Hi, this is Covered, the AI scheduling line for Northfield Home Care.",
      `agent: ${OFFER}`,
      "person: Hello, is this about a shift?",
      "agent: Great, so is that a yes?",
    ]);
    // The model sees what the caller heard: the greeting, the offer, then their words.
    expect(engine!.items.slice(1, 4)).toEqual([
      { kind: "assistant", spoken: "Hi, this is Covered, the AI scheduling line for Northfield Home Care.", toolCalls: [] },
      { kind: "assistant", spoken: OFFER, toolCalls: [] },
      { kind: "user", text: "Hello, is this about a shift?" },
    ]);
    expect(r.repo.lastTurn(r.callId)?.spoken).toBe("Great, so is that a yes?");
  });

  it("a bare greeting said while AMD listened is answered by the offer itself, not by a second reply", async () => {
    const r = await rig([{ text: ["Should never be said."] }]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    const heard = engine!.handleUtterance("Hello?");
    await r.verdict("human");
    await heard;
    await r.h.coord.idle();
    expect(r.said).toEqual([OFFER]);
    expect(laneOf(r)).toContain("person: Hello?");
  });

  it("a verdict that beat the relay: the offer follows the greeting as soon as the session binds", async () => {
    const r = await rig([]);
    await r.verdict("human");
    await r.factory(r.setup, r.speaker, () => {}, r.control);
    await r.h.coord.idle();
    expect(r.said).toEqual([OFFER]);
    expect(laneOf(r)).toEqual(["agent: Hi, this is Covered, the AI scheduling line for Northfield Home Care.", `agent: ${OFFER}`]);
  });

  it("a silence check queued while AMD listened is answered by the offer itself, not by an \"are you there?\" after it", async () => {
    const r = await rig([{ text: ["Are you still there?"] }]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    const check = engine!.handleUtterance("[the caller has been silent for a while: briefly check they are still there]", { synthetic: true });
    await r.verdict("human");
    await check;
    expect(r.said).toEqual([OFFER]);
  });

  it("no verdict by the fallback counts as a person: the offer is spoken", async () => {
    const r = await rig([]);
    const config = liveTestConfig();
    const factory = makeEngineFactory({
      repo: r.repo, config, llm: new ScriptLlm([]), log, llmFor: () => new ScriptLlm([]),
      kits: { candidate: candidateKit({ repo: r.repo, config, coordinator: r.h.coord, hub: r.hub, now: () => r.h.clock.now(), verdictMs: 30 }) },
    });
    await factory(r.setup, r.speaker, () => {}, r.control);
    await vi.waitFor(() => expect(r.said).toEqual([OFFER]));
  });
});

describe("candidate kit: a lane the coordinator already decided hears the wrap-up line", () => {
  it("a lane still dialing with its relay attached is wrapped up when the campaign closes", async () => {
    const r = await rig([]);
    await r.factory(r.setup, r.speaker, () => {}, r.control);
    await r.h.coord.cancel({ campaignId: r.id, caregiverId: "cg_lan" });
    await r.h.coord.idle();
    expect(r.control.closeWith).toHaveBeenCalledTimes(1);
    expect(r.control.closeWith.mock.calls[0]![0]).toContain("isn't needed anymore");
  });

  it("a relay that connects after the lane was decided gets the wrap-up line, not the offer", async () => {
    const r = await rig([]);
    await r.h.coord.cancel({ campaignId: r.id, caregiverId: "cg_lan" });
    await r.h.coord.idle();
    // The hang-up has not landed yet: the attempt row still reads dialing when the relay connects.
    r.h.db.prepare("UPDATE attempts SET status = 'dialing', ended_at = NULL WHERE id = ?").run(r.minh);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    expect(engine).not.toBeNull();
    expect(r.control.closeWith).toHaveBeenCalledTimes(1);
    expect(r.control.closeWith.mock.calls[0]![0]).toContain("isn't needed anymore");
  });
});

describe("candidate kit: a failed setup leaves nothing behind", () => {
  it("bound throwing is refused, frees the call and the hub entry, and a retry can bind", async () => {
    let first = true;
    const forgot: string[] = [];
    const stub = { register: async () => { if (first) { first = false; throw new Error("boom"); } return true; }, forget: (id: string) => { forgot.push(id); } };
    const r = await rig([], { hub: stub });
    expect(await r.factory(r.setup, r.speaker, () => {}, r.control)).toBeNull();
    expect(forgot).toEqual([r.minh]);
    expect(await r.factory(r.setup, r.speaker, () => {}, r.control)).not.toBeNull();
  });

  it("a lane the hub refuses (the machine verdict came first) never runs: the session is refused and logged", async () => {
    const r = await rig([{ text: ["Should never be said."] }]);
    await r.verdict("machine");
    log.error.mockClear();
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    expect(engine).toBeNull();
    expect(log.error).toHaveBeenCalledWith(expect.objectContaining({ callId: r.callId, role: "candidate" }), "role session setup failed");
    expect(r.hub.size).toBe(1); // the machine entry is kept, so a later relay is refused too
    expect(await r.factory(r.setup, r.speaker, () => {}, r.control)).toBeNull();
    expect(r.said).toEqual([]);
  });

  it("a refused register does not free the hub entry it does not own", async () => {
    const forgot: string[] = [];
    const stub = { register: async () => false, forget: (id: string) => { forgot.push(id); } };
    const r = await rig([], { hub: stub });
    expect(await r.factory(r.setup, r.speaker, () => {}, r.control)).toBeNull();
    expect(forgot).toEqual([]);
  });
});

describe("candidate kit: a person waiting on the AMD verdict hears one filler", () => {
  afterEach(() => { vi.useRealTimers(); });
  const wait = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };

  it("human verdict at 3000 ms: One moment. once, then the reply", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = await rig([{ text: ["Great, one sec."] }]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    const heard = engine!.handleUtterance("Hello? Who is calling?");
    await wait(3000);
    expect(r.said).toEqual(["One moment."]);
    await r.verdict("human");
    await heard;
    expect(r.said).toEqual(["One moment.", OFFER, "Great, one sec."]);
    await wait(5000);
    expect(r.said.filter((x) => x === "One moment.")).toHaveLength(1);
  });

  it("human verdict at 500 ms: no filler", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = await rig([{ text: ["Hi."] }]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    const heard = engine!.handleUtterance("Hello? Who is calling?");
    await wait(500);
    await r.verdict("human");
    await heard;
    await wait(5000);
    expect(r.said).toEqual([OFFER, "Hi."]);
  });

  it("machine verdict at 3000 ms: no reply and no later filler", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = await rig([{ text: ["Should never be said."] }]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    const heard = engine!.handleUtterance("Leave a message after the beep.");
    await wait(3000);
    await r.verdict("machine");
    await heard;
    const spoken = [...r.said];
    await wait(5000);
    expect(r.said).toEqual(spoken);
    expect(r.said).not.toContain("Should never be said.");
    expect(r.said.filter((x) => x === "One moment.").length).toBeLessThanOrEqual(1);
  });
});
