import { describe, expect, it, vi } from "vitest";
import { gateOnVerdict, isShortGreeting } from "../../src/app/kits/amd-gate.js";

describe("isShortGreeting (a person picking up, not a voicemail greeting)", () => {
  it.each(["Hello?", "hello", "Hi.", "Hey, hello?", "Alo", "A lô", "Yes?", "Yeah, hello?", "Hi, who's this?", "Hello, is it?"])("takes %j as a greeting", (t) => {
    expect(isShortGreeting(t)).toBe(true);
  });
  it.each(["", "Hi, you've reached Minh, leave a message after the tone.", "Hello, you have reached the voicemail of",
    "Please leave a message", "Minh", "Okay, I'll take it.", "Hello hello hello hello hello", "The person you are calling"])("does not take %j", (t) => {
    expect(isShortGreeting(t)).toBe(false);
  });
});

describe("gateOnVerdict: a short greeting while AMD listens (live run 2026-12-17, a noisy line)", () => {
  function gate() {
    let resolve!: (v: "human" | "machine") => void;
    const verdict = new Promise<"human" | "machine">((r) => { resolve = r; });
    let known = false;
    const hooks: (() => void)[] = [];
    const run = vi.fn(async () => undefined);
    const engine = { handleUtterance: run, speakLine: vi.fn(), dispose: vi.fn() } as never as { handleUtterance(t: string, o?: { synthetic?: boolean }): Promise<void> };
    const greeted = vi.fn(), heard = vi.fn();
    gateOnVerdict(engine as never, { say: vi.fn() } as never, {
      known: () => known, wait: () => verdict, onHuman: (fn) => { hooks.push(fn); }, greeted, heard,
    }, { firstLine: "Minh, can you take a shift?", fillerAfterMs: 60_000 });
    const human = () => { known = true; for (const fn of hooks) fn(); resolve("human"); };
    return { engine, run, greeted, heard, human, machine: () => { known = true; resolve("machine"); } };
  }

  it("reports the greeting at once, and answers it with the first line only", async () => {
    const g = gate();
    const p = g.engine.handleUtterance("Hello?");
    expect(g.greeted).toHaveBeenCalledTimes(1);
    g.human();
    await p;
    expect(g.run).not.toHaveBeenCalled();
    expect(g.heard).toHaveBeenCalledWith("Hello?");
  });

  it("does not report a voicemail greeting, and drops it on a machine verdict", async () => {
    const g = gate();
    const p = g.engine.handleUtterance("Hi, you've reached Minh, please leave a message.");
    expect(g.greeted).not.toHaveBeenCalled();
    g.machine();
    await p;
    expect(g.run).not.toHaveBeenCalled();
  });

  it("runs longer words said while AMD listened once a person is confirmed", async () => {
    const g = gate();
    const p = g.engine.handleUtterance("Hello, is this about a shift?");
    expect(g.greeted).not.toHaveBeenCalled();
    g.human();
    await p;
    expect(g.run).toHaveBeenCalledWith("Hello, is this about a shift?", undefined);
  });
});
