import { foldEvents, type BoardState, type Lane } from "@shared/board-reducer";
import { LOST_RACE_REASON, type CampaignEvent, type EscalationReason } from "@shared/events";
import { render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardView } from "../src/board/board-view";
import { CallerHears } from "../src/board/caller-hears";
import { NeedsYou } from "../src/board/needs-you";
import { railItems } from "../src/board/timeline";
import { saidYesNotBooked } from "../src/board/words";
import { peopleHeading } from "../src/board/people";
import { shiftStatusLine } from "../src/board/shift-card";
import { heroFrame, frameCast } from "../src/landing/hero-frame";
import { REAL_CALLS, TEST_COUNTS } from "../src/landing/evidence";
import { Hero } from "../src/landing/hero";
import { RunStage } from "../src/landing/run-stage";
import { LandingSections } from "../src/landing/sections";
import { demoRun } from "../src/runs/demo-run";
import { timerReading } from "../src/ui/mono-timer";
import { MonoTimer } from "../src/ui/mono-timer";
import { SiteFooter } from "../src/ui/site-footer";
import { UntrustedText } from "../src/ui/untrusted-text";
import { BARE_CLOCK } from "../src/words/plain-language";
import { callerLine, glueLabel, keepNumberWithUnit, nameList, railEventText } from "../src/words/vocabulary";

const NB = String.fromCharCode(0xa0);
const HY = String.fromCharCode(0x2011);
const CSS = (f: string) => readFileSync(join(__dirname, "..", "src", f), "utf8");
const events = demoRun.events;
const filled = foldEvents(events);
const lane = (name: string): Lane => filled.lanes.find((l) => l.firstName === name)!;
const at = (b: BoardState, s: number) => new Date(Date.parse(b.openedAt!) + s * 1000);

beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => vi.unstubAllGlobals());

/** A Board the scheduler has been handed: nobody booked, with the lanes and the reason given. */
const escalated = (lanes: Lane[], reason: EscalationReason): BoardState => ({
  ...filled, status: "ESCALATED", receipt: null, followups: [], pending: null, flags: [], lanes, escalation: { reason, at: filled.openedAt! },
});
const said = (name: string, over: Partial<Lane>): Lane => ({ ...lane("Minh"), firstName: name, attemptId: `att_${name}`, caregiverId: `cg_${name}`, ...over });

describe("L1: Needs you says what the data shows", () => {
  it("nobody could be called: 'nobody can be called under your rules', in the header and the card", () => {
    const b = escalated([], "no_candidates");
    expect(shiftStatusLine(b)).toBe("Needs you: nobody can be called under your rules");
    render(<NeedsYou board={b} />);
    expect(screen.getByText("Nobody can be called under your rules.")).toBeTruthy();
    expect(screen.queryByText(/nobody could take it/)).toBeNull();
  });
  it("everyone called said no or didn't answer: the current line stays", () => {
    const b = escalated([said("Rosa", { state: "declined" }), said("Grace", { state: "voicemail" })], "waves_exhausted");
    expect(shiftStatusLine(b)).toBe("Needs you: nobody could take it");
    render(<NeedsYou board={b} />);
    expect(screen.getByText("Everyone called said no or didn't answer.")).toBeTruthy();
  });
  it("someone said yes and nobody is booked: says so and names exactly them", () => {
    const b = escalated([
      said("Minh", { state: "held" }),
      said("Ivan", { state: "lost_race", reason: LOST_RACE_REASON.heldAfterYes }),
      said("Omar", { state: "lost_race", reason: LOST_RACE_REASON.heldAfterYes }),
      said("Rafael", { state: "no_answer" }),
      said("Rosa", { state: "declined" }),
    ], "waves_exhausted");
    expect(shiftStatusLine(b)).toBe("Needs you: nobody is booked. Minh, Ivan and Omar said yes earlier.");
    const { container } = render(<NeedsYou board={b} />);
    expect(container.textContent).toContain("Nobody is booked. Minh, Ivan and Omar said yes earlier.");
    expect(container.textContent).not.toContain("Rafael");
    expect(container.textContent).not.toContain("Rosa");
  });
  it("the held Board: Minh's hold was released, so only Ivan and Omar, stood down after saying yes, are named (I1, final review I2)", () => {
    const b = escalated([
      said("Minh", { state: "released", reason: "already booked 08:00–12:00" }),
      said("Ivan", { state: "lost_race", reason: LOST_RACE_REASON.heldAfterYes }),
      said("Omar", { state: "lost_race", reason: LOST_RACE_REASON.heldAfterYes }),
      said("Rafael", { state: "no_answer" }),
    ], "waves_exhausted");
    expect(shiftStatusLine(b)).toBe("Needs you: nobody is booked. Ivan and Omar said yes earlier.");
    // A release is never a standing yes, whatever its free text says: the engine's reasons (rules joined by "; ", the
    // scheduler's own "no", a changed mind, a withdrawn call-out, a started shift) are not read at all.
    for (const reason of ["no valid CPR; unavailable 06:00–12:00", "Dana said no", "Minh changed their mind", "the call-out was withdrawn", "the shift started", "someone else was booked first", undefined]) {
      expect(saidYesNotBooked(escalated([said("Minh", { state: "released", reason })], "waves_exhausted")), String(reason)).toEqual([]);
    }
  });
  it("two different people with one first name are both named (dedup by person, not by name)", () => {
    const b = escalated([said("Ivan", { state: "held" }), said("Ivan", { state: "lost_race", reason: LOST_RACE_REASON.heldAfterYes, caregiverId: "cg_other", attemptId: "att_other" })], "waves_exhausted");
    expect(saidYesNotBooked(b)).toEqual(["Ivan", "Ivan"]);
  });
  it("a call-out escalated before anyone was dialled, with candidates, is not told the rules excluded everyone", () => {
    expect(shiftStatusLine({ ...escalated([], "timer"), candidates: filled.candidates })).toBe("Needs you: nobody could take it");
  });
  it("a yes that was filled while talking is not a yes that waits; and only names the data holds are listed", () => {
    const b = escalated([said("Ivan", { state: "lost_race", reason: LOST_RACE_REASON.filledWhileTalking })], "timer");
    expect(shiftStatusLine(b)).toBe("Needs you: nobody could take it");
  });
  it("a safety escalation keeps its own words", () => {
    expect(shiftStatusLine(escalated([said("Ivan", { state: "released" })], "safety"))).toBe("Needs you");
  });
  it("names are listed in short form", () => {
    expect(nameList(["Ivan"])).toBe("Ivan");
    expect(nameList(["Ivan", "Omar"])).toBe("Ivan and Omar");
    expect(nameList(["A", "B", "C", "D", "E"])).toBe("A, B and 3 others");
  });
});

describe("L2: 'hears' only for a line that was said", () => {
  it("the demo run only plans the callback: the line is planned, the box says 'will hear' and shows no time", () => {
    expect(callerLine(filled)!.planned).toBe(true);
    // What Lan will hear is the callback's own line, the one the landing's 04 quotes, not the in-call line (I2).
    const callback = filled.followups.find((f) => f.kind === "callback")!;
    expect(callerLine(filled)!.text).toBe(callback.line);
    expect(callback.line).toMatch(/^Good news: /);
    render(<CallerHears board={filled} />);
    expect(screen.getByRole("region", { name: "Lan will hear" }).querySelector("time")).toBeNull();
    expect(heroFrame(filled, frameCast(filled)).caller!.hearsPlanned).toBe(true);
  });
  it("a line said in the call (the in-call reply, or no callback planned) keeps 'hears' and its time", () => {
    const said1 = { ...filled, receipt: null, status: "ESCALATED" as const, callerHears: { text: "I've passed this to Dana, who will take it from here.", at: filled.openedAt! } };
    expect(callerLine(said1)!.planned).toBe(false);
    render(<CallerHears board={said1} />);
    const box = screen.getByRole("region", { name: "Lan hears" });
    expect(box.querySelector("time")).not.toBeNull();
    const noCallback = { ...filled, followups: filled.followups.filter((f) => f.kind !== "callback") };
    expect(callerLine(noCallback)!.planned).toBe(false);
    expect(heroFrame(noCallback, frameCast(noCallback)).caller!.hearsPlanned).toBe(false);
  });
  it("the run's frame says 'will hear' for the planned line, at the last frame (reduced motion plays it to the end)", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
    const { container } = render(<RunStage run={demoRun} />);
    const text = container.querySelector("[data-frame]")!.textContent!;
    expect(text).toContain("Lan will hear");
    expect(text).not.toMatch(/Lan hears/);
    expect(text).toContain("Good news: Minh is covering");
  });
});

describe("L3: no 24-hour clock and no ISO date in anything a reader sees", () => {
  // Any clock time without a.m./p.m., one-digit hours included ("5:12", "0:30"; final review I5). A duration with its
  // unit (the timer's "4:08" carries data-unit, the replay's "0:12 / 0:28" data-duration) is not a clock time.
  const clockless = (root: Element) => {
    const c = root.cloneNode(true) as Element;
    c.querySelectorAll("[data-engineers], [data-technical], [data-unit], [data-duration]").forEach((n) => n.remove());
    return c.textContent ?? "";
  };
  const H24 = BARE_CLOCK;
  const ISO = /\d{4}-\d{2}-\d{2}/;
  it("the landing (the hero's receipt, the run's frame and the sections)", () => {
    const roots = [Hero, RunStage, LandingSections].map((C) => render(<C run={demoRun} />).container);
    // A dated record (the hero's real-call cards, the evidence rows, the #hear aside) reads "Dec 13, 2026"; the ISO date
    // is only in its <time datetime>, for machines.
    let stamps = 0;
    for (const root of roots) {
      const c = root.cloneNode(true) as Element;
      for (const t of c.querySelectorAll("time")) if (/^\d{4}-\d{2}-\d{2}$/.test(t.getAttribute("datetime") ?? "")) { stamps++; expect(t.textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/); }
      const text = clockless(c);
      expect(text).not.toMatch(H24);
      expect(text).not.toMatch(ISO);
    }
    expect(stamps).toBe(REAL_CALLS.length * 2 + TEST_COUNTS.filter((t) => t.date).length + 1);
  });
  it("the gate catches a lone one-digit hour and leaves spelled times and durations alone", () => {
    for (const bad of ["until 5:12.", "until 0:30.", "at 17:05", "5:12"]) expect(bad, bad).toMatch(H24);
    for (const ok of [`until 5:12${NB}a.m.`, "at 12:30 a.m.", "5:02:18 a.m.", "41 seconds ago"]) expect(ok, ok).not.toMatch(H24);
  });

  /** The demo run up to Minh's yes, then held for approval until `holdUntil` (the reducer writes its own line for it). */
  const heldUntil = (holdUntil: string, escalate = false): BoardState => {
    const cut = events.findIndex((e) => e.type === "shift.filled");
    const before = events.slice(0, cut);
    const last = before.at(-1)!;
    const minh = lane("Minh");
    const pend = { ...last, id: last.id + 1, type: "campaign.pending_approval", attemptId: minh.attemptId, caregiverId: minh.caregiverId, firstName: "Minh", holdUntil, onTimeout: "keep_waiting" } as CampaignEvent;
    const esc = { ...last, id: last.id + 2, type: "campaign.escalated", reason: "approval_pending" } as CampaignEvent;
    return foldEvents([...before, pend, ...(escalate ? [esc] : [])]);
  };
  // America/New_York: 10:12Z is 5:12 a.m.; 05:30Z the next day is 12:30 a.m. (the 24-hour clock's "0:30").
  const HELD_512 = "2026-12-10T10:12:00.000Z";
  const HELD_030 = "2026-12-11T05:30:00.000Z";
  const HELD_1705 = "2026-12-10T22:05:00.000Z";

  it("the real pending_approval line spells a one-digit hour and a time past midnight", () => {
    const line = (b: BoardState) => b.timeline.find((t) => t.text.startsWith("Holding the shift"))!.text;
    // The reducer spells its own clock where it writes it (final re-review N1): the web never guesses which "5:12" is a time.
    expect(line(heldUntil(HELD_512))).toBe("Holding the shift for Minh until 5:12 a.m. Waiting for you to confirm.");
    expect(railEventText(line(heldUntil(HELD_512)))).toBe(`Holding the shift for Minh until 5:12${NB}a.m. Waiting for you to confirm.`);
    expect(line(heldUntil(HELD_030))).toBe("Holding the shift for Minh until 12:30 a.m. Waiting for you to confirm.");
    expect(railEventText(line(heldUntil(HELD_030)))).toBe(`Holding the shift for Minh until 12:30${NB}a.m. Waiting for you to confirm.`);
    expect(railEventText(line(heldUntil(HELD_1705)))).toBe(`Holding the shift for Minh until 5:05${NB}p.m. Waiting for you to confirm.`);
    for (const b of [heldUntil(HELD_512), heldUntil(HELD_030), heldUntil(HELD_1705)]) {
      for (const t of b.timeline) expect(railEventText(t.text), t.text).not.toMatch(H24);
    }
  });

  // The replay at every event is scanned in board-view.test.tsx's every-step loop, which renders each step once for both scans.
  /** The demo run up to Minh's yes, then `extra` engine events; the reducer writes their lines. */
  const after = (...extra: Record<string, unknown>[]): BoardState => {
    const before = events.slice(0, events.findIndex((e) => e.type === "shift.filled"));
    const last = before.at(-1)!;
    return foldEvents([...before, ...extra.map((x, i) => ({ ...last, id: last.id + 1 + i, ...x }) as CampaignEvent)]);
  };
  // What the engine writes for Minh booked elsewhere with an expired card (web/test/rail-rule-reasons-engine.test.ts).
  const RULES_SAY_NO = "already booked 08:00–12:00; CPR expired 2026-11-30";

  it("every Board state in the matrix: filled, held (5:12 and past midnight), escalated, a rule-excluded yes, a released hold", () => {
    const minh = lane("Minh");
    const held = { type: "campaign.pending_approval", attemptId: minh.attemptId, caregiverId: minh.caregiverId, firstName: "Minh", holdUntil: HELD_512, onTimeout: "keep_waiting" };
    const states: [string, BoardState][] = [
      ["filled", filled],
      ["held 5:12", heldUntil(HELD_512)],
      ["held 0:30", heldUntil(HELD_030)],
      ["escalated while held", heldUntil(HELD_512, true)],
      ["a yes the rules don't allow (re-review NB1)", after({ type: "attempt.outcome", attemptId: minh.attemptId, outcome: "ineligible", reason: RULES_SAY_NO })],
      ["a hold released for two rule reasons (re-review NB1)", after(held, { type: "campaign.hold_released", caregiverId: minh.caregiverId, firstName: "Minh", reason: RULES_SAY_NO })],
    ];
    for (const [name, b] of states) {
      const { container, unmount } = render(<BoardView board={b} now={at(b, 41)} snapping={false} source="sim" campaignId="cmp_demo_run" />);
      expect(clockless(container), name).not.toMatch(H24);
      expect(clockless(container), name).not.toMatch(ISO);
      unmount();
    }
  });
  it("the landing rail says a rule's window and date, and the shift's range, the way the Board does", () => {
    const rows = [...render(<Hero run={demoRun} />).container.querySelectorAll("ol li time + bdi, ol li bdi")].map((n) => n.textContent!).join("\n");
    expect(rows).toMatch(/6:00\sa\.m\.–12:00\sp\.m\. until March 1, 2027/);
    expect(rows).toMatch(/8:00\sa\.m\.–12:00\sp\.m\. shift/);
  });
});

describe("L5: a number never parts from its unit", () => {
  it("UntrustedText glue re-joins what cleaning flattens", () => {
    const { container } = render(<UntrustedText text="Minh is covering Mrs. Alvarez at 8 a.m. now" glue />);
    expect(container.textContent).toContain(`8${NB}a.m.`);
    expect(render(<UntrustedText text="at 8 a.m." />).container.textContent).toBe("at 8 a.m.");
  });
  it("the Lan hears box and the Not-called list keep times whole", () => {
    render(<CallerHears board={filled} />);
    expect(screen.getByRole("region", { name: /Lan/ }).textContent).toContain(`8${NB}a.m.`);
    render(<LandingSections run={demoRun} />);
    const list = screen.getByRole("table", { name: /^Not called, and why/ });
    expect(list.textContent).toContain(`8:00${NB}a.m.–12:00${NB}p.m.`);
    expect(list.textContent).not.toMatch(/\d:\d\d [ap]\.m\./); // never a plain space between a time and its a.m./p.m.
  });
  it("keepNumberWithUnit binds each time to its a.m./p.m.", () => {
    expect(keepNumberWithUnit("already booked 8:00 a.m.–12:00 p.m.")).toBe(`already booked 8:00${NB}a.m.–12:00${NB}p.m.`);
  });
});

describe("L7 and final review I4: rail sentences", () => {
  it("a decline's reason is Covered's summary, said in the product voice: no quote marks, one full stop", () => {
    expect(railEventText("Rosa couldn't make it: can't do mornings now.")).toBe("Rosa couldn't make it: can't do mornings now.");
    expect(railEventText("Rosa couldn't make it: I can't do mornings now.")).toBe("Rosa couldn't make it: I can't do mornings now.");
    expect(railEventText("Rosa couldn't make it: can't do mornings now..")).toBe("Rosa couldn't make it: can't do mornings now.");
    expect(railEventText("Rosa couldn't make it.")).toBe("Rosa couldn't make it.");
    expect(railEventText("Rosa couldn't make it: can't do mornings now.")).not.toMatch(/[\u201C\u201D"]/);
  });
  it("a decline with no words held gets no quote card, no 'said' label and no human voice, on the rail or in the row", () => {
    // Rosa declined with a reason and no turns the Board still holds: the reason is the model's summary (decline_shift).
    const rosa: Lane = { ...lane("Rosa"), state: "declined", reason: "can't do mornings now", turns: [], decisiveLine: undefined, decisiveAt: undefined };
    const b: BoardState = { ...filled, lanes: filled.lanes.map((l) => (l.firstName === "Rosa" ? rosa : l)) };
    expect(railItems(b).filter((i) => i.kind === "quote" && i.name === "Rosa")).toEqual([]);
    const { container } = render(<BoardView board={b} now={at(b, 41)} snapping={false} source="sim" campaignId="cmp_demo_run" />);
    const rail = screen.getByRole("list", { name: "Events in order" });
    expect(within(rail).queryByRole("figure", { name: "Rosa said" })).toBeNull();
    const sentence = [...rail.querySelectorAll("li")].find((li) => li.textContent!.startsWith("Rosa couldn't make it"))!;
    expect(sentence.querySelector("bdi")!.textContent).toBe("Rosa couldn't make it: I can't do mornings now.");
    expect(sentence.querySelector(".voice-human, q")).toBeNull();
    const row = [...within(screen.getByRole("region", { name: "Who Covered called" })).getAllByRole("listitem")].find((li) => li.textContent!.includes("Rosa"))!;
    expect(row.querySelector("q, .voice-human")).toBeNull();
    expect(row.textContent).not.toContain("mornings");
    expect(container.textContent).not.toMatch(/\u201Ccan't do mornings/);
  });
  it("the landing, the Board and the replay word the decline identically", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
    const rowText = (root: ParentNode) => [...root.querySelectorAll("li bdi")].map((n) => n.textContent).find((t) => t!.startsWith("Rosa couldn't make it"));
    const landing = rowText(render(<Hero run={demoRun} />).container);
    const board = rowText(render(<BoardView board={filled} now={at(filled, 41)} snapping={false} source="sim" campaignId="cmp_demo_run" />).container);
    expect(landing).toBe("Rosa couldn't make it: I can't do mornings now.");
    expect(board).toBe(landing); // the replay renders this same BoardView (pages/replay-page.tsx)
  });
  it("a released hold says whose booking it is", () => {
    expect(railEventText("Stopped holding the shift for Minh: already booked 08:00–12:00."))
      .toBe(`Stopped holding the shift for Minh: Minh is booked elsewhere 8:00${NB}a.m.–12:00${NB}p.m.`);
    // Any other reason is left as the engine wrote it.
    expect(railEventText("Stopped holding the shift for Minh: Minh changed their mind.")).toBe("Stopped holding the shift for Minh: Minh changed their mind.");
  });
});

describe("final re-review N1: only the reducer's own clock is spelled, never a time in free text", () => {
  const cut = events.findIndex((e) => e.type === "shift.filled");
  const before = events.slice(0, cut);
  const last = before.at(-1)!;
  /** The demo run up to Minh's yes plus `extra` events, folded by the real reducer; the rail sentences as people read them. */
  const rail = (...extra: Record<string, unknown>[]): string[] => {
    const added = extra.map((x, i) => ({ ...last, id: last.id + 1 + i, ...x }) as CampaignEvent);
    return foldEvents([...before, ...added]).timeline.slice(-extra.length).map((t) => railEventText(t.text));
  };
  const rosa = lane("Rosa");
  const minh = lane("Minh");
  const sp = (t: string) => t.replaceAll(NB, " ");
  const declined = (reason: string) => ({ type: "attempt.outcome", attemptId: rosa.attemptId, outcome: "declined", reason });
  const held = { type: "campaign.pending_approval", attemptId: minh.attemptId, caregiverId: minh.caregiverId, firstName: "Minh", holdUntil: "2026-12-10T10:12:00.000Z", onTimeout: "keep_waiting" };
  const released = (reason: string) => ({ type: "campaign.hold_released", caregiverId: minh.caregiverId, firstName: "Minh", reason });

  it("a decline reason keeps its times as written: a lone time, a range and durations", () => {
    expect(rail(declined("has a doctor appointment at 2:30"))).toEqual(["Rosa couldn't make it: has a doctor appointment at 2:30."]);
    expect(rail(declined("can't do 2:30–4:00"))).toEqual(["Rosa couldn't make it: can't do 2:30–4:00."]);
    // keepNumberWithUnit only glues a number to the next word (no-break space); the digits are left as written.
    expect(rail(declined("already talked 4:25 and has 0:18 min left")).map(sp)).toEqual(["Rosa couldn't make it: already talked 4:25 and has 0:18 min left."]);
  });
  it("a release reason keeps its times as written: a lone time and a range", () => {
    expect(rail(held, released("needs to leave at 2:30"))[1]).toBe("Stopped holding the shift for Minh: needs to leave at 2:30.");
    expect(rail(held, released("can only do 2:30–4:00"))[1]).toBe("Stopped holding the shift for Minh: can only do 2:30–4:00.");
    expect(rail(held, released("already booked 2:30–4:00"))[1]).toBe("Stopped holding the shift for Minh: already booked 2:30–4:00."); // not the engine's form
  });
  it("a scheduler's note keeps its times as written", () => {
    expect(rail({ type: "scheduler.flag", text: "Call back at 2:30" })).toEqual(["Call back at 2:30"]);
  });
  it("rule reasons joined with '; ' are spelled part by part in every sentence that carries them (re-review NB1)", () => {
    const ineligible = (reason: string) => ({ type: "attempt.outcome", attemptId: minh.attemptId, outcome: "ineligible", reason });
    const skipped = (reason: string) => ({ type: "attempt.skipped", caregiverId: "cg_beatriz", firstName: "Beatriz", reason });
    const two = "already booked 08:00–12:00; CPR expired 2026-11-30";
    expect(rail(ineligible(two)).map(sp)).toEqual(["Minh can't take it under your rules: already booked 8:00 a.m.–12:00 p.m.; CPR expired November 30, 2026."]);
    expect(sp(rail(held, released(two))[1]!)).toBe("Stopped holding the shift for Minh: Minh is booked elsewhere 8:00 a.m.–12:00 p.m.; CPR expired November 30, 2026.");
    expect(rail(ineligible("quiet hours until 06:00; would reach 42.5 h; unavailable 06:00–12:00 until 2027-03-01")).map(sp))
      .toEqual(["Minh can't take it under your rules: quiet hours until 6:00 a.m.; would reach 42.5 hours; unavailable 6:00 a.m.–12:00 p.m. until March 1, 2027."]);
    expect(rail(skipped("CPR expired 2026-11-30")).map(sp)).toEqual(["Didn't call Beatriz: CPR expired November 30, 2026."]);
    expect(rail(skipped("no longer eligible"))).toEqual(["Didn't call Beatriz: no longer eligible."]);
    for (const t of [...rail(ineligible(two)), ...rail(held, released(two)), ...rail(skipped("CPR expired 2026-11-30"))]) {
      expect(t, t).not.toMatch(BARE_CLOCK);
      expect(t, t).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    }
  });
  it("a free-text part next to a rule part stays as written (re-review NB1)", () => {
    expect(sp(rail(held, released("Dana said no at 2:30; unavailable 06:00–12:00 until 2027-03-01"))[1]!))
      .toBe("Stopped holding the shift for Minh: Dana said no at 2:30; unavailable 6:00 a.m.–12:00 p.m. until March 1, 2027.");
    expect(sp(rail(held, released("back at 2:30–4:00; already booked 08:00–12:00"))[1]!))
      .toBe("Stopped holding the shift for Minh: back at 2:30–4:00; Minh is booked elsewhere 8:00 a.m.–12:00 p.m.");
    expect(rail({ type: "attempt.outcome", attemptId: minh.attemptId, outcome: "ineligible", reason: "starts 2:30; 2026-11-30" }))
      .toEqual(["Minh can't take it under your rules: starts 2:30; 2026-11-30."]); // neither part is an evaluate.ts reason
  });
  it("the reducer's own lone time and ranges are still spelled, once", () => {
    expect(rail(held)).toEqual([`Holding the shift for Minh until 5:12${NB}a.m. Waiting for you to confirm.`]);
    expect(rail({ type: "offer.partial", offerId: "of_1", attemptId: rosa.attemptId, caregiverId: rosa.caregiverId, firstName: "Rosa", startAt: "2026-12-10T14:00:00.000Z", endAt: "2026-12-10T17:00:00.000Z" }))
      .toEqual([`Rosa can do 9:00${NB}a.m.–12:00${NB}p.m.`]);
    expect(railEventText(foldEvents(events).timeline[0]!.text)).toBe(`Lan can't make it to Mrs. Alvarez's 8:00${NB}a.m.–12:00${NB}p.m. shift.`);
    // The engine's own templates inside a sentence: an evaluate.ts reason and a catalog rule sentence.
    expect(rail(held, released("already booked 08:00–12:00"))[1]).toBe(`Stopped holding the shift for Minh: Minh is booked elsewhere 8:00${NB}a.m.–12:00${NB}p.m.`);
    expect(rail({ type: "attempt.skipped", caregiverId: "cg_xu", firstName: "Xu", reason: "quiet hours until 06:00" })).toEqual([`Didn't call Xu: quiet hours until 6:00${NB}a.m.`]);
    const [rule] = rail({ type: "rule.proposed", proposalId: "pr_1", caregiverId: rosa.caregiverId, firstName: "Rosa", sentence: "Don't offer Rosa shifts between 06:00 and 12:00 until 2027-03-01." });
    expect(rule).toContain(`6:00${NB}a.m.–12:00${NB}p.m.`);
    expect(sp(rule!)).toBe("Suggested a rule after Rosa's call: Don't offer Rosa shifts 6:00 a.m.–12:00 p.m. until March 1, 2027. It is not in use.");
  });
});

describe("L9: call-out never breaks at its hyphen", () => {
  it("the glue list uses a non-breaking hyphen in headings, and the hero keeps it whole with no-wrap", () => {
    expect(glueLabel("Watch a call-out get covered.")).toBe(`Watch a call${HY}out get covered.`);
    const { container } = render(<LandingSections run={demoRun} />);
    const h = [...container.querySelectorAll("h2")].map((n) => n.textContent);
    expect(h.some((t) => /call-out/.test(t!))).toBe(false);
    // The hero's h1 keeps the plain hyphen (it is read aloud and copied) inside a span that never wraps.
    const hero = render(<Hero run={demoRun} />).container;
    expect(hero.querySelector("h1 > span")!.textContent).toBe("call-out");
    expect(CSS("landing/hero.module.css")).toMatch(/\.nw\s*\{\s*white-space:\s*nowrap;/);
  });
});

describe("L8, L10, L14: layout and wording", () => {
  it("the rail puts the time under the sentence below 48rem", () => {
    expect(CSS("board/panels.module.css")).toMatch(/@media \(max-width: 47\.99em\)\s*\{[^}]*\.timeline li \{\s*grid-template-columns: minmax\(0, 1fr\)/);
  });
  it("the staff pages keep a 16px gutter on a phone", () => {
    expect(CSS("staff/staff.module.css")).toMatch(/\.page \{[^}]*padding-inline: var\(--space-4\)/);
  });
  // US English: "licenses", never "licence", anywhere a reader sees.
  it("the footer and the landing say licenses (US English)", () => {
    const text = render(<><LandingSections run={demoRun} /><SiteFooter /></>).container.textContent!;
    expect(text.match(/\blicences?\b/gi)).toBeNull();
    expect(text).toContain("Font licenses");
    expect(text).toContain("MIT license");
  });
});

describe("L12: the heading follows the tense of the call-out", () => {
  it("present while a phone is open, past once nothing is", () => {
    expect(peopleHeading(filled)).toBe("Who Covered called");
    const ringing = { ...filled, status: "DIALING" as const, receipt: null, lanes: [{ ...lane("Minh"), state: "ringing" as const }] };
    expect(peopleHeading(ringing)).toBe("Who we're calling");
    expect(peopleHeading({ ...filled, status: "DIALING", receipt: null, lanes: [] })).toBe("Who we're calling");
    expect(peopleHeading({ ...filled, lanes: [] })).toBe("Who Covered called"); // a finished call-out nobody was called for
  });
});

describe("L13: the timer has a unit and a spoken duration", () => {
  it("shows min (or h) after the clock face and reads the duration in words", () => {
    const b = { ...filled, status: "DIALING" as const, receipt: null, closedAt: null };
    const now = at(b, 248);
    const { container } = render(<MonoTimer board={b} now={now} size="compact" />);
    expect(timerReading(b, now).ms).toBe(248_000);
    const face = container.querySelector("time")!;
    expect(face.textContent).toBe("4:08");
    expect(face.getAttribute("data-unit")).toBe("min");
    expect(face.getAttribute("title")).toBe("4 minutes 8 seconds");
    expect(face.getAttribute("aria-label")).toBe("4 minutes 8 seconds"); // read in words, not as "4:08"
    const hour = render(<MonoTimer board={b} now={at(b, 5649)} />).container.querySelector("time")!;
    expect(hour.getAttribute("data-unit")).toBe("h");
    expect(readFileSync(join(__dirname, "..", "src/ui/mono-timer.module.css"), "utf8")).toContain("attr(data-unit)");
  });
});

describe("L15: the family contact is introduced by role", () => {
  it("says 'the family (Sofia)'", () => {
    const text = heroFrame(filled, frameCast(filled)).stamp!.next!;
    expect(text).toContain("the family (Sofia)");
  });
});

// Keep a reference so an unused import never hides a missing export.
void ({} as CampaignEvent);

describe("a call only cut short by a hold is not a yes (owner, 2026-12-12)", () => {
  it("someone told mid-call that the shift was held, who never said yes, is not named as having said yes", () => {
    const b = escalated([said("Ivan", { state: "lost_race", reason: LOST_RACE_REASON.held }), said("Omar", { state: "lost_race", reason: LOST_RACE_REASON.heldAfterYes })], "waves_exhausted");
    expect(saidYesNotBooked(b)).toEqual(["Omar"]);
  });
});
