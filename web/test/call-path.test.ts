import { describe, expect, it } from "vitest";
import { countWord, plainPath } from "../src/landing/call-path";
import { demoRun } from "../src/runs/demo-run";
import { plainLanguageViolations } from "../src/words/plain-language";

const NB = String.fromCharCode(0xa0);

describe("plainPath (the limits band's 'How Twilio powers it')", () => {
  const steps = plainPath(demoRun);
  it("names the three steps plainly, with the first call's size from the run", () => {
    expect(steps.map((s) => s.title)).toEqual(["Covered answers the call", "Calls three people at once", "Books the first yes"]);
    for (const s of steps) expect(plainLanguageViolations(`${s.title} ${s.what} ${s.unlitReason ?? ""}`), s.key).toEqual([]);
  });
  it("lights a step only when every part of it is in the run's log", () => {
    expect(steps.map((s) => s.lit !== null)).toEqual([false, false, true]);
    expect(steps[0]!.unlitReason).toBe("Not in a simulated run");
    expect(steps[2]!.lit!.at).toBe(`5:02:18${NB}a.m.`);
  });
  it("keeps the product names and ids in the parts, for the engineers' disclosure", () => {
    expect(steps.flatMap((s) => s.parts.map((p) => p.name))).toEqual(["TwiML", "ConversationRelay", "Claude stream", "calls.create ×3", "AMD", "accept_shift", "Booking"]);
  });
  it("spells small counts", () => {
    expect([1, 3, 9, 12].map(countWord)).toEqual(["one", "three", "nine", "12"]);
  });
});
