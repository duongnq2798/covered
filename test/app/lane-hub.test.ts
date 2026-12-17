import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/config.js";
import { LaneHub } from "../../src/app/lane-hub.js";
import type { AnsweredLane } from "../../src/coordination/campaign.js";
import { RelayLane } from "../../src/relay/relay-lane.js";
import { voiceFor } from "../../src/relay/voices.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const answered = (by: "human" | "machine"): AnsweredLane => ({ attemptId: "att_1", campaignId: "c1", sandboxId: "demo", caregiverId: "cg_minh", firstName: "Minh", by, playedByAi: false });

function rig() {
  const seen: string[] = [];
  const coordinator = {
    attachLane: (id: string) => { seen.push(`attach ${id}`); },
    laneTurn: async (id: string, t: { speaker: string; text: string }) => { seen.push(`${t.speaker}: ${t.text.slice(0, 27)}`); },
    hangUpLane: async (id: string) => { seen.push(`hangup ${id}`); },
  };
  const messages: string[] = [];
  const hub = new LaneHub({ graceMs: 1000, dialer: { leaveMessage: async (_k, twiml) => { messages.push(twiml); }, hangup: async () => {} }, agency: "Northfield Home Care", voice: voiceFor("candidate", loadConfig({})), log });
  hub.bindCoordinator(coordinator);
  const control = { closeWith: vi.fn(), callSid: "CA1" };
  const lane = new RelayLane({ attemptId: "att_1", firstName: "Minh", agency: "Northfield Home Care", coordinator, control });
  return { hub, lane, seen, messages, control };
}

describe("LaneHub joins answer and relay in either order (Review Focus 1)", () => {
  it("relay first, then human: one attach, one opening", async () => {
    const { hub, lane, seen } = rig();
    expect(await hub.register("att_1", lane, "Hi Minh, this is Covered.")).toBe(true);
    await hub.onAnswered(answered("human"));
    await hub.onAnswered(answered("human"));
    expect(seen).toEqual(["attach att_1", "agent: Hi Minh, this is Covered."]);
  });

  it("human first, then relay: the same", async () => {
    const { hub, lane, seen } = rig();
    await hub.onAnswered(answered("human"));
    expect(await hub.register("att_1", lane, "Hi Minh, this is Covered.")).toBe(true);
    expect(await hub.register("att_1", lane, "Hi Minh, this is Covered.")).toBe(false);
    expect(seen).toEqual(["attach att_1", "agent: Hi Minh, this is Covered."]);
  });

  it("machine first: voicemail once, and a later relay is refused", async () => {
    const { hub, lane, seen, messages } = rig();
    await hub.onAnswered(answered("machine"));
    await hub.onAnswered(answered("machine"));
    expect(await hub.register("att_1", lane, "Hi Minh")).toBe(false);
    expect(seen).toEqual(["agent: Hi, this is Covered, the AI"]);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("<Say");
    expect(messages[0]).not.toContain("Alvarez");
  });

  it("relay first, then machine: the opening, then the voicemail replaces the call", async () => {
    const { hub, lane, seen, messages } = rig();
    await hub.register("att_1", lane, "Hi Minh, this is Covered.");
    await hub.onAnswered(answered("machine"));
    expect(seen).toEqual(["attach att_1", "agent: Hi Minh, this is Covered.", "agent: Hi, this is Covered, the AI"]);
    expect(messages).toHaveLength(1);
  });
});

describe("RelayLane.wrapUp", () => {
  it("closes the live call with the wrap-up line once; hangs up when the session is already gone", async () => {
    const { lane, seen, control } = rig();
    await lane.opened("Hi Minh, this is Covered.");
    await lane.wrapUp("filled");
    await lane.wrapUp("filled");
    expect(control.closeWith).toHaveBeenCalledTimes(1);
    expect(control.closeWith).toHaveBeenCalledWith("Someone else has just taken this shift, so I don't need you for it. Thanks for picking up, bye!", "lost_race");
    const gone = rig();
    gone.lane.closed();
    await gone.lane.wrapUp("held");
    expect(gone.seen).toEqual(["hangup att_1"]);
  });
});

describe("the AMD verdict gates what the lane records (voicemail is never the person's words)", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("relay first, voicemail words, then machine: no person turn is ever recorded", async () => {
    const { hub, lane, seen } = rig();
    await hub.register("att_1", lane, "Hi Minh, this is Covered.");
    lane.personSaid("Hi you've reached Minh, leave a message");
    await hub.onAnswered(answered("machine"));
    lane.personSaid("beep");
    expect(seen.filter((x) => x.startsWith("person"))).toEqual([]);
  });

  it("relay first, a person speaks before the verdict: held, then recorded in order on human", async () => {
    const { hub, lane, seen } = rig();
    await hub.register("att_1", lane, "Hi Minh, this is Covered.");
    lane.personSaid("Hello?");
    lane.personSaid("Yes I can take it");
    expect(seen).toEqual(["attach att_1", "agent: Hi Minh, this is Covered."]);
    await hub.onAnswered(answered("human"));
    expect(seen.slice(2)).toEqual(["person: Hello?", "person: Yes I can take it"]);
  });

  it("no verdict by the fallback counts as human", async () => {
    vi.useFakeTimers();
    const { lane, seen } = rig();
    lane.personSaid("Yes");
    await vi.advanceTimersByTimeAsync(35_001);
    expect(seen).toEqual(["person: Yes"]);
  });
});

describe("LaneHub leaves nothing behind on any end path", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("machine first: dropped when the leg ends, or after the voicemail grace", async () => {
    vi.useFakeTimers();
    const a = rig();
    await a.hub.onAnswered(answered("machine"));
    expect(a.hub.size).toBe(1);
    a.hub.forget("att_1");
    expect(a.hub.size).toBe(0);
    const b = rig();
    await b.hub.onAnswered(answered("machine"));
    await vi.advanceTimersByTimeAsync(1001);
    expect(b.hub.size).toBe(0);
  });

  it("human first with no relay, relay then close, and a failed voicemail all end at zero", async () => {
    vi.useFakeTimers();
    const a = rig();
    await a.hub.onAnswered(answered("human"));
    await vi.advanceTimersByTimeAsync(1001);
    expect(a.hub.size).toBe(0);
    const b = rig();
    await b.hub.register("att_1", b.lane, "Hi");
    expect(b.hub.size).toBe(1);
    b.hub.forget("att_1");
    expect(b.hub.size).toBe(0);
    const c = rig();
    const failing = new LaneHub({ graceMs: 1000, dialer: { leaveMessage: async () => { throw new Error("twilio down"); }, hangup: async () => {} }, agency: "Northfield Home Care", voice: voiceFor("candidate", loadConfig({})), log });
    failing.bindCoordinator({ attachLane: () => {}, laneTurn: async () => {}, hangUpLane: async () => {} });
    await expect(failing.onAnswered(answered("machine"))).rejects.toThrow("twilio down");
    await vi.advanceTimersByTimeAsync(1001);
    expect(failing.size).toBe(0);
    expect(c.hub.size).toBe(0);
  });
});

describe("silentOnMachine", () => {
  it("a machine verdict leaves no message and no turn, and hangs up", async () => {
    const dialer = { leaveMessage: vi.fn(async () => {}), hangup: vi.fn(async () => {}) };
    const coordinator = { attachLane: vi.fn(), laneTurn: vi.fn(async () => {}), hangUpLane: vi.fn(async () => {}) };
    const hub = new LaneHub({ dialer, agency: "Northfield Home Care", voice: voiceFor("candidate", loadConfig({})), log, silentOnMachine: (a) => a === "a_minh" });
    hub.bindCoordinator(coordinator);
    await hub.onAnswered({ ...answered("machine"), attemptId: "a_minh" });
    expect(dialer.leaveMessage).not.toHaveBeenCalled();
    expect(coordinator.laneTurn).not.toHaveBeenCalled();
    expect(dialer.hangup).toHaveBeenCalledWith("a_minh");
    await hub.onAnswered({ ...answered("machine"), attemptId: "a_rosa" }); // anyone else still gets the voicemail
    expect(dialer.leaveMessage).toHaveBeenCalledTimes(1);
    hub.forget("a_minh");
    hub.forget("a_rosa");
  });
});
