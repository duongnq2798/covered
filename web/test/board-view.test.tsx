import { foldEvents, type BoardState, type Lane } from "@shared/board-reducer";
import { LOST_RACE_REASON, SYSTEM_CANCEL_SHIFT_ENDED, type CampaignEvent } from "@shared/events";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BoardView } from "../src/board/board-view";
import { holdSentence, NeedsYou } from "../src/board/needs-you";
import { shiftStatusLine } from "../src/board/shift-card";
import { SuggestedRules } from "../src/board/suggested-rules";
import { TechnicalDetails } from "../src/board/technical-details";
import { demoRun } from "../src/runs/demo-run";
import { BARE_CLOCK, plainLanguageViolations } from "../src/words/plain-language";

const events = demoRun.events;
const filled = foldEvents(events);
const filledAt = events.findIndex((e) => e.type === "shift.filled");
const open = foldEvents(events.slice(0, filledAt - 2));
const at = (b: BoardState, s: number) => new Date(Date.parse(b.openedAt!) + s * 1000);
const base = events[0]!;
const flagEvent = (id: number, text: string): CampaignEvent => ({ ...base, id, at: "2026-12-10T12:30:00.000Z", type: "scheduler.flag", attemptId: null, caregiverId: null, text } as CampaignEvent);
const ruleEvent = (id: number, sentence: string): CampaignEvent => ({ ...base, id, at: "2026-12-10T12:31:00.000Z", type: "rule.proposed", proposalId: `p${id}`, caregiverId: "cg_1", firstName: "Rosa", sentence } as CampaignEvent);
const lane = (b: BoardState, name: string) => b.lanes.find((l) => l.firstName === name)!;

const view = (b = filled, extra: Partial<Parameters<typeof BoardView>[0]> = {}) =>
  render(<BoardView board={b} now={at(b, 41)} snapping={false} source="sim" campaignId="cmp_demo_run" {...extra} />);
/** Everything on the Board except Technical details, where machine words may live (spec §3.1). */
const visibleText = (root: HTMLElement) => {
  const copy = root.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[data-technical]").forEach((d) => d.remove());
  return copy.textContent ?? "";
};

describe("Board order and words (spec §3.5)", () => {
  it("reads shift card, Needs you, receipt, people, feed, suggested rule, why, technical details, in that order", () => {
    const { container } = view();
    const names = [...container.querySelectorAll("section[aria-label], section[aria-labelledby], details[data-technical]")].map((el) =>
      el.getAttribute("aria-label") ?? el.querySelector("h2, summary")?.textContent);
    // The demo run suggests a rule after Rosa's call. Nothing on this page can turn it on, so it is a neutral card of its
    // own, and nothing on the covered Board needs the scheduler (review I3).
    expect(names).toEqual(["Shift", "Booked: Minh for Mrs. Alvarez", "Who Covered called", "What happened", "Lan will hear", "Suggested rule", "Why these people", "Technical details"]);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });

  it("the shift card says client, weekday and time, who can't make it, the status in words, and the frozen time", () => {
    view();
    const shift = screen.getByRole("region", { name: "Shift" });
    // 2026-12-10T13:00Z is Thursday 8:00 a.m. in America/New_York.
    expect(within(shift).getByRole("heading", { level: 1 }).textContent).toBe("Mrs. Alvarez · Thu 8:00\u00A0a.m.–12:00\u00A0p.m.");
    expect(shift.textContent).toContain("Lan can't make it · Called in sick"); // the name stays in its <bdi> (D9)
    expect(within(shift).getByText("Covered by Minh")).toBeTruthy();
    expect(within(shift).getByText("Covered in")).toBeTruthy();
    expect(within(shift).getByText("Simulated run")).toBeTruthy();
    expect(within(shift).getByText("Call-out", { selector: ".eyebrow" })).toBeTruthy();
  });

  it("an open shift's eyebrow names the page: One open shift", () => {
    view(open);
    expect(within(screen.getByRole("region", { name: "Shift" })).getByText("One open shift")).toBeTruthy();
  });

  it("people rows: initial avatar, name, one reason, a status word, the deciding words in their own voice", () => {
    view();
    const rows = within(screen.getByRole("region", { name: "Who Covered called" })).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("data-state"))).toEqual(["covered", "settled", "settled"]);
    expect(rows.map((r) => r.getAttribute("data-key"))).toEqual(["att_1", "att_2", "att_3"]);
    expect(rows[0]!.querySelector("[data-avatar]")!.textContent).toBe("M");
    expect(rows[0]!.textContent).toContain("Minh");
    expect(rows[0]!.textContent).toContain("worked with Mrs. Alvarez 6×");
    expect(rows[0]!.textContent).toContain("Covered");
    expect(rows[0]!.textContent).toContain("Played by AI");
    expect(rows[1]!.textContent).toContain("Left a message");
    expect(rows[1]!.querySelector(".voice-human")).toBeNull(); // a voicemail greeting is never quoted as Grace's words
    expect(rows[2]!.textContent).toContain("Couldn't make it");
    expect(rows[2]!.querySelector(".voice-human")!.textContent).toBe("Sorry, I can't. I can't do mornings now.");
  });

  it("never sets a reason in the person's voice: a decline's reason is the model's summary, and Covered's own reasons are Covered's (final review I4)", () => {
    const released: Lane = { ...lane(filled, "Rosa"), state: "released", reason: "the call-out was withdrawn", decisiveLine: undefined, decisiveAt: undefined, turns: [] };
    const declined: Lane = { ...released, attemptId: "att_9", state: "declined", reason: "my car broke down" };
    view({ ...filled, lanes: [lane(filled, "Minh"), released, declined] });
    const rows = within(screen.getByRole("region", { name: "Who Covered called" })).getAllByRole("listitem");
    expect(rows[1]!.querySelector(".voice-human")).toBeNull();
    expect(rows[1]!.textContent).not.toContain("withdrawn");
    expect(rows[2]!.querySelector(".voice-human, q")).toBeNull();
    expect(rows[2]!.textContent).not.toContain("my car broke down");
  });

  it("the default view is plain; the engineer words are all inside Technical details", () => {
    const { container } = view();
    expect(plainLanguageViolations(visibleText(container))).toEqual([]);
    const tech = container.querySelector("details[data-technical]")!;
    expect(tech.hasAttribute("open")).toBe(false);
    expect(tech.textContent).toMatch(/accept_shift/);
    expect(tech.textContent).toMatch(/simulated, not timed/);
    expect(tech.textContent).not.toMatch(/\d+ ms/); // P13: a simulated run shows no millisecond, even here
    expect(tech.textContent).toMatch(/bk_1/);
    expect(visibleText(container)).not.toMatch(/bk_/);
  });

  it("the default view is plain at every step of the run, with every clock time spelled (final review I5)", () => {
    for (let n = 1; n <= events.length; n++) {
      const b = foldEvents(events.slice(0, n));
      const { container, unmount } = view(b);
      expect(plainLanguageViolations(visibleText(container)), `after event ${n}`).toEqual([]);
      const clocks = container.cloneNode(true) as HTMLElement;
      clocks.querySelectorAll("[data-technical], [data-engineers], [data-unit], [data-duration]").forEach((d) => d.remove());
      expect(clocks.textContent, `after event ${n}`).not.toMatch(BARE_CLOCK);
      unmount();
    }
  }, 20_000); // renders the whole Board once per event: about 3 s alone, and it passed 5 s under the full suite's parallel load

  it("Why these people: ranked reasons, who needs your OK, and who was not called, as sentences", () => {
    view();
    const why = screen.getByRole("region", { name: "Why these people" });
    expect(within(why).getByText("Tuan: would reach 42 hours")).toBeTruthy();
    expect(within(why).getByText("Beatriz: CPR expired Nov 30")).toBeTruthy();
    expect(within(why).getByText("Chloe: already booked 8:00 a.m.–12:00 p.m.")).toBeTruthy(); // plain spaces: the matcher folds the NBSP (D8)
    const best = within(why).getAllByRole("list", { name: "Best first" })[0]!;
    expect(within(best).getAllByRole("listitem")).toHaveLength(6);
    expect(within(best).getAllByRole("listitem")[0]!.textContent).toBe("1Minh: worked with Mrs. Alvarez 6×, 2\u00A0min away · called");
    fireEvent.click(within(why).getByText("Show the other 10"));
    expect(within(within(why).getByRole("list", { name: "The others who can go" })).getAllByRole("listitem")).toHaveLength(10);
  });

  it("Why these people has a designed state before the ranking, and says when nobody was called", () => {
    const { unmount } = view(foldEvents(events.slice(0, 1)));
    expect(within(screen.getByRole("region", { name: "Why these people" })).getByText("Covered is still checking who can go.")).toBeTruthy();
    unmount();
    const late = { ...foldEvents(events.slice(0, 1)), status: "ESCALATED" as const, escalation: { reason: "shift_already_started" as const, at: base.at } };
    view(late);
    const why = screen.getByRole("region", { name: "Why these people" });
    expect(within(why).getByText("Nobody was called.")).toBeTruthy();
    expect(within(why).getByText("The call-out came after the shift started; nobody was called.")).toBeTruthy();
  });

  it("never says Covered or booked before the receipt exists", () => {
    for (const b of [{ ...open, status: "DIALING" as const }, foldEvents(events.slice(0, filledAt)), { ...filled, receipt: null }]) {
      const { container, unmount } = view(b, { now: at(b, 15) });
      expect(visibleText(container)).not.toMatch(/\bCovered (by|in)\b|\bBooked\b/);
      expect(container.querySelector("li[data-state='covered']")).toBeNull();
      unmount();
    }
  });

  it("names are untrusted: a hostile name stays one line of text (Review Focus 1)", () => {
    const evil = { ...filled, lanes: filled.lanes.map((l, i) => (i === 1 ? { ...l, firstName: `‮${"x".repeat(200)}<img src=x>` } : l)) };
    const { container } = view(evil);
    expect(container.querySelector("img")).toBeNull();
    const row = within(screen.getByRole("region", { name: "Who Covered called" })).getAllByRole("listitem")[1]!;
    expect(row.textContent).not.toContain("‮");
    expect(row.querySelector("[data-avatar]")!.textContent).toBe("X"); // the Avatar's own hook, not the first hidden span (D10)
    expect(row.textContent!.length).toBeLessThan(120);
  });

  it("keeps hostile words a person said inert in their row and in the rail (lane-card case, G1)", () => {
    const words = "<script>alert(1)</script>‮gnp.exe";
    const rosa: Lane = { ...lane(filled, "Rosa"), decisiveLine: words, decisiveAt: filled.openedAt!, turns: [{ speaker: "person", text: words, interrupted: false, at: filled.openedAt! }] };
    const { container } = view({ ...filled, lanes: [lane(filled, "Minh"), rosa] });
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).not.toContain("‮");
    const row = within(screen.getByRole("region", { name: "Who Covered called" })).getAllByRole("listitem")[1]!;
    expect(row.querySelector(".voice-human")!.textContent).toBe("<script>alert(1)</script>gnp.exe");
    expect(within(screen.getByRole("list", { name: "Events in order" })).getByRole("figure", { name: "Rosa said" }).textContent).toContain("<script>alert(1)</script>gnp.exe");
  });

  it("while the shift is only held, a person who lost the race reads that someone else said yes, never that it is taken (review I1)", () => {
    const ivan: Lane = { ...lane(filled, "Grace"), attemptId: "att_i", firstName: "Ivan", state: "lost_race", reason: LOST_RACE_REASON.held, decisiveLine: undefined, decisiveAt: undefined, turns: [] };
    const held: BoardState = { ...open, status: "PENDING_APPROVAL", receipt: null, pending: { attemptId: "att_1", caregiverId: "cg_minh", firstName: "Minh", holdUntil: "2026-12-10T10:10:00.000Z", onTimeout: "keep_waiting" }, lanes: [{ ...lane(open, "Minh"), state: "held" }, ivan] };
    const { unmount } = view(held);
    const row = () => within(screen.getByRole("region", { name: "Who Covered called" })).getAllByRole("listitem")[1]!;
    expect(row().textContent).toContain("Someone else said yes first");
    expect(document.body.textContent).not.toMatch(/took it|is taken/);
    unmount();
    // Booked: now it is true.
    view({ ...filled, lanes: [lane(filled, "Minh"), { ...ivan, reason: null }] });
    expect(row().textContent).toContain("Someone else took it first");
  });

  it("a person told the call-out was withdrawn reads Not needed anymore", () => {
    const ivan: Lane = { ...lane(filled, "Grace"), attemptId: "att_i", firstName: "Ivan", state: "lost_race", reason: LOST_RACE_REASON.withdrawn, decisiveLine: undefined, decisiveAt: undefined, turns: [] };
    view({ ...open, status: "CANCELLED", receipt: null, lanes: [ivan] });
    expect(within(screen.getByRole("region", { name: "Who Covered called" })).getByRole("listitem").textContent).toContain("Not needed anymore");
  });

  it("with two yeses and one receipt, only the receipt's person reads Covered (lane-card case)", () => {
    const second: Lane = { ...lane(filled, "Rosa"), state: "won", decisiveLine: "Yes!", decisiveAt: filled.openedAt! };
    view({ ...filled, lanes: [lane(filled, "Minh"), second] });
    const rows = within(screen.getByRole("region", { name: "Who Covered called" })).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("data-state"))).toEqual(["covered", "yes"]);
    expect(rows[0]!.textContent).toContain("Covered");
    expect(rows[1]!.textContent).toContain("Said yes");
    expect(rows[1]!.textContent).not.toContain("Covered");
  });

  it("the live region says the booking in a sentence", () => {
    view();
    expect(screen.getByRole("status").textContent).toBe("Covered. Minh is booked for Mrs. Alvarez.");
  });
});

describe("Needs you (ruling B9)", () => {
  const withStatus = (b: BoardState, status: BoardState["status"], pending: BoardState["pending"] = null): BoardState => ({ ...b, status, pending, flags: [], proposals: [] });
  const hold = (onTimeout: "book" | "keep_waiting") => withStatus(open, "PENDING_APPROVAL", { attemptId: "a1", caregiverId: "cg_1", firstName: "Minh", holdUntil: "2026-12-10T10:10:00.000Z", onTimeout });

  it("is absent when nothing needs the scheduler", () => {
    const { container } = render(<NeedsYou board={withStatus(open, "DIALING")} />);
    expect(container.innerHTML).toBe("");
  });

  it("a hold says the deadline and what happens if nobody confirms, in words true to the engine", () => {
    render(<NeedsYou board={hold("keep_waiting")} />);
    expect(screen.getByRole("heading", { level: 2, name: "Needs you" })).toBeTruthy();
    expect(screen.getByText("Covered is holding the shift for Minh. If nobody confirms by 5:10 a.m., Covered keeps waiting for you.")).toBeTruthy();
    expect(holdSentence(hold("book").pending!, open.tz)).toBe("Covered is holding the shift for Minh. If nobody confirms by 5:10\u00A0a.m., Covered books Minh if your rules still allow it.");
  });

  it("on the Board page the approval card carries the deadline, so it is not said twice", () => {
    render(<NeedsYou board={hold("keep_waiting")} approval={<p>card</p>} />);
    const needs = screen.getByRole("region", { name: "Needs you" });
    expect(within(needs).getByText("card")).toBeTruthy();
    expect(within(needs).queryByText(/Covered is holding the shift/)).toBeNull();
  });

  it("keeps the approval card in one place after the hold ends, without saying anything needs you", () => {
    const card = <p data-testid="card">Booked Minh at 5:03 a.m.</p>;
    const { rerender, container } = render(<NeedsYou board={hold("keep_waiting")} approval={card} />);
    const before = screen.getByTestId("card");
    rerender(<NeedsYou board={withStatus(filled, "FILLED")} approval={card} />);
    expect(screen.getByTestId("card")).toBe(before); // the same node: the card's own state survives
    expect(screen.queryByRole("heading", { name: "Needs you" })).toBeNull();
    expect(container.querySelector("section")!.getAttribute("data-state")).toBe("none");
  });

  it("an escalation says why, and flags and suggested rules stay, the rule in plain times", () => {
    const esc = { ...withStatus(open, "ESCALATED"), escalation: { reason: "waves_exhausted" as const, at: "2026-12-10T10:05:00.000Z" }, flags: foldEvents([flagEvent(9001, "Call the family")], open).flags, proposals: foldEvents([ruleEvent(9002, "Don't offer Rosa shifts between 06:00 and 12:00 until 2027-03-01.")], open).proposals.slice(-1) };
    render(<NeedsYou board={esc} />);
    expect(screen.getByText("Everyone called said no or didn't answer.")).toBeTruthy();
    expect(screen.getByText("Call the family")).toBeTruthy();
    // A suggested rule is not something to act on here: it is never in Needs you (review I3).
    expect(screen.queryByText(/Don't offer Rosa/)).toBeNull();
  });

  it("never says nobody could take it when the reason was something else", () => {
    const esc = { ...withStatus(open, "ESCALATED"), escalation: { reason: "safety" as const, at: "2026-12-10T10:05:00.000Z" } };
    render(<NeedsYou board={esc} />);
    expect(screen.getByText("A call raised a safety concern.")).toBeTruthy();
    expect(shiftStatusLine(esc)).toBe("Needs you"); // never "nobody could take it" when the reason was something else
  });

  it("only a flag (no hold, no escalation) keeps Needs you, without the red edge", () => {
    const { container } = render(<NeedsYou board={foldEvents([flagEvent(9001, "Call the family")], { ...open, flags: [], proposals: [] })} />);
    expect(screen.getByRole("region", { name: "Needs you" })).toBeTruthy();
    expect(container.querySelector("section")!.getAttribute("data-state")).toBe("notes");
    const css = readFileSync(join(__dirname, "..", "src", "board", "panels.module.css"), "utf8");
    expect(css).toMatch(/\.needs\[data-state="notes"\]\s*\{[^}]*border-color:\s*var\(--line-strong\)/);
  });

  it("renders flag and proposal text as cleaned text, never as markup", () => {
    const hostile = "<img src=x onerror=alert(1)> ‮reversed‬ " + "x".repeat(400);
    const b = foldEvents([flagEvent(9001, hostile), ruleEvent(9002, "<b>bold</b>")], open);
    const { container } = render(<><NeedsYou board={b} /><SuggestedRules board={b} /></>);
    expect(container.textContent).toContain("bold");
    expect(container.querySelector("img, b")).toBeNull();
    expect(container.textContent).not.toContain("‮");
    expect(container.textContent!.length).toBeLessThan(700);
  });

  it("still shows a flag that arrived after the shift was covered", () => {
    view(foldEvents([flagEvent(9001, "Minh wants to confirm parking")], filled));
    expect(within(screen.getByRole("region", { name: "Needs you" })).getByText("Minh wants to confirm parking")).toBeTruthy();
  });
});

describe("Suggested rule (review I3)", () => {
  const suggestion = foldEvents([ruleEvent(9002, "Don't offer Rosa shifts between 06:00 and 12:00 until 2027-03-01.")], { ...filled, proposals: [] });

  it("a covered Board with only a suggestion shows no red Needs you, and the suggestion in a neutral card that says what is true", () => {
    const { container } = view(suggestion);
    expect(screen.queryByRole("region", { name: "Needs you" })).toBeNull();
    expect(container.querySelector("section[data-state='hold'], section[data-state='escalated']")).toBeNull();
    const card = screen.getByRole("region", { name: "Suggested rule" });
    expect(within(card).getByText("Suggested after Rosa's call.")).toBeTruthy();
    expect(within(card).getByText("Don't offer Rosa shifts 6:00 a.m.–12:00 p.m. until March 1, 2027.")).toBeTruthy();
    expect(within(card).getByText("Covered won't use this rule unless your agency turns it on. Rules can't be turned on from this page yet.")).toBeTruthy();
    expect(card.textContent).not.toMatch(/until you confirm|confirm it/);
    expect(card.querySelector("button, a, input")).toBeNull(); // nothing here pretends to act
  });

  it("names two suggestions in the plural, each with who it came from", () => {
    const two = foldEvents([ruleEvent(9003, "Don't offer Minh night shifts.")], suggestion);
    render(<SuggestedRules board={two} />);
    expect(screen.getByRole("region", { name: "Suggested rules" })).toBeTruthy();
    expect(screen.getAllByText(/^Suggested after Rosa's call\.$/)).toHaveLength(2);
  });

  it("is absent without a suggestion", () => {
    const { container } = render(<SuggestedRules board={{ ...filled, proposals: [] }} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("shiftStatusLine", () => {
  it.each([
    ["DIALING", "Calling 3 people"], ["FILLED", "Covered by Minh"], ["ESCALATED", "Needs you: nobody could take it"], ["UNFILLED", "Not covered: the shift started"],
  ] as const)("%s → %s", (status, want) => {
    const b = status === "FILLED" ? filled : { ...open, status, lanes: open.lanes.map((l) => ({ ...l, state: "ringing" as const })), escalation: status === "ESCALATED" ? { reason: "waves_exhausted" as const, at: open.openedAt! } : null };
    expect(shiftStatusLine(b)).toBe(want);
  });

  it("never says Covered without the receipt", () => {
    expect(shiftStatusLine({ ...filled, receipt: null })).not.toMatch(/Covered/);
  });
});

describe("TechnicalDetails", () => {
  const minh = lane(filled, "Minh");

  it("shows a live run's measured milliseconds on each tool call", () => {
    const { container } = render(<TechnicalDetails board={filled} campaignId="c" source="live" />);
    const chip = container.querySelector("[data-tool]")!;
    expect(chip.className).toContain("voice-machine");
    expect(chip.textContent).toBe(`accept_shift: ${minh.tools[0]!.summary} · ${minh.tools[0]!.ms} ms`);
  });

  it("never shows milliseconds for a simulated run (P13), and says so instead", () => {
    expect(demoRun.source).toBe("sim");
    const { container } = render(<TechnicalDetails board={filled} campaignId="c" source="sim" />);
    const chips = container.querySelectorAll("[data-tool]");
    expect(chips.length).toBeGreaterThan(0);
    chips.forEach((c) => {
      expect(c.textContent).toContain("simulated, not timed");
      expect(c.textContent).not.toMatch(/\bms\b/);
    });
  });

  it("marks a failed tool call in words, not colour alone", () => {
    const failed = { ...filled, lanes: [{ ...minh, tools: [{ name: "accept_shift", ok: false, ms: 5, summary: "shift taken", at: filled.openedAt! }] }] };
    const { container } = render(<TechnicalDetails board={failed} campaignId="c" source="live" />);
    const chip = container.querySelector("[data-tool]")!;
    expect(chip.getAttribute("data-ok")).toBe("false");
    expect(chip.textContent).toContain("failed");
  });

  it("cleans a hostile tool name and caregiver name before they reach an attribute (lane-card case, G1)", () => {
    const evil = { ...filled, lanes: [{ ...minh, firstName: "Mi‮nh​", tools: [{ name: "acc‮pt​_shift", ok: true, ms: 1, summary: "x", at: filled.openedAt! }] }] };
    const { container } = render(<TechnicalDetails board={evil} campaignId="c" source="sim" />);
    expect(container.querySelector("[data-tool]")!.getAttribute("data-tool")).toBe("accpt_shift");
    expect(container.querySelector("ul")!.getAttribute("aria-label")).toBe("Tool calls on Minh's call");
    expect(container.textContent).not.toMatch(/[‮​]/);
  });

  it("shows the booking id only once the receipt exists", () => {
    const { container, rerender } = render(<TechnicalDetails board={open} campaignId="c" source="sim" />);
    expect(container.textContent).not.toMatch(/bk_/);
    rerender(<TechnicalDetails board={filled} campaignId="c" source="sim" />);
    expect(container.textContent).toContain("bk_1");
  });
});

describe("gallery patterns (spec §3.5)", () => {
  afterEach(() => sessionStorage.clear());

  it("the feed is one rail: a sentence per event with its time on the right, and a person's words in their own card", () => {
    // The end Board: Minh's yes (id 19) has rolled out of his last three turns (the agent spoke at ids 30, 32, 33);
    // the engine's frozen decisiveLine keeps it, and decisiveAt says when (ruling C2).
    const end = foldEvents(events);
    expect(lane(end, "Minh").decisiveLine).toBe("Yes, I can take it.");
    view(end, { now: new Date("2026-12-10T10:02:41.000Z") });
    const rail = screen.getByRole("list", { name: "Events in order" });
    const first = within(rail).getAllByRole("listitem")[0]!;
    expect(first.lastElementChild!.tagName).toBe("TIME"); // the sentence first, the time on the right
    expect(first.querySelector("time")!.textContent).toBe("5:02\u00A0a.m. · 41\u00A0seconds ago"); // in words, the number kept with its unit
    const minh = within(rail).getByRole("figure", { name: "Minh said" });
    expect(minh.textContent).toContain("Yes, I can take it.");
    expect(minh.querySelector(".voice-human")).not.toBeNull(); // a person's own words: the one serif
    expect(minh.closest("li")!.querySelector("time")!.textContent).toBe("5:02\u00A0a.m. · 27\u00A0seconds ago"); // 10:02:41 − 10:02:14.5
    // What the caller hears is timed like the rail: no seconds on the clock.
    // The demo run only plans the callback to Lan, so the box says what she WILL hear, with no time yet (L2).
    const will = screen.getByRole("region", { name: "Lan will hear" });
    expect(within(will).getByText(/Minh is covering Mrs\. Alvarez/)).toBeTruthy();
    expect(will.querySelector("time")).toBeNull();
    const rosa = within(rail).getAllByRole("figure", { name: "Rosa said" });
    expect(rosa).toHaveLength(1); // her decisive line is still a held turn: one card, not two
    expect(rosa[0]!.textContent).toContain("I can't do mornings now");
    expect(rosa[0]!.closest("li")!.querySelector("time")).not.toBeNull();
    expect(within(rail).queryByRole("figure", { name: "Grace said" })).toBeNull(); // a voicemail answered, nobody spoke
    // The row quotes the same words.
    expect(within(screen.getByRole("region", { name: "Who Covered called" })).getByText("Yes, I can take it.")).toBeTruthy();
  });

  it("the shift card says what happens next only when the engine's timer gives a time", () => {
    const { unmount } = view(open);
    expect(screen.getByText(/^Next: if nobody says yes by \d{1,2}:\d\d\sa\.m\., Covered passes it to you\.$/)).toBeTruthy();
    unmount();
    const { unmount: u2 } = view({ ...open, escalateAt: null });
    expect(screen.queryByText(/^Next:/)).toBeNull();
    u2();
    const { unmount: u3 } = view(open, { now: new Date("2026-12-10T10:11:00.000Z") });
    expect(screen.queryByText(/^Next:/)).toBeNull(); // the time has passed: nothing is promised for it
    u3();
    view(filled);
    expect(screen.queryByText(/^Next: if nobody/)).toBeNull();
  });

  it("an uncovered shift is a hatched block that says so in words, never red alone", () => {
    const { container, unmount } = view(open);
    expect(container.querySelector("[data-covered='false']")!.textContent).toBe("Not covered yet");
    unmount();
    expect(view(filled).container.querySelector("[data-covered='false']")).toBeNull();
    const css = readFileSync(join(__dirname, "..", "src", "board", "board.module.css"), "utf8");
    expect(css).toMatch(/\.uncovered\s*\{[^}]*repeating-linear-gradient\(/);
    expect(css).not.toMatch(/\.uncovered\s*\{[^}]*var\(--alert\)/);
  });

  const cancelledBy = (body: Record<string, unknown>) =>
    foldEvents([...events.filter((e) => e.id <= 3), { id: 100, sandboxId: "demo", campaignId: "cmp_demo_run", at: "2026-12-10T10:02:05.000Z", type: "campaign.cancelled", ...body } as CampaignEvent]);

  it("when the system ended it, the card says the shift ended before anyone was booked: no green, no good news (review I2)", () => {
    const { container } = view(cancelledBy({ by: "system", reason: SYSTEM_CANCEL_SHIFT_ENDED }));
    const shift = screen.getByRole("region", { name: "Shift" });
    expect(within(shift).getByText("The shift ended before anyone was booked.")).toBeTruthy();
    expect(shift.textContent).not.toContain("No open shifts");
    expect(shift.querySelector("svg[data-glyph='check']")).toBeNull();
    expect(container.querySelector("[data-tone='good']")).toBeNull();
    expect(container.querySelector("[data-covered='false']")!.textContent).toBe("Not covered");
  });

  it("when the agency cancelled it, the card says so, and claims nothing about cover", () => {
    const { container } = view(cancelledBy({ by: "scheduler" }));
    const shift = screen.getByRole("region", { name: "Shift" });
    expect(within(shift).getByText("You cancelled this call-out.")).toBeTruthy();
    expect(shift.textContent).not.toMatch(/No open shifts|Not covered/);
    expect(container.querySelector("[data-tone='good']")).toBeNull();
  });

  it("a cancel that does not say who stopped it is never good news (an older event, or a writer that forgot)", () => {
    const { container } = view(cancelledBy({}));
    const shift = screen.getByRole("region", { name: "Shift" });
    expect(within(shift).getByText("This call-out was stopped.")).toBeTruthy();
    expect(shift.textContent).not.toMatch(/No open shifts|Not covered/);
    expect(shift.querySelector("svg[data-glyph='check']")).toBeNull();
    expect(container.querySelector("[data-tone='good']")).toBeNull();
  });

  it("another reason the system stopped is said in words, never as good news", () => {
    view(cancelledBy({ by: "system", reason: "the client cancelled the visit" }));
    const shift = screen.getByRole("region", { name: "Shift" });
    expect(within(shift).getByText("Covered stopped the calls: the client cancelled the visit.")).toBeTruthy();
    expect(shift.textContent).not.toContain("No open shifts");
  });

  it("a Try it run's early end: Covered stopped the calls, said in words on the stamp, the clock and the roster; never Called off or good news (ruling R23)", () => {
    // After calls were placed (R27: "Calls stopped" needs at least one call).
    const stopped = foldEvents([...events.slice(0, filledAt - 2), { id: 10_000, sandboxId: "demo", campaignId: "cmp_demo_run", at: "2026-12-10T10:02:05.000Z", type: "campaign.cancelled", by: "system", reason: "this Try it run reached its time limit" } as CampaignEvent]);
    expect(stopped.lanes.length).toBeGreaterThan(0);
    const { container } = view(stopped);
    const shift = screen.getByRole("region", { name: "Shift" });
    expect(within(shift).getByText("Covered stopped the calls: this Try it run reached its time limit.")).toBeTruthy();
    expect(within(shift).getByText("Calls stopped")).toBeTruthy();
    expect(shift.textContent).toContain("Calls stopped after");
    expect(shift.querySelector("figure[role='img']")!.getAttribute("aria-label")).toMatch(/: Calls stopped, nobody booked\.$/);
    expect(shift.textContent).not.toMatch(/Called off|No open shifts|took the call-out back/);
    expect(shift.querySelector("figure[role='img']")!.getAttribute("aria-label")).not.toContain("Called off");
    expect(container.querySelector("[data-tone='good']")).toBeNull();
  });

  it("a system stop before any call was placed (closeStale) keeps Called off: no call was stopped (R27)", () => {
    const stale = { ...cancelledBy({ by: "system", reason: SYSTEM_CANCEL_SHIFT_ENDED }), lanes: [] };
    view(stale);
    const shift = screen.getByRole("region", { name: "Shift" });
    expect(within(shift).getByText("Called off")).toBeTruthy();
    expect(shift.textContent).toContain("Called off after");
    expect(shift.textContent).not.toContain("Calls stopped");
    expect(shift.querySelector("figure[role='img']")!.getAttribute("aria-label")).toMatch(/: Called off\.$/);
  });

  it("a call-out the caller took back is still Called off on the stamp and the roster", () => {
    view(cancelledBy({ by: "caller" }));
    const shift = screen.getByRole("region", { name: "Shift" });
    expect(within(shift).getByText("Called off")).toBeTruthy();
    expect(shift.querySelector("figure[role='img']")!.getAttribute("aria-label")).toMatch(/: Called off\.$/);
  });

  it("a call-out taken back is good news: the shift is back with the caller, No open shifts with a check, and every panel keeps its frame", () => {
    const { container } = view(cancelledBy({ by: "caller" }));
    const good = screen.getByText("No open shifts");
    expect(good.closest("p")!.querySelector("svg[data-glyph='check']")).not.toBeNull();
    expect(container.querySelector("[data-covered='false']")).toBeNull();
    expect(screen.getByRole("region", { name: "Who Covered called" }).textContent).toContain("Nobody was called.");
    expect(screen.getByRole("region", { name: "What happened" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Shift" })).queryByText("One open shift")).toBeNull();
  });

  it("the source label sits in the Board header beside the clock, outside any disclosure", () => {
    view(filled);
    const label = screen.getByText("Simulated run");
    expect(label.closest("[data-technical]")).toBeNull();
    expect(label.parentElement!.querySelector("[data-frozen]")).not.toBeNull(); // the MonoTimer, same row
  });

  it("the demo Board links its raw events; a Board shown without them (a Try it run) has no such link", () => {
    const { container, unmount } = view(filled);
    expect(container.querySelector("a[href='/api/campaigns/cmp_demo_run/events']")?.textContent).toBe("Raw events (JSON)");
    unmount();
    const run = view(filled, { rawEvents: false });
    expect(run.container.querySelector("a[href^='/api/campaigns/']")).toBeNull();
    expect(run.container.querySelector("details[data-technical]")).not.toBeNull();
  });

  it("Technical details is last and remembers being open for the session", () => {
    const { container, unmount } = view(filled);
    const tech = container.querySelector("details[data-technical]")!;
    expect([...container.querySelectorAll("section, details")].at(-1)).toBe(tech);
    expect((tech as HTMLDetailsElement).open).toBe(false);
    (tech as HTMLDetailsElement).open = true;
    fireEvent(tech, new Event("toggle"));
    unmount();
    expect((view(filled).container.querySelector("details[data-technical]") as HTMLDetailsElement).open).toBe(true);
  });
});
