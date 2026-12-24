import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { RelaySession, type SessionControl } from "../../src/relay/session.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry } from "../../src/tools/registry.js";

class FakeSocket extends EventEmitter {
  sent: Record<string, unknown>[] = [];
  send(d: string) { this.sent.push(JSON.parse(d) as Record<string, unknown>); }
  close() { this.emit("close"); }
  frame(o: unknown) { this.emit("message", Buffer.from(JSON.stringify(o))); }
}
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
afterEach(() => vi.useRealTimers());

describe("closeWith (Review Focus 3)", () => {
  it("mutes an in-flight turn, speaks the closing line, and ends once it has played", async () => {
    vi.useFakeTimers();
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    const socket = new FakeSocket();
    let control!: SessionControl;
    new RelaySession({
      socket, log,
      createEngine: async (_setup, speaker, requestEnd, c) => {
        control = c;
        return new ConversationEngine({
          llm: new FakeLlm([{ text: ["Sure, ", "let me ", "check ", "that ", "for ", "you."], delayMs: 200 }]), system: "s",
          tools: new ToolRegistry(calloutTools()), speaker,
          toolContext: { sandboxId: "demo", callId: "c", role: "candidate", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd },
        });
      },
    });
    socket.frame({ type: "setup", sessionId: "VX1", callSid: "CA1", customParameters: { callId: "c" } });
    await vi.advanceTimersByTimeAsync(1);
    expect(control.callSid).toBe("CA1");
    socket.frame({ type: "prompt", voicePrompt: "yes I can", last: true });
    await vi.advanceTimersByTimeAsync(450); // two tokens out
    const closing = "Someone else has just taken this shift, so I don't need you for it. Thanks for picking up, bye!";
    control.closeWith(closing, "lost_race");
    await vi.advanceTimersByTimeAsync(8000);
    const after = socket.sent.slice(socket.sent.findIndex((m) => typeof m.token === "string" && (m.token as string).includes("Someone else")) + 1);
    expect(after.filter((m) => m.type === "text")).toEqual([]);
    expect(after.at(-1)).toMatchObject({ type: "end" });
    expect(JSON.parse(String((after.at(-1) as { handoffData: string }).handoffData))).toMatchObject({ reason: "lost_race" });
  });

  function rig(steps: ConstructorParameters<typeof FakeLlm>[0] = [{ text: ["Hi."] }]) {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    const socket = new FakeSocket();
    let control!: SessionControl;
    new RelaySession({
      socket, log,
      createEngine: async (_s, speaker, requestEnd, c) => {
        control = c;
        return new ConversationEngine({
          llm: new FakeLlm(steps), system: "s", tools: new ToolRegistry(calloutTools()), speaker,
          toolContext: { sandboxId: "demo", callId: "c", role: "candidate", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd },
        });
      },
    });
    socket.frame({ type: "setup", sessionId: "VX1", callSid: "CA1", customParameters: { callId: "c" } });
    return { socket, ctl: () => control };
  }
  const ends = (socket: FakeSocket) => socket.sent.filter((m) => m.type === "end");

  it("never clips a closing line: waits len*70+600 ms, and a very long line still ends by maxCloseMs", async () => {
    vi.useFakeTimers();
    const a = rig();
    await vi.advanceTimersByTimeAsync(1);
    const line = "x".repeat(79);
    a.ctl().closeWith(line, "lost_race");
    await vi.advanceTimersByTimeAsync(79 * 70 + 600 - 1);
    expect(ends(a.socket)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(ends(a.socket)).toHaveLength(1);
    const b = rig();
    await vi.advanceTimersByTimeAsync(1);
    b.ctl().closeWith("y".repeat(400), "lost_race");
    await vi.advanceTimersByTimeAsync(24_999);
    expect(ends(b.socket)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(ends(b.socket)).toHaveLength(1);
  });

  it("waits for what was already sent to be heard before the closing line: Twilio plays it all, in order", async () => {
    vi.useFakeTimers();
    const said = "Okay, I'm calling Minh, Rosa and Grace now. Stay on the line: I'll tell you who takes it."; // 90 characters, about 5.9 s of speech
    const a = rig([{ text: [said] }]);
    await vi.advanceTimersByTimeAsync(1);
    a.socket.frame({ type: "prompt", voicePrompt: "yes", last: true });
    await vi.advanceTimersByTimeAsync(1000);
    const line = "Minh is covering Mrs. Alvarez at 7 AM. Goodbye.";
    a.ctl().closeWith(line, "try_done");
    await vi.advanceTimersByTimeAsync(line.length * 70 + 600 + 4000);
    expect(ends(a.socket)).toHaveLength(0); // the old wait would have cut the outcome off here
    await vi.advanceTimersByTimeAsync(1500);
    expect(ends(a.socket)).toHaveLength(1);
  });

  it("does not wait for speech the caller cut off", async () => {
    vi.useFakeTimers();
    const a = rig([{ text: ["x".repeat(300)] }]);
    await vi.advanceTimersByTimeAsync(1);
    a.socket.frame({ type: "prompt", voicePrompt: "yes", last: true });
    await vi.advanceTimersByTimeAsync(100);
    a.socket.frame({ type: "interrupt", utteranceUntilInterrupt: "x", durationUntilInterruptMs: 100 });
    a.ctl().closeWith("Goodbye.", "try_done");
    await vi.advanceTimersByTimeAsync("Goodbye.".length * 70 + 600 + 10);
    expect(ends(a.socket)).toHaveLength(1);
  });

  // The owner's call, 2026-12-22: Covered asked "are you still with me?", the outcome and the receipt code were sent behind it,
  // the caller answered "Yes", and Twilio dropped everything still queued. The code was never heard.
  it("a caller who talks over the line before it still hears the closing line, which cannot be interrupted", async () => {
    vi.useFakeTimers();
    const said = "Lan, are you still with me? I'm still reaching out to Minh, Grace and Rosa. Please stay on the line."; // about 6.5 s
    const a = rig([{ text: [said] }]);
    const closings = () => a.socket.sent.filter((m) => m.type === "text" && String(m.token).includes("The code is"));
    await vi.advanceTimersByTimeAsync(1);
    a.socket.frame({ type: "prompt", voicePrompt: "ok", last: true });
    await vi.advanceTimersByTimeAsync(100);
    const line = "Rosa is covering. The code is 1, 2, 3, 4, 5, 6. Goodbye.";
    a.ctl().closeWith(line, "try_done");
    await vi.advanceTimersByTimeAsync(3000);
    expect(closings()).toEqual([]); // nothing is queued behind a line the caller can still cut off
    a.socket.frame({ type: "interrupt", utteranceUntilInterrupt: said.slice(0, 64), durationUntilInterruptMs: 3000 });
    a.socket.frame({ type: "prompt", voicePrompt: "Yes.", last: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(closings()).toEqual([{ type: "text", token: ` ${line}`, last: true, interruptible: false }]);
    a.socket.frame({ type: "prompt", voicePrompt: "Okay.", last: true });
    await vi.advanceTimersByTimeAsync(line.length * 70);
    expect(ends(a.socket)).toHaveLength(0); // digits read one by one take longer than letters
    await vi.advanceTimersByTimeAsync(3000);
    expect(closings()).toHaveLength(1);
    expect(ends(a.socket)).toHaveLength(1);
  });

  it("a long line before it does not eat into the closing line's own time", async () => {
    vi.useFakeTimers();
    const a = rig([{ text: ["x".repeat(150)] }]); // about 9.8 s
    await vi.advanceTimersByTimeAsync(1);
    a.socket.frame({ type: "prompt", voicePrompt: "ok", last: true });
    await vi.advanceTimersByTimeAsync(10);
    a.ctl().closeWith("y".repeat(300), "try_done"); // 21.6 s
    await vi.advanceTimersByTimeAsync(30_000);
    expect(ends(a.socket)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(ends(a.socket)).toHaveLength(1);
  });

  it("a caller told to stay on the line is kept company, never asked if they are there and never hung up on", async () => {
    vi.useFakeTimers();
    const a = rig([{ text: ["Stay on the line."] }]);
    await vi.advanceTimersByTimeAsync(1);
    a.ctl().holdWith!("Still calling. Please stay on the line.");
    a.socket.frame({ type: "prompt", voicePrompt: "yes", last: true });
    await vi.advanceTimersByTimeAsync(45_000);
    const texts = a.socket.sent.filter((m) => m.type === "text").map((m) => String(m.token)).filter(Boolean);
    expect(texts.filter((t) => t === "Still calling. Please stay on the line.").length).toBeGreaterThanOrEqual(3);
    expect(new Set(texts)).toEqual(new Set(["Stay on the line.", "Still calling. Please stay on the line."]));
    expect(ends(a.socket)).toHaveLength(0);
    a.ctl().closeWith("Rosa has it.", "try_done");
    await vi.advanceTimersByTimeAsync(9000);
    expect(ends(a.socket)).toHaveLength(1);
  });

  it("a second closeWith speaks nothing more", async () => {
    vi.useFakeTimers();
    const a = rig();
    await vi.advanceTimersByTimeAsync(1);
    a.ctl().closeWith("First line.", "lost_race");
    a.ctl().closeWith("Second line.", "campaign_closed");
    await vi.advanceTimersByTimeAsync(9000);
    expect(a.socket.sent.filter((m) => m.type === "text").map((m) => m.token)).toEqual([" First line."]);
    expect(ends(a.socket)).toHaveLength(1);
  });

  it("is a no-op once the agent's own goodbye is already ending the call", async () => {
    vi.useFakeTimers();
    const a = rig([{ text: ["Bye now."], toolCalls: [{ id: "t1", name: "end_call", input: { outcome: "done" } }] }, { text: [] }]);
    await vi.advanceTimersByTimeAsync(1);
    a.socket.frame({ type: "prompt", voicePrompt: "ok bye", last: true });
    await vi.advanceTimersByTimeAsync(10);
    a.ctl().closeWith("Too late line.", "lost_race");
    await vi.advanceTimersByTimeAsync(9000);
    const texts = a.socket.sent.filter((m) => m.type === "text").map((m) => String(m.token));
    expect(texts.some((t) => t.includes("Too late"))).toBe(false);
    expect(ends(a.socket)).toHaveLength(1);
    expect(JSON.parse(String((ends(a.socket)[0] as { handoffData: string }).handoffData)).reason).not.toBe("lost_race");
  });
});
