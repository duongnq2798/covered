import { afterEach, describe, expect, it, vi } from "vitest";
import { makeEngineFactory } from "../../src/app/callout-engine.js";
import { candidateKit } from "../../src/app/kits/candidate-kit.js";
import { LaneHub } from "../../src/app/lane-hub.js";
import { DEFAULT_ERROR } from "../../src/conversation/engine.js";
import { Repo } from "../../src/domain/repo.js";
import { ScriptLlm, type ScriptStep } from "../../src/llm/script.js";
import { voiceFor } from "../../src/relay/voices.js";
import { JudgeLanes } from "../../src/tryit/judge-lanes.js";
import { TextSocket } from "../../src/tryit/text-socket.js";
import { harness } from "../coordination/harness.js";
import { liveTestConfig } from "../support/twilio-driver.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const sec = (s: number) => s * 1000;
/** The seeded wave policy's ring timeout (db/seed.ts r_waves: 25 s). */
const RING_TIMEOUT_S = 25;

const opened: { lanes: JudgeLanes; attemptId: string }[] = [];
afterEach(async () => {
  for (const o of opened.splice(0)) await o.lanes.hangUp(o.attemptId); // no session timers outlive a test
});

async function rig(steps: ScriptStep[]) {
  // Minh rings until answered by hand; nobody else answers.
  const hubRef: { current: LaneHub | null } = { current: null };
  const lanesRef: { current: JudgeLanes | null } = { current: null };
  // The hub learns the human answer from the coordinator, exactly as production wires it (src/app/live.ts).
  const h = harness({ scripts: { cg_minh: { kind: "no_answer" } }, onAnswered: (lane) => hubRef.current?.onAnswered(lane) });
  const repo = new Repo(h.db);
  const config = liveTestConfig();
  const hub = new LaneHub({ dialer: { leaveMessage: async () => {}, hangup: async () => {} }, agency: config.AGENCY_NAME, voice: voiceFor("candidate", config), log });
  hub.bindCoordinator(h.coord);
  hubRef.current = hub;
  const llms: ScriptLlm[] = [];
  const createEngine = makeEngineFactory({
    repo, config, llm: new ScriptLlm([]), log, llmFor: () => { const l = new ScriptLlm(steps); llms.push(l); return l; },
    kits: { candidate: candidateKit({ repo, config, coordinator: h.coord, hub, now: () => h.clock.now() }) },
    // As Task 6 wires the judge's engine factory: a failed turn ends the judge's lane.
    onTurnError: (i) => { if (i.attemptId) lanesRef.current?.turnFailed(i.attemptId); },
  });
  const lanes = new JudgeLanes({ repo, dialer: h.dialer, createEngine, log, now: () => h.clock.now() });
  lanesRef.current = lanes;
  /** Model calls made so far, across every engine this rig built. */
  const llmCalls = () => llms.reduce((n, l) => n + l.requests.length, 0);
  const id = h.callout();
  await h.coord.start(id);
  const minh = h.attemptOf(id, "Minh");
  opened.push({ lanes, attemptId: minh });
  const lane = () => h.coord.board(id).lanes.find((l) => l.attemptId === minh)!;
  // Every turn of Minh's lane, from the events (the Board keeps only the last three).
  const turns = () => h.events.forCampaign(id).flatMap((e) => (e.type === "attempt.turn" && e.attemptId === minh ? [`${e.speaker}: ${e.text}`] : []));
  /** FakeDialer ends a hung-up leg on the clock (at +0 ms); the ManualClock fires it only when moved. */
  const endedAt = async () => { await h.clock.advance(0); return lane().endedAt; };
  return { h, id, minh, repo, hub, lanes, lane, turns, endedAt, llmCalls };
}

const accept: ScriptStep = { toolCalls: [{ id: "t1", name: "accept_shift", input: {} }] };
const sayLine = (text: string): ScriptStep => ({ text: [text] });

describe("JudgeLanes: the judge plays Minh over the real candidate session", () => {
  it("a typed yes goes through accept_shift and books; the address only after won", async () => {
    const { h, id, minh, lanes, turns } = await rig([accept, sayLine("You're booked. See you there.")]);
    expect(await lanes.answer({ sandboxId: "demo", attemptId: minh })).toEqual({ ok: true });
    await vi.waitFor(() => expect(turns().some((t) => t.startsWith("agent: Minh,"))).toBe(true)); // the offer, after the human answer
    const beforeYes = turns().join("\n");
    expect(beforeYes).not.toMatch(/214 Pine|Pine St/); // Mrs. Alvarez's street (db/seed.ts): never before won
    expect(lanes.say(minh, "Yes, I can take it")).toEqual({ ok: true });
    await vi.waitFor(() => expect(h.coord.board(id).status).toBe("FILLED"));
    expect(h.coord.board(id).receipt?.firstName).toBe("Minh");
    await vi.waitFor(() => expect(turns()).toContain("agent: You're booked. See you there."));
    expect(turns()).toContain("person: Yes, I can take it");
  });

  it("the synthetic call row: a TRY call sid, candidate role, tied to the attempt", async () => {
    const { h, minh, repo, lanes } = await rig([]);
    await lanes.answer({ sandboxId: "demo", attemptId: minh });
    const call = repo.findCallBySid(`TRY${minh}`);
    expect(call).toMatchObject({ sandboxId: "demo", role: "candidate", direction: "outbound", personId: "cg_minh", attemptId: minh, from: null, to: null });
    expect(h.dialer.dialed.some((r) => r.attemptId === minh)).toBe(true);
  });

  it("no answer within the ring timeout: Covered moves on, and a late Answer is refused", async () => {
    const { h, minh, lanes } = await rig([]);
    await h.clock.advance(sec(RING_TIMEOUT_S + 1));
    expect(await lanes.answer({ sandboxId: "demo", attemptId: minh })).toEqual({ ok: false, reason: "not_ringing" });
    expect(lanes.isOpen(minh)).toBe(false);
  });

  it("an attempt from another sandbox is never answered", async () => {
    const { minh, lanes, lane } = await rig([]);
    expect(await lanes.answer({ sandboxId: "someone-else", attemptId: minh })).toEqual({ ok: false, reason: "not_ringing" });
    expect(lane().answeredAt).toBeNull();
  });

  it("a second Answer is refused and opens no second session", async () => {
    const { minh, lanes, repo } = await rig([sayLine("Hi Minh.")]);
    const [a, b] = await Promise.all([lanes.answer({ sandboxId: "demo", attemptId: minh }), lanes.answer({ sandboxId: "demo", attemptId: minh })]);
    expect([a, b]).toEqual([{ ok: true }, { ok: false, reason: "already_answered" }]);
    expect(await lanes.answer({ sandboxId: "demo", attemptId: minh })).toEqual({ ok: false, reason: "already_answered" });
    expect(repo.findCallBySid(`TRY${minh}`)).not.toBeNull();
  });

  it("say on a lane that is not open is refused", async () => {
    const { minh, lanes } = await rig([]);
    expect(lanes.say(minh, "hello")).toEqual({ ok: false, reason: "not_open" });
  });

  it("say while the agent is still speaking is queued as the next turn, never lost", async () => {
    const { minh, lanes, turns, lane } = await rig([{ text: ["Hi Minh, this is a long opening line."], delayMs: 50 }, sayLine("Okay.")]);
    await lanes.answer({ sandboxId: "demo", attemptId: minh });
    expect(lanes.say(minh, "Wait, which client?")).toEqual({ ok: true }); // before the session is even bound
    expect(lanes.say(minh, "And when?")).toEqual({ ok: true }); // while the first reply still streams
    await vi.waitFor(() => expect(turns()).toContain("person: And when?"));
    await vi.waitFor(() => expect(turns()).toContain("agent: Okay."));
    const t = turns();
    expect(t.indexOf("person: Wait, which client?")).toBeGreaterThan(-1);
    expect(t.indexOf("person: Wait, which client?")).toBeLessThan(t.indexOf("person: And when?"));
    expect(lane().state).not.toBe("failed");
  });

  it("Claude does not answer: the scripted fallback line is said, the lane ends, and the call is not left open", async () => {
    const failing: ScriptStep = { throws: new Error("model unavailable") };
    const { minh, lanes, turns, repo, endedAt, llmCalls } = await rig([failing, failing, failing]); // default TEXT_TIMING
    await lanes.answer({ sandboxId: "demo", attemptId: minh });
    lanes.say(minh, "Hello?");
    await vi.waitFor(async () => expect(await endedAt()).toBeTruthy(), { timeout: 5000 });
    expect(turns().at(-1)).toBe(`agent: ${DEFAULT_ERROR}`); // the engine's own fallback words (src/conversation/engine.ts), last
    expect(lanes.isOpen(minh)).toBe(false);
    expect(lanes.say(minh, "Hello??")).toEqual({ ok: false, reason: "not_open" });
    expect(repo.callEndReason(repo.findCallBySid(`TRY${minh}`)!.id)).toBe("failed");
    await new Promise((r) => setTimeout(r, 100));
    expect(llmCalls()).toBe(1); // never asked again after the failure
  });

  it("a second message typed before the failure surfaced is not sent to the model", async () => {
    const { minh, lanes, endedAt, llmCalls } = await rig([{ throws: new Error("model unavailable") }, sayLine("never said")]);
    await lanes.answer({ sandboxId: "demo", attemptId: minh });
    lanes.say(minh, "Hello?");
    lanes.say(minh, "Anyone there?");
    await vi.waitFor(async () => expect(await endedAt()).toBeTruthy(), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 100));
    expect(llmCalls()).toBe(1);
  });

  it("a leg the coordinator ends (talk limit, hangUpLane) closes the text session once told", async () => {
    const { h, minh, lanes, turns, endedAt, llmCalls } = await rig([sayLine("Hi Minh."), sayLine("never said")]);
    await lanes.answer({ sandboxId: "demo", attemptId: minh });
    lanes.say(minh, "Hello?");
    await vi.waitFor(() => expect(turns()).toContain("agent: Hi Minh."));
    await h.coord.hangUpLane(minh);
    await vi.waitFor(async () => expect(await endedAt()).toBeTruthy());
    lanes.legEnded(minh); // as Task 6's onLaneEnded will
    expect(lanes.isOpen(minh)).toBe(false);
    expect(lanes.say(minh, "Still there?")).toEqual({ ok: false, reason: "not_open" });
    expect(h.dialer.hungUp.filter((a) => a === minh)).toHaveLength(2); // the coordinator's, and the existing no-op on an ended leg
    // Dropped from `answered`: a later Answer is refused because nothing rings, not remembered forever.
    expect(await lanes.answer({ sandboxId: "demo", attemptId: minh })).toEqual({ ok: false, reason: "not_ringing" });
    lanes.legEnded(minh); // idempotent
    await new Promise((r) => setTimeout(r, 100));
    expect(llmCalls()).toBe(1);
  });

  it("hang up ends the lane like putting the phone down", async () => {
    const { h, minh, lanes, lane, hub, repo, endedAt } = await rig([sayLine("Hi Minh.")]);
    await lanes.answer({ sandboxId: "demo", attemptId: minh });
    await vi.waitFor(() => expect(lane().turns.length).toBeGreaterThan(0));
    await lanes.hangUp(minh);
    await vi.waitFor(async () => expect(await endedAt()).toBeTruthy());
    expect(lanes.isOpen(minh)).toBe(false);
    expect(lanes.say(minh, "hello?")).toEqual({ ok: false, reason: "not_open" });
    expect(h.dialer.hungUp).toContain(minh);
    expect(hub.size).toBe(0);
    const call = repo.findCallBySid(`TRY${minh}`)!;
    expect(repo.isCallEnded(call.id)).toBe(true); // the call row ends as a phone session's does (server.ts onClosed)
    expect(repo.callEndReason(call.id)).toBe("caller_hangup");
  });

  it("the agent's own end_call ends the lane through the socket's end frame", async () => {
    const { minh, lanes, turns, endedAt } = await rig([{ text: ["Okay, bye."], toolCalls: [{ id: "e1", name: "end_call", input: { outcome: "declined, said goodbye" } }] }]);
    await lanes.answer({ sandboxId: "demo", attemptId: minh });
    lanes.say(minh, "No thanks, bye");
    await vi.waitFor(async () => expect(await endedAt()).toBeTruthy(), { timeout: 5000 });
    expect(turns()).toContain("agent: Okay, bye.");
    expect(lanes.isOpen(minh)).toBe(false);
  });
});

describe("TextSocket", () => {
  it("delivers frames as JSON text, closes once on an end frame, and ignores everything after", () => {
    const onEnd = vi.fn();
    const s = new TextSocket({ onEnd });
    const got: unknown[] = [];
    const closed = vi.fn();
    s.on("message", (d) => got.push(d));
    s.on("close", closed);
    s.receive({ type: "prompt", voicePrompt: "hi", last: true });
    expect(got).toEqual([JSON.stringify({ type: "prompt", voicePrompt: "hi", last: true })]);
    s.send(JSON.stringify({ type: "text", token: "Hello", last: false }));
    s.send("not json");
    expect(s.closed).toBe(false);
    s.send(JSON.stringify({ type: "end", handoffData: "{}" }));
    expect(s.closed).toBe(true);
    s.close();
    s.receive({ type: "prompt", voicePrompt: "late", last: true });
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(got).toHaveLength(1);
  });
});
