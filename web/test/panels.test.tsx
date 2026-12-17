import { foldEvents, type BoardState } from "@shared/board-reducer";
import type { EscalationReason, FollowupKind } from "@shared/events";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CallerHears } from "../src/board/caller-hears";
import { FOLLOWUP_LABEL, ReceiptCard } from "../src/board/receipt-card";
import { railItems, Timeline } from "../src/board/timeline";
import { plainTimes } from "../src/words/vocabulary";
import { RULE_LABEL, WhyPanel } from "../src/board/why-panel";
import { ESCALATION_WORD } from "../src/board/words";
import { demoRun } from "../src/runs/demo-run";

const events = demoRun.events;
const filled = foldEvents(events);
const before = (type: string) => foldEvents(events.slice(0, events.findIndex((e) => e.type === type)));
const NOW = new Date("2026-12-10T10:02:41.000Z");

const FOLLOWUP_KINDS = { family: true, callback: true, replacement: true, hold_released: true } satisfies Record<FollowupKind, true>;
const ESCALATION_REASONS = {
  timer: true, waves_exhausted: true, no_candidates: true, safety: true, request: true,
  shift_already_started: true, shift_started: true, approval_pending: true, spend_ceiling: true,
} satisfies Record<EscalationReason, true>;

describe("WhyPanel", () => {
  it("lists the best six first with their reasons in words, and the rest on request", () => {
    render(<WhyPanel board={filled} />);
    expect(screen.getByRole("heading", { name: "Why these people" })).toBeTruthy();
    const best = screen.getByRole("list", { name: "Best first" });
    expect(within(best).getAllByRole("listitem")).toHaveLength(6);
    expect(within(best).getAllByRole("listitem")[0]!.textContent).toBe("1Minh: worked with Mrs. Alvarez 6×, 2\u00A0min away · called");
    fireEvent.click(screen.getByText("Show the other 10"));
    expect(within(screen.getByRole("list", { name: "The others who can go" })).getAllByRole("listitem")).toHaveLength(10);
  });

  it("says who needs your OK first and who was not called, each as a sentence with the rule in words", () => {
    render(<WhyPanel board={filled} />);
    const notCalled = within(screen.getByRole("list", { name: "Not called" })).getAllByRole("listitem");
    expect(notCalled).toHaveLength(filled.excluded.length);
    expect(notCalled[0]!.textContent).toBe("Amara: can't be around dog");
    expect(notCalled.map((li) => li.textContent)).toContain("Linh: quiet hours until 8:00\u00A0a.m.");
    expect(within(screen.getByRole("list", { name: "Needs your OK first" })).getByRole("listitem").textContent).toBe("Tuan: would reach 42\u00A0hours");
    for (const e of filled.excluded) expect(RULE_LABEL[e.rule], e.rule).toBeTruthy();
  });

  it("leaves a list out when it is empty", () => {
    render(<WhyPanel board={{ ...filled, needsApproval: [] }} />);
    expect(screen.queryByRole("list", { name: "Needs your OK first" })).toBeNull();
    expect(screen.queryByText("Needs your OK first")).toBeNull();
  });

  it("keeps hostile names and reasons inert", () => {
    const evil = { ...filled, needsApproval: [{ caregiverId: "x", firstName: "<b>Tu\u202Ean</b>", reasons: ["<img src=x onerror=alert(1)>"] }] };
    const { container } = render(<WhyPanel board={evil} />);
    expect(container.querySelector("img, b")).toBeNull();
    expect(container.textContent).not.toContain("\u202E");
  });

  it("does not invent lists when nobody could be called (shift already started)", () => {
    const base = before("campaign.ranked");
    const none = { candidates: [], excluded: [], needsApproval: [], lanes: [] };
    const { rerender } = render(<WhyPanel board={{ ...base, ...none, status: "ESCALATED", escalation: { reason: "shift_already_started", at: base.openedAt! } }} />);
    expect(screen.getByText("Nobody was called.")).toBeTruthy();
    expect(screen.getByText("The call-out came after the shift started; nobody was called.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    rerender(<WhyPanel board={{ ...base, ...none, status: "CANCELLED", closedAt: base.openedAt }} />);
    expect(screen.getByText("Nobody was called.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("says nobody can be called under the rules when a ranking left nobody eligible", () => {
    const ranked = { ...filled, status: "ESCALATED" as const, lanes: [], candidates: [], needsApproval: [], escalation: { reason: "no_candidates" as const, at: filled.openedAt! } };
    render(<WhyPanel board={ranked} />);
    expect(screen.getByText("Nobody can be called under your rules.")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Not called" })).getAllByRole("listitem")).toHaveLength(8);
    expect(screen.queryByText("Nobody was called.")).toBeNull();
  });

  it("has a designed state before the ranking arrives", () => {
    render(<WhyPanel board={before("campaign.ranked")} />);
    expect(screen.getByText("Covered is still checking who can go.")).toBeTruthy();
  });
});

describe("Timeline", () => {
  it("says the engine's 24-hour times and ISO dates the way people do, each time once", () => {
    expect(plainTimes("already booked 08:00–12:00")).toBe("already booked 8:00 a.m.–12:00 p.m.");
    // Only the engine's two-digit form: a one-digit "2:30" may be anything (words in a reason), so it is left as written (N1).
    expect(plainTimes("can't do 2:30–4:00")).toBe("can't do 2:30–4:00");
    expect(plainTimes("Suggested a rule for you to confirm: Don't offer Rosa shifts between 06:00 and 12:00 until 2027-03-01."))
      .toBe("Suggested a rule for you to confirm: Don't offer Rosa shifts 6:00 a.m.–12:00 p.m. until March 1, 2027.");
    expect(plainTimes("A 13:30–17:00 shift")).toBe("A 1:30 p.m.–5:00 p.m. shift");
  });

  it("tells what happened in order on one rail, the time on the right", () => {
    render(<Timeline board={filled} now={NOW} />);
    const items = within(screen.getByRole("list", { name: "Events in order" })).getAllByRole("listitem");
    expect(items).toHaveLength(railItems(filled).length);
    expect(items[0]!.querySelector("time")!.textContent).toBe("5:02\u00A0a.m. · 41\u00A0seconds ago");
    expect(items[0]!.textContent).toContain("Lan can't make it to Mrs. Alvarez's 8:00\u00A0a.m.–12:00\u00A0p.m. shift."); // the engine's 24-hour range, said the way people say it
  });
});

describe("hostile text", () => {
  const evil = "<i>hi</i>\u202Eev\u200Bil";
  const clean = "<i>hi</i>evil";
  it("stays inert in the timeline, the caller ticker and the receipt follow-ups", () => {
    const board: BoardState = {
      ...filled,
      timeline: [{ eventId: 1, at: filled.openedAt!, text: evil }],
      callerHears: { text: evil, at: filled.openedAt! },
      callout: { ...filled.callout!, firstName: evil },
      followups: [{ kind: "callback", to: evil, line: evil, at: filled.openedAt! }],
    };
    const { container } = render(<><Timeline board={board} now={NOW} /><CallerHears board={board} /><ReceiptCard board={board} /></>);
    expect(container.querySelector("i")).toBeNull();
    expect(container.textContent).not.toMatch(/[\u202E\u200B]/);
    expect(container.textContent).toContain(clean);
    expect(container.textContent).toContain(`Call ${clean} back`);
  });
});

describe("CallerHears", () => {
  it("shows the latest line the caller hears, or that there is nothing yet", () => {
    const { rerender } = render(<CallerHears board={before("shift.filled")} />);
    expect(screen.getByRole("heading", { name: "Lan hears" })).toBeTruthy();
    expect(screen.getByText("Nothing yet.")).toBeTruthy();
    rerender(<CallerHears board={filled} />);
    // The demo run only plans the callback to Lan: the box says what she will hear, in the callback's own words (I2).
    expect(screen.getByRole("heading", { name: "Lan will hear" })).toBeTruthy();
    const flat = (t: string) => t.replace(/\s/g, " "); // the box joins numbers to their units with no-break spaces
    expect(screen.getByText(flat(filled.followups.find((f) => f.kind === "callback")!.line), { normalizer: flat })).toBeTruthy();
  });
});

describe("ESCALATION_WORD", () => {
  it("names every escalation reason in plain words (P8)", () => {
    expect(Object.keys(ESCALATION_WORD).sort()).toEqual(Object.keys(ESCALATION_REASONS).sort());
    expect(ESCALATION_WORD).toMatchObject({
      timer: "Nobody said yes in time",
      waves_exhausted: "Everyone called said no or didn't answer",
      no_candidates: "Nobody can be called under the rules",
      safety: "A call raised a safety concern",
      request: "Someone asked for a person",
      shift_already_started: "The call-out came after the shift started; nobody was called",
      shift_started: "The shift started before anyone said yes",
      approval_pending: "An approval is waiting for you",
      spend_ceiling: "Today's call budget is used up",
    });
    // @ts-expect-error a reason is missing from the map
    const incomplete: typeof ESCALATION_WORD = { timer: "x" };
    expect(incomplete).toBeTruthy();
  });
});

describe("ReceiptCard", () => {
  it("tells the booking in words, keeps the id for Technical details, and its heading takes focus", () => {
    const { container } = render(<ReceiptCard board={filled} />);
    const heading = screen.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" });
    expect(heading.getAttribute("tabindex")).toBe("-1");
    // The number never parts from its unit: a no-break space joins "18 seconds" (Task 8's keepNumberWithUnit).
    expect(container.querySelector("p")!.textContent).toBe("Booked at 5:02\u00A0a.m., 18\u00A0seconds after Lan called.");
    expect(container.textContent).toContain("Booked automatically on the first yes.");
    expect(container.textContent).toContain("Call Lan back");
    expect(container.textContent).not.toMatch(/bk_|\d{4}-\d{2}-\d{2}T|0:18/); // no id, no ISO time, no stopwatch
  });

  it("renders nothing before the booking exists", () => {
    const { container } = render(<ReceiptCard board={before("shift.filled")} />);
    expect(container.textContent).toBe("");
  });

  it("phrases each kind of follow-up (P7)", () => {
    expect(Object.keys(FOLLOWUP_LABEL).sort()).toEqual(Object.keys(FOLLOWUP_KINDS).sort());
    const expected: Record<FollowupKind, string> = {
      family: "Let Dana know",
      callback: "Call Dana back",
      replacement: "Call Dana back to confirm",
      hold_released: "Tell Dana the hold ended",
    };
    for (const kind of Object.keys(FOLLOWUP_KINDS) as FollowupKind[]) {
      const board = { ...filled, followups: [{ kind, to: "Dana", line: `line for ${kind}`, at: filled.receipt!.bookedAt }] };
      const { container, unmount } = render(<ReceiptCard board={board} />);
      const item = within(screen.getByRole("list", { name: "Next" })).getByRole("listitem");
      expect(item.textContent, kind).toBe(`${expected[kind]}line for ${kind}`); // the label, then Covered's own words
      expect(container.querySelector("script")).toBeNull();
      unmount();
    }
    // @ts-expect-error a kind is missing from the map
    const incomplete: typeof FOLLOWUP_LABEL = { family: (to: string) => to };
    expect(incomplete).toBeTruthy();
  });

  it("lists follow-ups that share a kind and a time without key collisions", () => {
    const f = { kind: "callback" as const, to: "Lan", line: "twice", at: filled.receipt!.bookedAt };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ReceiptCard board={{ ...filled, followups: [f, f] }} />);
    expect(within(screen.getByRole("list", { name: "Next" })).getAllByRole("listitem")).toHaveLength(2);
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("leaves out time to fill when it is not known, instead of showing zero", () => {
    const { container } = render(<ReceiptCard board={{ ...filled, receipt: { ...filled.receipt!, timeToFillMs: null } }} />);
    expect(container.querySelector("p")!.textContent).toBe("Booked at 5:02\u00A0a.m."); // never "a.m.."
    expect(container.textContent).not.toMatch(/after|second/);
  });
});
