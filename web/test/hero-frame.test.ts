import { foldEvents } from "@shared/board-reducer";
import { describe, expect, it } from "vitest";
import { currentPhase, frameCast, frameLabel, frameWords, heroFrame, phaseTabs } from "../src/landing/hero-frame";
import { replayFrame, replayTimeline } from "../src/replay/timeline";
import { demoRun } from "../src/runs/demo-run";

const NB = "\u00A0"; // clockTime puts a no-break space before a.m. / p.m.
const events = demoRun.events;
const final = foldEvents(events);
const cast = frameCast(final);
const upTo = (i: number) => foldEvents(events.slice(0, i));
const fillIdx = events.findIndex((e) => e.type === "shift.filled");
// The prerendered first frame is the board at the run's first instant: boardAt folds the id-ordered prefix up to the
// first event later than t (engine C10, 30dfb37), so it is inclusive, and the demo run creates the campaign, ranks,
// and dials and rings all three at that same instant (ids 1–9 at 10:02:00.000Z).
const first = foldEvents(events.filter((e) => e.at === events[0]!.at));

describe("frameCast", () => {
  it("is the three people rung together first, by rank, with one plain reason each", () => {
    expect(cast.caller).toBe("Lan");
    expect(cast.people.map((p) => p.firstName)).toEqual(["Minh", "Grace", "Rosa"]);
    expect(cast.people.map((p) => p.reason)).toEqual(["worked with Mrs. Alvarez 6×", "5 min away", "12 min away"]);
  });
});

describe("heroFrame follows the run, never ahead of it", () => {
  it("first frame (the prerender): the shift card, Lan's card, three phones ringing, band not warm, no stamp", () => {
    const f = heroFrame(first, cast);
    expect(f.shift!.title).toBe(`Mrs. Alvarez · 8:00${NB}a.m.–12:00${NB}p.m.`);
    expect(f.shift!.who).toBe("Lan can't make it");
    expect(f.shift!.status.word).toBe("Calling");
    expect(f.caller).toEqual({ name: "Lan", line: `Called in sick · 5:02${NB}a.m.`, hears: null, hearsPlanned: false });
    expect(f.people.map((p) => [p.state, p.word])).toEqual([["ringing", "Ringing…"], ["ringing", "Ringing…"], ["ringing", "Ringing…"]]);
    expect(f.warm).toBe(false);
    expect(f.stamp).toBeNull();
    // The stamp's place is not left blank: an honest line about what has already happened, never the outcome.
    expect(f.pending).toBe("Called 3 people at once");
  });
  it("before the first call: nobody called yet, and no word claims a call", () => {
    const f = heroFrame(upTo(1), cast);
    expect(f.people.map((p) => p.word)).toEqual(["Not called yet", "Not called yet", "Not called yet"]);
    expect(f.shift!.status.word).toBe("Starting");
    expect(f.pending).toBeNull(); // nobody has been called yet, so the line claims no call
  });
  it("Minh's yes is 'Said yes' until the receipt exists: no 'Covered' or 'booked' anywhere before it, and the band stays calm", () => {
    const before = heroFrame(upTo(fillIdx), cast);
    expect(before.people[0]!.word).toBe("Said yes");
    expect(before.warm).toBe(false);
    expect(JSON.stringify(before)).not.toMatch(/Covered|[Bb]ooked/);
  });
  it("last frame: Minh covered, the others in their real words, the band warm, the honest stamp (rulings B2, B3)", () => {
    const f = heroFrame(final, cast);
    expect(f.people.map((p) => [p.name, p.state, p.word])).toEqual([["Minh", "covered", "Covered"], ["Grace", "settled", "Left a message"], ["Rosa", "settled", "Couldn't make it"]]);
    expect(f.shift!.status.word).toBe("Covered");
    expect(f.warm).toBe(true);
    expect(f.pending).toBeNull();
    expect(f.stamp).toEqual({ title: `Covered in 18${NB}seconds`, next: "Next: Covered lets the family (Sofia) know and calls Lan back." });
    expect(f.caller!.hears).toBe("Good news: Minh is covering Mrs. Alvarez at 8 a.m. You're all set."); // the callback's own line (I2)
  });
  it("each row changes at most once per event (spec §3.3: one change per real event)", () => {
    let prev = heroFrame(foldEvents([]), cast).people.map((p) => p.word);
    for (let i = 1; i <= events.length; i++) {
      const now = heroFrame(upTo(i), cast).people.map((p) => p.word);
      const many = ["attempt.dialing", "campaign.wave_started", "shift.filled"].includes(events[i - 1]!.type);
      expect(now.filter((w, k) => w !== prev[k]).length, `event ${i}`).toBeLessThanOrEqual(many ? 3 : 1);
      prev = now;
    }
  });
  it("speaks plain words and names, never pronouns", () => {
    const words = frameLabel(heroFrame(final, cast), `5:02:28${NB}a.m.`);
    expect(words).toBe(`At 5:02:28${NB}a.m.: Lan called in sick. Minh: Covered. Grace: Left a message. Rosa: Couldn't make it. Covered in 18${NB}seconds.`);
    expect(frameLabel(heroFrame(first, cast), `5:02:00${NB}a.m.`)).toBe(`At 5:02:00${NB}a.m.: Lan called in sick. Minh: Ringing… Grace: Ringing… Rosa: Ringing…`);
    expect(words).not.toMatch(/\b(he|she|his|her|him|they)\b/i);
  });
  it("a run with nobody to call keeps Lan's card and invents nobody", () => {
    const none = { ...final, lanes: [] };
    expect(frameCast(none).people).toEqual([]);
    expect(heroFrame(none, frameCast(none)).people).toEqual([]);
    expect(heroFrame(none, frameCast(none)).caller!.name).toBe("Lan");
  });
});

describe("phaseTabs: the hero's tabs, every time read from the run (spec §3.5 gallery)", () => {
  const t = replayTimeline(events);
  it("Call-in at the call-in, Calling when the first person picks up, Covered at the booking", () => {
    const tabs = phaseTabs(events, t.startMs);
    expect(tabs.map((p) => p.label)).toEqual(["Call-in", "Calling", "Covered"]);
    // The run dials at the same instant as the call-in (ids 1–9 at 10:02:00.000Z); two tabs that show one frame would be
    // one tab twice, so "Calling" is the first answer (id 10, 10:02:07), and Covered is the booking (id 25, 10:02:18).
    expect(tabs.map((p) => p.at)).toEqual(["2026-12-10T10:02:00.000Z", "2026-12-10T10:02:07.000Z", "2026-12-10T10:02:18.000Z"]);
    expect(tabs.map((p) => p.ms)).toEqual([0, 7000, t.fillAtMs]);
  });
  it("the current tab is the last one the playhead has reached", () => {
    const tabs = phaseTabs(events, t.startMs);
    expect(currentPhase(tabs, 0)).toBe("callin");
    expect(currentPhase(tabs, 6999)).toBe("callin");
    expect(currentPhase(tabs, 7000)).toBe("calling");
    expect(currentPhase(tabs, t.durationMs)).toBe("covered");
  });
  it("a run that never books has no Covered tab, and never claims one", () => {
    const unbooked = events.filter((e) => e.type !== "shift.filled");
    expect(phaseTabs(unbooked, t.startMs).map((p) => p.key)).toEqual(["callin", "calling"]);
  });
});

describe("frameWords: every word a pill will ever show in this run, so its box is sized once and never moves", () => {
  it("holds, for each person and for the shift, every word the playhead can show (the board at each instant of the run)", () => {
    const words = frameWords(events, cast);
    const t = replayTimeline(events);
    for (let ms = 0; ms <= t.durationMs; ms += 100) {
      const f = heroFrame(replayFrame(events, t, ms).board, cast);
      const i = ms;
      for (const p of f.people) expect(words.people[p.key], `${i} ms, ${p.name}`).toContain(p.word);
      if (f.shift) expect(words.status, `${i} ms`).toContain(f.shift.status.word);
    }
    // Minh's yes and the booking land at one instant, so "Said yes" is never on screen in this run and is not reserved.
    expect(words.people[cast.people[0]!.attemptId]).toEqual(["Ringing…", "Talking…", "Covered"]);
    expect(words.status).toEqual(["Calling", "Covered"]); // the run creates and dials at one instant: "Starting" is never on screen
  });
  it("a run that never books never reserves 'Covered'", () => {
    const unbooked = events.filter((e) => e.type !== "shift.filled");
    const w = frameWords(unbooked, frameCast(foldEvents(unbooked)));
    expect(JSON.stringify(w)).not.toMatch(/Covered/);
  });
});
