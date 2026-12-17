import { foldEvents } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import type { RecordedRun } from "@shared/recorded-run";
import { describe, expect, it } from "vitest";
import { BUILT_FOR, LOOP_STOPS, callSteps, comparison, proofFacts } from "../src/landing/loop";
import { demoRun } from "../src/runs/demo-run";
import { plainLanguageViolations } from "../src/words/plain-language";

const altered = (change: (events: CampaignEvent[]) => CampaignEvent[], over: Partial<RecordedRun> = {}): RecordedRun =>
  ({ ...demoRun, ...over, events: change(structuredClone(demoRun.events)) });
const fillId = demoRun.events.find((e) => e.type === "shift.filled")!.id;
const slowFill = (ms: number) => altered((events) => events.map((e) => (e.id >= fillId ? { ...e, at: new Date(Date.parse(e.at) + ms).toISOString() } : e)));
const unbooked = altered((events) => events.filter((e) => e.type !== "shift.filled" && e.type !== "callout.update" && e.type !== "followup.planned"));
const words = (run: RecordedRun) => callSteps(run).map((c) => [c.name, c.words.map((w) => w.word)]);

describe("LOOP_STOPS (spec §3.4)", () => {
  it("is the four stops, in order", () => {
    expect(LOOP_STOPS.map((s) => `${s.n} ${s.title}`)).toEqual(["01 Hears", "02 Chooses", "03 Calls", "04 Books and tells"]);
  });
});

describe("proofFacts (ruling B18): every number from the run", () => {
  it("reads the demo run", () => {
    const b = foldEvents(demoRun.events);
    expect(b.candidates.length + b.excluded.length + b.needsApproval.length).toBe(25);
    expect(proofFacts(demoRun)).toEqual({
      big: { lead: "Covered in", value: "18 seconds" },
      facts: ["3 people called", "25 people checked against your rules"], // "3 calls at once" said the same thing (review round 1)
    });
  });
  it("follows the data: a slower fill, a smaller run, no booking", () => {
    expect(proofFacts(slowFill(42_000)).big).toEqual({ lead: "Covered in", value: "1 minute" });
    const small = altered((events) => events.map((e) => (e.type === "campaign.ranked" ? { ...e, candidates: e.candidates.slice(0, 1), excluded: [], needsApproval: [] } : e)));
    expect(proofFacts(small).facts[1]).toBe("1 person checked against your rules");
    expect(proofFacts(unbooked).big).toBeNull();
  });
});

describe("callSteps: each call's words, in the order the run said them", () => {
  it("reads the demo run", () => {
    expect(words(demoRun)).toEqual([
      ["Minh", ["Ringing…", "Talking…", "Said yes", "Covered"]],
      ["Grace", ["Ringing…", "Leaving a message…", "Left a message"]],
      ["Rosa", ["Ringing…", "Talking…", "Couldn't make it"]],
    ]);
  });
  it("quotes each person's decisive line (C2), not a goodbye said after it", () => {
    const bye = altered((events) => [...events, {
      ...events.find((e) => e.type === "attempt.turn" && e.speaker === "person" && e.attemptId === "att_1")!,
      id: events.length + 1, at: "2026-12-10T10:02:29.000Z", text: "Thanks, bye!",
    } as CampaignEvent]);
    expect(callSteps(demoRun).map((c) => c.decisive)).toEqual(["Yes, I can take it.", null, "Sorry, I can't. I can't do mornings now."]);
    expect(callSteps(bye)[0]!.decisive).toBe("Yes, I can take it.");
  });
  it("never says Covered without the booking", () => {
    expect(words(unbooked)[0]![1]!.at(-1)).toBe("Said yes");
    expect(JSON.stringify(callSteps(unbooked))).not.toMatch(/"Covered"/);
  });
});

describe("comparison (ruling B23)", () => {
  const rows = comparison(demoRun);
  it("backs every Covered cell with an event type this run holds", () => {
    const have = new Set(demoRun.events.map((e) => e.type));
    expect(rows.length).toBe(5);
    for (const r of rows) expect(have.has(r.proof), r.covered).toBe(true);
    expect(rows.find((r) => r.proof === "attempt.dialing")!.covered).toBe("Phones three people at once");
    for (const r of rows) for (const cell of [r.answering, r.scheduling]) expect(cell, cell).toMatch(/^(?:Usually|Often)\b|in many setups/);
    expect(JSON.stringify(rows)).not.toMatch(/Not part of the job/);
  });
  it("drops a row the run cannot prove", () => {
    expect(comparison(unbooked).map((r) => r.proof)).not.toContain("shift.filled");
    expect(comparison(unbooked).map((r) => r.proof)).not.toContain("followup.planned");
  });
  it("describes the other kinds of tool fairly and names no product", () => {
    for (const r of rows) for (const cell of [r.answering, r.scheduling]) expect(cell.slice(1), cell).not.toMatch(/[A-Z]/);
    expect(plainLanguageViolations(rows.flatMap((r) => [r.job, r.answering, r.scheduling, r.covered]).join(" "))).toEqual([]);
  });
});

describe("BUILT_FOR", () => {
  it("is the four people a call-out touches, in plain words", () => {
    expect(BUILT_FOR.map((b) => b.who)).toEqual(["Agency owners", "Schedulers", "Caregivers", "Families"]);
    // Review round 1, ruling 4: a mechanism the build has, not a promised outcome.
    expect(BUILT_FOR[0].line).toBe("Call-outs are handled under the rules you set, and every step is written down.");
    expect(plainLanguageViolations(BUILT_FOR.map((b) => b.line).join(" "))).toEqual([]);
  });
});
