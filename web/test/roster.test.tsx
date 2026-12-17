import { foldEvents, type BoardState } from "@shared/board-reducer";
import type { CampaignStatus } from "@shared/events";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROSTER_LOOK, ROSTER_STATES, rosterGeometry, rosterLabel, rosterState } from "../src/board/roster";
import { RosterLegend, RosterStrip } from "../src/board/roster-strip";
import { demoRun } from "../src/runs/demo-run";
import { motionViolations, namedColourViolations } from "./guards";

const events = demoRun.events;
const filled = foldEvents(events);
const upTo = (type: string) => foldEvents(events.slice(0, events.findIndex((e) => e.type === type) + 1));
/** Time labels join the number and a.m./p.m. with a no-break space, so a label never wraps. */
const nb = (xs: string[]) => xs.map((x) => x.replace(" ", "\u00A0"));
const as = (b: BoardState, status: CampaignStatus, extra: Partial<BoardState> = {}): BoardState => ({ ...b, status, ...extra });

describe("rosterState", () => {
  it("maps every campaign moment to one of the eight drawn states", () => {
    expect(rosterState(foldEvents([]))).toBe("scheduled");
    expect(rosterState(upTo("campaign.created"))).toBe("open");
    expect(rosterState(upTo("attempt.dialing"))).toBe("dialing");
    expect(rosterState(filled)).toBe("covered");
    const dialingNoLive = as(upTo("campaign.ranked"), "DIALING");
    expect(rosterState(dialingNoLive)).toBe("open");
    expect(rosterState(as(filled, "PARTIAL_PENDING", { receipt: null }))).toBe("partial");
    expect(rosterState(as(filled, "PENDING_APPROVAL", { receipt: null }))).toBe("pending");
    expect(rosterState(as(filled, "ESCALATED", { receipt: null }))).toBe("escalated");
    expect(rosterState(as(filled, "UNFILLED", { receipt: null }))).toBe("escalated");
    expect(rosterState(as(filled, "HANDED_OFF", { receipt: null }))).toBe("escalated");
    expect(rosterState(as(filled, "CANCELLED", { receipt: null }))).toBe("cancelled");
  });

  it("has a word and a glyph for each state", () => {
    expect(ROSTER_STATES).toEqual(["scheduled", "open", "dialing", "partial", "pending", "covered", "escalated", "cancelled"]);
    const words = ROSTER_STATES.map((s) => ROSTER_LOOK[s].word);
    expect(new Set(words).size).toBe(8);
  });
});

describe("rosterGeometry", () => {
  it("places the shift on an hour axis from two hours before to two hours after", () => {
    const g = rosterGeometry(filled)!;
    // 8:00–12:00 on a 6:00–14:00 axis.
    expect(g.block).toEqual({ leftPct: 25, widthPct: 50 });
    expect(g.ticks.map((t) => t.label)).toEqual(nb(["6 a.m.", "7 a.m.", "8 a.m.", "9 a.m.", "10 a.m.", "11 a.m.", "12 p.m.", "1 p.m.", "2 p.m."]));
    expect(g.ticks[0]!.leftPct).toBe(0);
    expect(g.ticks.at(-1)!.leftPct).toBe(100);
    expect(rosterGeometry(foldEvents([]))).toBeNull();
  });

  it("draws a partial offer over the window it covers", () => {
    const shift = filled.shift!;
    const start = new Date(Date.parse(shift.startAt) + 3_600_000).toISOString();
    const g = rosterGeometry({ ...filled, partialOffers: [{ offerId: "po_1", attemptId: "att_1", caregiverId: "cg_minh", firstName: "Minh", startAt: start, endAt: shift.endAt, status: "open" }] })!;
    expect(g.partial).toEqual([{ leftPct: 37.5, widthPct: 37.5 }]);
  });
});

describe("RosterStrip", () => {
  it("shows the state's glyph and word next to the block, and the winner's name in a covered gap", () => {
    const { container } = render(<RosterStrip board={filled} />);
    const figure = screen.getByRole("img");
    expect(figure.getAttribute("aria-label")).toBe(rosterLabel(filled));
    expect(rosterLabel(filled)).toBe("Mrs. Alvarez, 8:00\u00A0a.m. to 12:00\u00A0p.m.: Covered by Minh.");
    const block = container.querySelector("[data-roster-state]")!;
    expect(block.getAttribute("data-roster-state")).toBe("covered");
    expect(block.textContent).toContain("Minh");
    expect(container.textContent).toContain("Covered");
    expect(container.querySelector("[data-glyph='check']")).not.toBeNull();
  });

  it("says the gap is open, and who is being called, while dialing", () => {
    const dialing = foldEvents(events.slice(0, events.findIndex((e) => e.type === "attempt.ringing")));
    render(<RosterStrip board={dialing} />);
    expect(rosterLabel(dialing)).toMatch(/^Mrs\. Alvarez, .*: Calling 3 people\.$/);
    expect(screen.getByText("Calling 3")).toBeTruthy();
  });

  it("renders nothing before the campaign has a shift", () => {
    const { container } = render(<RosterStrip board={foldEvents([])} />);
    expect(container.textContent).toBe("");
  });
});

describe("RosterLegend", () => {
  it("lists the eight states, each with a drawn block, a glyph and its word", () => {
    const { container } = render(<RosterLegend />);
    const items = container.querySelectorAll("li");
    expect(items).toHaveLength(8);
    items.forEach((li, i) => {
      expect(li.textContent).toBe(ROSTER_LOOK[ROSTER_STATES[i]!].word);
      expect(li.querySelector("[data-roster-state]")!.getAttribute("data-roster-state")).toBe(ROSTER_STATES[i]);
      expect(li.querySelector("svg")).not.toBeNull();
    });
  });
});
const offer = (status: "open" | "superseded", startAt: string, endAt: string) =>
  ({ offerId: "po_1", attemptId: "att_1", caregiverId: "cg_minh", firstName: "Minh", startAt, endAt, status }) as const;

describe("only open partial offers are drawn (controller ruling P4)", () => {
  const shift = filled.shift!;
  const mid = new Date(Date.parse(shift.startAt) + 3_600_000).toISOString();

  it("draws no hatched band for a superseded offer, and the covered shift shows none", () => {
    const stale = { ...filled, partialOffers: [offer("superseded", mid, shift.endAt)] };
    expect(rosterGeometry(stale)!.partial).toEqual([]);
    const { container } = render(<RosterStrip board={stale} />);
    expect(container.querySelector("[data-roster-hatch]")).toBeNull();
    expect(container.querySelector("[data-roster-state]")!.getAttribute("data-roster-state")).toBe("covered");
  });

  it("draws the band for an open offer", () => {
    const open = as(filled, "PARTIAL_PENDING", { receipt: null, partialOffers: [offer("open", mid, shift.endAt)] });
    const { container } = render(<RosterStrip board={open} />);
    expect(container.querySelectorAll("[data-roster-hatch]")).toHaveLength(1);
    expect(rosterState(open)).toBe("partial");
    expect(rosterLabel(open)).toContain("Part of the shift offered by Minh");
  });

  it("never names a caregiver whose offer was superseded", () => {
    const stale = as(filled, "PARTIAL_PENDING", { receipt: null, partialOffers: [offer("superseded", mid, shift.endAt)] });
    expect(rosterLabel(stale)).not.toContain("Minh");
    expect(rosterGeometry(stale)!.partial).toEqual([]);
  });
});

describe("the roster strip's motion (ruling B5: the gap no longer pulses)", () => {
  const sheet = readFileSync(join(import.meta.dirname, "..", "src", "board", "roster-strip.module.css"), "utf8");
  const block = (query: string) => {
    const i = sheet.indexOf(`@media (prefers-reduced-motion: ${query})`);
    expect(i, query).toBeGreaterThan(-1);
    let depth = 0, j = sheet.indexOf("{", i);
    const start = j;
    for (; j < sheet.length; j++) { if (sheet[j] === "{") depth++; else if (sheet[j] === "}" && --depth === 0) break; }
    return sheet.slice(start, j);
  };

  it("passes the motion and colour guards", () => {
    expect(motionViolations(sheet)).toEqual([]);
    expect(namedColourViolations(sheet)).toEqual([]);
    expect(sheet).not.toMatch(/#[0-9a-f]{3,8}|rgba?\(|hsla?\(/i);
    expect(sheet).not.toMatch(/gap-pulse/);
  });

  it("animates only under reduce, as a 120 ms fade keyed to the state; nothing pulses", () => {
    expect(sheet).not.toContain("prefers-reduced-motion: no-preference");
    expect(sheet.replace(block("reduce"), "")).not.toMatch(/animation\s*:/);
    const reduce = block("reduce");
    expect(reduce).toContain("roster-fade-in");
    expect(reduce).not.toMatch(/transform|translate|scale|infinite/);
    const fade = sheet.slice(sheet.indexOf("@keyframes roster-fade-in"));
    expect(fade.slice(0, fade.indexOf("@keyframes", 10) < 0 ? undefined : fade.indexOf("@keyframes", 10))).not.toMatch(/transform|translate|scale/);
    expect(sheet).not.toMatch(/::after/);
  });
});

const withShift = (startAt: string, endAt: string, tz = "America/New_York"): BoardState => ({ ...filled, tz, shift: { ...filled.shift!, startAt, endAt } });

describe("nothing odd reaches the strip: offers, shifts and dates (fix round 1)", () => {
  const shift = filled.shift!;
  const at = (h: number) => new Date(Date.parse(shift.startAt) + h * 3_600_000).toISOString();
  const partial = (o: ReturnType<typeof offer>) => rosterGeometry({ ...filled, partialOffers: [o] })!.partial;

  it("drops an offer wholly outside the shift, an inverted one and a zero-length one", () => {
    expect(partial(offer("open", at(-3), at(-1)))).toEqual([]);
    expect(partial(offer("open", at(5), at(6)))).toEqual([]);
    expect(partial(offer("open", at(3), at(1)))).toEqual([]);
    expect(partial(offer("open", at(2), at(2)))).toEqual([]);
    expect(partial(offer("open", at(-1), at(1)))).toEqual([{ leftPct: 25, widthPct: 12.5 }]);
  });

  it("drops an offer whose time is not a date", () => {
    expect(partial(offer("open", "soon", shift.endAt))).toEqual([]);
  });

  it("draws nothing, and says so plainly, for an inverted shift or a bad ISO string", () => {
    for (const b of [withShift(shift.endAt, shift.startAt, filled.tz), withShift("not a date", shift.endAt, filled.tz), withShift(shift.startAt, "", filled.tz)]) {
      expect(rosterGeometry(b)).toBeNull();
      const { container } = render(<RosterStrip board={b} />);
      expect(container.textContent).toBe("");
      expect(() => rosterLabel(b)).not.toThrow();
      expect(rosterLabel(b)).not.toMatch(/NaN|Invalid/);
      expect(rosterLabel(b)).toContain("time unknown");
    }
  });

  it("keeps a 10 p.m. to 6 a.m. shift whole on a 8 p.m. to 8 a.m. axis", () => {
    const g = rosterGeometry(withShift("2026-12-10T03:00:00.000Z", "2026-12-10T11:00:00.000Z"))!;
    expect(g.ticks.map((t) => t.label)).toEqual(nb(["8 p.m.", "9 p.m.", "10 p.m.", "11 p.m.", "12 a.m.", "1 a.m.", "2 a.m.", "3 a.m.", "4 a.m.", "5 a.m.", "6 a.m.", "7 a.m.", "8 a.m."]));
    expect(g.block).toEqual({ leftPct: 16.67, widthPct: 66.66 });
  });

  it("is honest on the spring-forward day: the clock skips 2 a.m. and the shift is two real hours", () => {
    const g = rosterGeometry(withShift("2026-03-08T06:00:00.000Z", "2026-03-08T08:00:00.000Z"))!;
    expect(g.ticks.map((t) => t.label)).toEqual(nb(["11 p.m.", "12 a.m.", "1 a.m.", "3 a.m.", "4 a.m.", "5 a.m.", "6 a.m."]));
    expect(g.block.widthPct).toBeCloseTo(33.33, 1);
  });

  it("is honest on the fall-back day: 1 a.m. appears twice and the shift is three real hours", () => {
    const g = rosterGeometry(withShift("2026-11-01T05:00:00.000Z", "2026-11-01T08:00:00.000Z"))!;
    expect(g.ticks.map((t) => t.label)).toEqual(nb(["11 p.m.", "12 a.m.", "1 a.m.", "1 a.m.", "2 a.m.", "3 a.m.", "4 a.m.", "5 a.m."]));
    expect(g.block.widthPct).toBeCloseTo(42.86, 1);
  });
});

describe("rosterLabel never invents a person", () => {
  it("says only what is known when no name is", () => {
    expect(rosterLabel({ ...filled, receipt: null })).toMatch(/: Covered\.$/);
    const part = as(filled, "PARTIAL_PENDING", { receipt: null, partialOffers: [] });
    expect(rosterLabel(part)).toMatch(/: Part of the shift offered\.$/);
    expect(rosterLabel(as(filled, "PENDING_APPROVAL", { receipt: null, pending: null }))).toMatch(/: Someone said yes, waiting for you to confirm\.$/);
    expect(rosterLabel(part)).not.toContain("caregiver");
  });
});

describe("tick labels and the state crossfade", () => {
  it("marks the last tick (and the first) so the end labels do not overhang", () => {
    const { container } = render(<RosterStrip board={filled} />);
    const ticks = [...container.querySelectorAll("[data-tick]")];
    expect(ticks).toHaveLength(9);
    expect(ticks.filter((t) => t.hasAttribute("data-last"))).toEqual([ticks.at(-1)]);
    expect(ticks.filter((t) => t.hasAttribute("data-first"))).toEqual([ticks[0]]);
  });

  it("remounts the block when the state changes, and fades the new one in only under reduced motion", () => {
    const sheet = readFileSync(join(import.meta.dirname, "..", "src", "board", "roster-strip.module.css"), "utf8");
    const { container, rerender } = render(<RosterStrip board={as(filled, "DIALING", { receipt: null })} />);
    const before = container.querySelector("[data-roster-state]");
    rerender(<RosterStrip board={filled} />);
    expect(container.querySelector("[data-roster-state]")).not.toBe(before);
    const i = sheet.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(sheet.slice(i)).toMatch(/animation:\s*roster-fade-in var\(--dur-reduced\)/);
    expect(sheet).toMatch(/@keyframes roster-fade-in\s*\{\s*from\s*\{\s*opacity:\s*0/);
  });
});

describe("long shifts scale the axis instead of vanishing (fix round 2)", () => {
  const H = 3_600_000;
  const base = Date.parse("2026-12-10T13:00:00.000Z"); // 8 a.m. in New York
  const run = (hours: number, tz = "America/New_York", from = base) =>
    withShift(new Date(from).toISOString(), new Date(from + hours * H).toISOString(), tz);
  const labels = (b: BoardState) => rosterGeometry(b)!.ticks.map((t) => t.label);

  it("draws a 25 h and a 48 h shift with an honest label and at most 13 ticks", () => {
    for (const hours of [25, 48]) {
      const b = run(hours);
      const g = rosterGeometry(b)!;
      expect(g).not.toBeNull();
      expect(g.ticks.length).toBeLessThanOrEqual(13);
      expect(g.ticks.length).toBeGreaterThan(3);
      expect(rosterLabel(b)).not.toContain("time unknown");
      expect(rosterLabel(b)).toContain("Dec 10");
      expect(render(<RosterStrip board={b} />).container.querySelector("[data-roster-state]")).not.toBeNull();
    }
  });

  it("puts a 25 h shift on every third local hour", () => {
    expect(labels(run(25))).toEqual(nb(["6 a.m.", "9 a.m.", "12 p.m.", "3 p.m.", "6 p.m.", "9 p.m.", "12 a.m.", "3 a.m.", "6 a.m.", "9 a.m."]));
  });

  it("marks a shift of more than 48 h by local midnight with a short date", () => {
    const g = rosterGeometry(run(72))!;
    expect(g.ticks.map((t) => t.label)).toEqual(["Dec 11", "Dec 12", "Dec 13"]);
    expect(g.ticks.every((t) => t.leftPct >= 0 && t.leftPct <= 100)).toBe(true);
  });

  it("does not crowd a 12 h shift with 17 labels", () => {
    expect(labels(run(12)).length).toBeLessThanOrEqual(9);
  });

  it("keeps even-hour marks on local clock hours across the spring-forward day", () => {
    const b = withShift("2026-03-08T06:00:00.000Z", "2026-03-08T16:00:00.000Z");
    expect(labels(b)).toEqual(nb(["12 a.m.", "4 a.m.", "6 a.m.", "8 a.m.", "10 a.m.", "12 p.m.", "2 p.m."]));
  });

  it("keeps even-hour marks on local clock hours across the fall-back day", () => {
    const b = withShift("2026-11-01T05:00:00.000Z", "2026-11-01T15:00:00.000Z");
    expect(labels(b)).toEqual(nb(["12 a.m.", "2 a.m.", "4 a.m.", "6 a.m.", "8 a.m.", "10 a.m.", "12 p.m."]));
  });

  it("bounds the ticks, not the shift, for a pathological span", () => {
    for (const [a, z] of [["2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"], ["1900-01-01T00:00:00.000Z", "2999-01-01T00:00:00.000Z"]] as const) {
      const g = rosterGeometry(withShift(a, z))!;
      expect(g.ticks.length).toBeLessThanOrEqual(14);
      expect(g.ticks.length).toBeGreaterThan(0);
      expect(JSON.stringify(g)).not.toMatch(/NaN|null/);
    }
    expect(() => rosterGeometry(withShift("-271821-04-20T00:00:00.000Z", "+275760-09-13T00:00:00.000Z"))).not.toThrow();
  });

  it("still says time unknown for an unparseable or inverted shift only", () => {
    expect(rosterLabel(withShift("nope", "2026-12-10T13:00:00.000Z"))).toContain("time unknown");
    expect(rosterLabel(run(25))).not.toContain("time unknown");
  });
});
