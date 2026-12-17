import { foldEvents } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import type { RecordedRun } from "@shared/recorded-run";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REAL_CALLS } from "../src/landing/evidence";
import { Hero } from "../src/landing/hero";
import { READ_BY } from "../src/landing/receipt";
import { RunStage } from "../src/landing/run-stage";
import { formatDuration, isoDuration } from "../src/lib/format";
import { LandingPage } from "../src/pages/landing-page";
import { replayTimeline } from "../src/replay/timeline";
import { demoRun } from "../src/runs/demo-run";
import { railEventText } from "../src/words/vocabulary";

const NBSP = String.fromCharCode(0xa0);
const AP = String.fromCharCode(0x2019);
const CSS = (f: string) => readFileSync(join(__dirname, "..", "src", f), "utf8");
/** What a reader can see or hear: rows the playhead has not reached are aria-hidden and invisible. */
const visibleText = (el: Element) => {
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll("[aria-hidden='true']").forEach((n) => n.remove());
  return c.textContent!;
};
const t = replayTimeline(demoRun.events);
const board = foldEvents(demoRun.events);
let reduced = false;
let hidden = false;

/** The same run with some events rewritten: the copy has to follow the data, not the words in the source. */
function altered(change: (events: CampaignEvent[]) => CampaignEvent[], over: Partial<RecordedRun> = {}): RecordedRun {
  return { ...demoRun, ...over, events: change(structuredClone(demoRun.events)) };
}

beforeEach(() => {
  reduced = false;
  hidden = false;
  vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") ? reduced : false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const frameEl = () => document.querySelector("[data-frame]")!;
const warm = () => frameEl().getAttribute("data-warm");
const frameSentence = () => document.querySelector("[id$='-now']")!.textContent;
const receipt = () => screen.getByRole("article", { name: "Receipt" });
const steps = () => within(receipt()).getByRole("list", { name: "Every step, in minutes and seconds from the call-out" });

describe("Hero", () => {
  it("says what Covered does in one h1, with an honest primary action and a way to watch the run", () => {
    const { container } = render(<Hero run={demoRun} />);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Every call-out leaves a receipt.");
    expect(document.querySelector(".eyebrow")!.textContent).toBe("For home-care agencies");
    expect(screen.getByText(`You play Minh, the caregiver who gets the call. No sign-up. Covered says it${AP}s an AI on every call.`)).toBeTruthy();
    // With a server, taking the call yourself opens Try it (text mode); the static build keeps the disabled pill (static-site.test).
    const primary = screen.getByRole("link", { name: /Take the call yourself/ });
    expect(primary.getAttribute("href")).toBe("/try");
    expect(screen.queryByText("Opens once Covered has a public phone number.")).toBeNull();
    // The call is the primary; watching the recorded run is the secondary, after it.
    const watch = screen.getByRole("link", { name: "See a morning, start to finish" });
    expect(primary.compareDocumentPosition(watch) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(watch.getAttribute("href")).toBe("/campaigns/cmp_demo_run/replay");
  });

  it("takes the count in the lead from the run's first wave, never typed", () => {
    const { rerender } = render(<Hero run={demoRun} />);
    expect(screen.getByText("When a caregiver calls in sick, Covered phones the best three replacements at once, books the first yes and writes down every step.")).toBeTruthy();
    rerender(<Hero run={altered((events) => events.filter((e) => !(e.type === "attempt.dialing" && e.attemptId === "att_3")))} />);
    expect(screen.getByText(/phones the best two replacements at once/)).toBeTruthy();
    rerender(<Hero run={altered((events) => events.filter((e) => !(e.type === "attempt.dialing" && e.attemptId !== "att_1")))} />);
    expect(screen.getByText("When a caregiver calls in sick, Covered phones the right replacement, books the yes and writes down every step.")).toBeTruthy();
  });

  it("in a build with no server keeps taking the call yourself disabled, with its note", () => {
    vi.stubEnv("VITE_STATIC_SITE", "1");
    try {
      render(<Hero run={demoRun} />);
      const pill = screen.getByRole("button", { name: /Take the call yourself/ });
      expect(pill.getAttribute("aria-disabled")).toBe("true");
      expect(screen.getByText("Opens once Covered has a public phone number.")).toBeTruthy();
      expect(screen.queryByRole("link", { name: /Take the call yourself/ })).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("writes the receipt from the run: every timeline line, in order, timed from the call-out", () => {
    render(<Hero run={demoRun} />);
    const rows = within(steps()).getAllByRole("listitem");
    expect(rows).toHaveLength(board.timeline.length);
    const t0 = Date.parse(board.openedAt!);
    board.timeline.forEach((e, i) => {
      const time = rows[i]!.querySelector("time")!;
      expect(time.textContent).toBe(formatDuration(Date.parse(e.at) - t0));
      expect(time.getAttribute("datetime")).toBe(isoDuration(Date.parse(e.at) - t0));
      expect(rows[i]!.querySelector("bdi")!.textContent).toBe(railEventText(e.text));
    });
    expect(rows[0]!.querySelector("time")!.textContent).toBe("0:00");
    // The booking is the moss row, and carries the booking id the run wrote; a voicemail or a no is grey.
    const booked = rows.filter((r) => r.getAttribute("data-tone") === "booked");
    expect(booked).toHaveLength(1);
    expect(booked[0]!.textContent).toContain(board.receipt!.bookingId);
    expect(rows.some((r) => r.getAttribute("data-tone") === "off")).toBe(true);
    // The shift line is the run's, cleaned like any outside text.
    expect(receipt().querySelector("header p")!.textContent).toBe(`Mrs. Alvarez, 8:00${NBSP}a.m.–12:00${NBSP}p.m.`);
    expect(within(receipt()).getByText(demoRun.campaignId)).toBeTruthy();
  });

  it("follows the data: a run with fewer lines has a shorter receipt", () => {
    const shorter = altered((events) => events.filter((e) => e.type !== "followup.planned"));
    render(<Hero run={shorter} />);
    expect(within(steps()).getAllByRole("listitem")).toHaveLength(foldEvents(shorter.events).timeline.length);
    expect(foldEvents(shorter.events).timeline.length).toBeLessThan(board.timeline.length);
  });

  it("says 'Covered in 0:18' from the receipt, on the simulated clock, and follows the data", () => {
    const { rerender } = render(<Hero run={demoRun} />);
    expect(board.receipt!.timeToFillMs).toBe(18_000);
    const line = () => within(receipt()).getByText(/^Covered in$/).closest("p")!;
    expect(line().textContent).toBe("Covered in 0:18on the simulated clock");
    expect(line().querySelector("time")!.getAttribute("datetime")).toBe("PT18S");
    const slow = altered((events) => events.map((e) => (e.id >= 25 ? { ...e, at: new Date(Date.parse(e.at) + 42_000).toISOString() } : e)));
    rerender(<Hero run={slow} />);
    expect(line().querySelector("strong")!.textContent).toBe(formatDuration(foldEvents(slow.events).receipt!.timeToFillMs!));
    expect(line().querySelector("strong")!.textContent).toBe("1:00");
    rerender(<Hero run={{ ...demoRun, source: "live" }} />);
    expect(line().textContent).toBe("Covered in 0:18");
    const unbooked = altered((events) => events.filter((e) => e.type !== "shift.filled" && e.type !== "callout.update" && e.type !== "followup.planned"));
    rerender(<Hero run={unbooked} />);
    expect(within(receipt()).getByText("Not covered in this run.")).toBeTruthy();
    expect(within(receipt()).queryByText(/^Covered in/)).toBeNull();
  });

  it("labels the receipt 'Simulated run' for a simulated run, and 'Real calls' (never simulated) for a recording", () => {
    const { rerender } = render(<Hero run={demoRun} />);
    expect(within(receipt()).getByText("Simulated run").getAttribute("data-source")).toBe("sim");
    rerender(<Hero run={{ ...demoRun, source: "live" }} />);
    expect(within(receipt()).getByText("Real calls").getAttribute("data-source")).toBe("live");
    expect(receipt().textContent).not.toMatch(/simulated/i);
  });

  it("ticks off the one log against the screens that read it", () => {
    render(<Hero run={demoRun} />);
    const ripple = receipt().querySelector("[data-moment='ripple']")!;
    expect(ripple.textContent).toBe(`Read by${READ_BY.join("")}`);
    expect(ripple.querySelectorAll("svg[data-glyph='check']")).toHaveLength(READ_BY.length);
  });

  it("dates every real-call card and names its build; the cards sit beside the receipt, never in it", () => {
    render(<Hero run={demoRun} />);
    const list = screen.getByRole("list", { name: "Real calls, with the build each ran on" });
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(REAL_CALLS.length);
    REAL_CALLS.forEach((c, i) => {
      const card = cards[i]!;
      expect(card.querySelector("time")!.getAttribute("datetime")).toBe(c.date);
      expect(card.querySelector("code")!.textContent).toBe(c.build);
      expect(card.textContent).toContain(c.tag);
      expect(card.textContent).toContain(c.line);
      for (const f of c.figs) expect(card.textContent).toContain(`${f.label}${f.value}`);
    });
    expect(receipt().contains(list)).toBe(false);
    expect(list.closest("[data-frame]")).toBeNull();
    // Nothing on a real-call card is simulated.
    expect(list.textContent).not.toMatch(/simulated/i);
  });

  it("keeps the page when the receipt cannot be drawn", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = altered((events) => events.map((e) => (e.type === "campaign.created" ? { ...e, tz: "Not/A_Zone" } : e)));
    const { container } = render(<Hero run={broken} />);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("h1")!.textContent).toBe("Every call-out leaves a receipt.");
    expect(container.querySelector("[role='alert']")).not.toBeNull();
    expect(screen.getByText("The receipt can't be drawn")).toBeTruthy();
    expect(screen.queryByRole("article", { name: "Receipt" })).toBeNull();
    expect(screen.getByRole("link", { name: "See a morning, start to finish" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Take the call yourself/ })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Real calls, with the build each ran on" })).toBeTruthy();
  });

  it("keeps 'call-out' whole in the headline and the grid from re-centring the copy", () => {
    const { container } = render(<Hero run={demoRun} />);
    const nw = container.querySelector("h1 > span")!;
    expect(nw.textContent).toBe("call-out");
    const css = CSS("landing/hero.module.css");
    const cls = [...nw.classList].find((c) => /nw/.test(c)) ?? nw.className;
    expect(cls).toBeTruthy();
    expect(css).toMatch(/\.nw\s*\{\s*white-space:\s*nowrap;/);
    expect(css).toMatch(/\.grid\s*\{[^}]*align-items:\s*start;/);
  });

  it("hydrates the prerendered hero without a mismatch", () => {
    const errors: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a); });
    const html = renderToString(<Hero run={demoRun} />);
    expect(html).toMatch(/<h1[^>]*>Every <span[^>]*>call-out<\/span> leaves a receipt\.<\/h1>/);
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    act(() => { hydrateRoot(host, <Hero run={demoRun} />, { onRecoverableError: (e) => errors.push(e) }); });
    expect(errors).toEqual([]);
    expect(host.querySelector("article[aria-labelledby='receipt-title']")).not.toBeNull();
    host.remove();
  });
});

describe("RunStage (the run in section 1, playing in the Board's frame)", () => {
  // With no IntersectionObserver (as on a server, or in jsdom) the stage counts as on screen; the test below gives it one.
  beforeEach(() => { vi.stubGlobal("IntersectionObserver", undefined); });

  it("plays the run once in real time, from a calm band to a warm one, and stops on the last frame", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    expect(warm()).toBe("off");
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.fillAtMs! + 100));
    expect(warm()).toBe("on");
    expect(screen.getByText("Covered in 18 seconds", { ignore: "script, style, [data-sizer] *" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.durationMs * 3));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(warm()).toBe("on");
  });

  it("starts only once it is on screen, and only once (IntersectionObserver)", () => {
    const observers: { cb: IntersectionObserverCallback; disconnected: boolean }[] = [];
    vi.stubGlobal("IntersectionObserver", class {
      rec: { cb: IntersectionObserverCallback; disconnected: boolean };
      constructor(cb: IntersectionObserverCallback) { this.rec = { cb, disconnected: false }; observers.push(this.rec); }
      observe() {}
      disconnect() { this.rec.disconnected = true; }
    });
    const seen = (isIntersecting: boolean) => act(() => { for (const o of observers) if (!o.disconnected) o.cb([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver); });
    render(<RunStage run={demoRun} />);
    act(() => vi.advanceTimersByTime(5_000));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(warm()).toBe("off");
    seen(false);
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    seen(true);
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(observers.every((o) => o.disconnected)).toBe(true);
    act(() => vi.advanceTimersByTime(t.durationMs * 3));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    seen(true); // scrolling back never restarts a finished run
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("says how many events the run has reached while it plays, and \"Every event\" only once it has reached them all", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    const total = board.timeline.length;
    const label = () => document.querySelector("details summary")!.textContent!;
    const group = () => screen.getByRole("group", { hidden: true, name: /^(Events so far|Every event)/ }).getAttribute("aria-label")!;
    expect(label()).toMatch(/^Events so far · \d+ of \d+$/);
    expect(label()).toContain(` of ${total}`);
    act(() => vi.advanceTimersByTime(t.fillAtMs! / 2));
    const mid = label();
    const reached = document.querySelectorAll("details li[data-reached='true']").length;
    expect(mid).toBe(`Events so far · ${reached} of ${total}`);
    expect(reached).toBeGreaterThan(0);
    expect(reached).toBeLessThan(total);
    expect(group()).toBe(mid);
    act(() => vi.advanceTimersByTime(t.durationMs * 3));
    expect(label()).toBe("Every event in this run");
    expect(group()).toBe("Every event in this run");
  });

  it("pauses while the page is hidden", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("does not start in a hidden tab", () => {
    hidden = true;
    render(<RunStage run={demoRun} />);
    act(() => vi.advanceTimersByTime(5_000));
    expect(warm()).toBe("off");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("starts, once, when a tab that opened hidden is first shown", () => {
    hidden = true;
    render(<RunStage run={demoRun} />);
    act(() => vi.advanceTimersByTime(5_000));
    hidden = false;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.fillAtMs! + 100));
    expect(warm()).toBe("on");
  });

  it("carries on from where it paused when the tab comes back, and never restarts a finished run", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    act(() => vi.advanceTimersByTime(2_000));
    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    act(() => vi.advanceTimersByTime(60_000));
    expect(warm()).toBe("off");
    hidden = false;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.durationMs * 2));
    expect(warm()).toBe("on");
    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    hidden = false;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("under reduced motion, playing across the booking warms the band as a 120 ms crossfade, never the slow 720 ms one", () => {
    reduced = true;
    render(<RunStage run={demoRun} />);
    act(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Play" })); // from the end, Play starts over from 0
    expect(warm()).toBe("off");
    act(() => vi.advanceTimersByTime(t.fillAtMs! + 100));
    expect(warm()).toBe("on");
    expect(frameEl().getAttribute("data-warm-motion")).toBe("quick");
  });

  it("keeps the slow warming in CSS for motion only: it sits inside prefers-reduced-motion: no-preference", () => {
    const css = CSS("landing/product-frame.module.css");
    const slow = css.indexOf('[data-warm-motion="slow"]');
    expect(slow).toBeGreaterThan(-1);
    const media = css.lastIndexOf("@media", slow);
    expect(css.slice(media, slow)).toMatch(/^@media \(prefers-reduced-motion: no-preference\)\s*\{[^}]*$/);
  });

  it("says 'Simulated run' once in the frame's header, and keeps the run's sentence as the caption under the slider", () => {
    const { container } = render(<RunStage run={demoRun} />);
    const exact = [...container.querySelectorAll("*")].filter((n) => n.children.length === 0 && n.textContent === "Simulated run");
    expect(exact).toHaveLength(1);
    expect(frameEl().contains(exact[0]!)).toBe(true);
    const caption = screen.getByText(demoRun.label);
    expect(screen.getByRole("slider").compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the final frame and every event under reduced motion", () => {
    reduced = true;
    render(<RunStage run={demoRun} />);
    act(() => {});
    expect(warm()).toBe("on");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    // "Open" is chosen by CSS (reduced motion), so the first paint is already final: no `open` attribute to flip after hydration.
    const details = screen.getByText("Every event in this run").closest("details")!;
    expect(details.open).toBe(false);
    const all = board.timeline.length;
    const list = screen.getByRole("group", { name: "Every event in this run" });
    expect(list.querySelectorAll("li[data-reached='true']")).toHaveLength(all);
    expect(details.querySelectorAll("li[data-reached='true']")).toHaveLength(all);
    act(() => vi.advanceTimersByTime(60_000));
    expect(warm()).toBe("on");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("lets the scrubber move the frame to any second; the stamp appears only once covered", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.floor(t.fillAtMs! / 1000) - 1) } });
    expect(warm()).toBe("off");
    expect(screen.queryByText(/^Covered in /, { ignore: "script, style, [data-sizer] *" })).toBeNull(); // the hidden reserve copies are not shown
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.ceil(t.durationMs / 1000)) } });
    expect(warm()).toBe("on");
    expect(screen.getByText("Covered in 18 seconds", { ignore: "script, style, [data-sizer] *" })).toBeTruthy();
    expect(screen.getByText("Next: Covered lets the family (Sofia) know and calls Lan back.", { ignore: "script, style, [data-sizer] *" })).toBeTruthy();
  });

  it("phase tabs in the frame jump the run; their times come from the run, and the reached one is the current step (not a toggle)", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    const tabs = within(screen.getByRole("group", { name: "Jump to a moment in the run" })).getAllByRole("button");
    // The word first, then its time: a reader hears "Calling, 5:02:07 a.m.".
    expect(tabs.map((b) => b.textContent)).toEqual([`Call-in5:02:00${NBSP}a.m.`, `Calling5:02:07${NBSP}a.m.`, `Covered5:02:18${NBSP}a.m.`]);
    fireEvent.click(tabs[2]!);
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy(); // a jump pauses, like the slider
    expect(warm()).toBe("on");
    expect(tabs[2]!.getAttribute("aria-current")).toBe("step");
    fireEvent.click(tabs[0]!);
    expect(warm()).toBe("off");
    expect(tabs[0]!.getAttribute("aria-current")).toBe("step");
    expect(tabs[2]!.hasAttribute("aria-current")).toBe(false);
  });

  it("pauses when the slider moves, and does not carry on by itself", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    fireEvent.change(screen.getByRole("slider"), { target: { value: "3" } });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(30_000));
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toMatch(/^0:03 of /);
    expect(screen.getByRole("slider").getAttribute("aria-label")).toBe("Position in the simulated run");
  });

  it("warms the band slowly only when playback crosses the booking, never when the reader scrubs", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    const scene = frameEl;
    expect(scene().getAttribute("data-playing")).toBe("true");
    expect(scene().getAttribute("data-warm-motion")).toBe("quick");
    act(() => vi.advanceTimersByTime(t.fillAtMs! + 100));
    expect(scene().getAttribute("data-warm-motion")).toBe("slow");
    act(() => vi.advanceTimersByTime(1_500));
    expect(scene().getAttribute("data-warm-motion")).toBe("quick");
    // Scrub back and forward over the booking: paused, so no slow dawn.
    fireEvent.change(screen.getByRole("slider"), { target: { value: "0" } });
    expect(scene().getAttribute("data-playing")).toBe("false");
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.round(t.fillAtMs! / 1000)) } });
    expect(warm()).toBe("on");
    expect(scene().getAttribute("data-warm-motion")).toBe("quick");
  });

  it("describes the frame only at event times: the sentence never changes between events", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    const labels: string[] = [frameSentence()!];
    for (let ms = 0; ms < t.durationMs + 1_000; ms += 250) {
      act(() => vi.advanceTimersByTime(250));
      if (frameSentence() !== labels.at(-1)) labels.push(frameSentence()!);
    }
    const instants = new Set(demoRun.events.map((e) => e.at)).size;
    expect(labels.length - 1).toBeLessThanOrEqual(instants - 1);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.at(-1)).toMatch(/^At 5:02:28\sa\.m\.: Lan called in sick\. Minh: Covered\./);
  }, 20_000);

  it("shows the Board in a frame on the landing: the shift card, Lan's card, one row per person called; one h1, no live region", () => {
    const { container } = render(<LandingPage />);
    act(() => {});
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelectorAll("[aria-live], [role='status'], [role='alert']")).toHaveLength(0);
    const frame = frameEl() as HTMLElement;
    expect(frame.closest("section")!.id).toBe("calls");
    const shift = within(frame).getByRole("region", { name: "The open shift" });
    // The client's name is cleaned outside text; the hours are ours, so "8:00 a.m." keeps its no-break space and never splits.
    expect(within(shift).getByRole("heading", { level: 2 }).textContent).toBe(`Mrs. Alvarez · 8:00${NBSP}a.m.–12:00${NBSP}p.m.`);
    expect(within(frame).getByRole("article", { name: "Lan's call-in" })).toBeTruthy();
    const people = within(frame).getByRole("list", { name: "Who Covered called at once" }).querySelectorAll(":scope > li");
    expect(people).toHaveLength(3);
    for (const li of people) {
      expect(li.getAttribute("data-state")).toMatch(/^(waiting|ringing|talking|yes|covered|settled)$/);
      expect(li.querySelector("svg[data-glyph]")).not.toBeNull();
    }
    expect(container.querySelector("[data-sky], [data-window]")).toBeNull(); // no street, no sky
  });

  it("shows no tool timing for a simulated run, anywhere", () => {
    const tool = demoRun.events.find((e) => e.type === "attempt.tool")!;
    const timed: RecordedRun = { ...demoRun, source: "sim", events: demoRun.events.map((e) => (e === tool && e.type === "attempt.tool" ? { ...e, ms: 4242 } : e)) };
    reduced = true;
    const { container } = render(<><Hero run={timed} /><RunStage run={timed} /></>);
    act(() => {});
    expect(container.textContent).not.toMatch(/4242|\d\s?ms\b/);
  });

  it("claims no booking, live call or real call before the board shows one", () => {
    const { container } = render(<RunStage run={demoRun} />);
    const text = () => visibleText(container);
    expect(text()).not.toMatch(/booked|\blive\b|real call/i);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.floor(t.fillAtMs! / 1000) - 1) } });
    expect(text()).not.toMatch(/booked|\blive\b|real call/i);
    expect(visibleText(container)).not.toContain("Covered in");
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.ceil(t.durationMs / 1000)) } });
    expect(text()).toMatch(/Booked/);
  });

  it("keeps the event list exactly as tall at every second: every row is always there, rows not yet reached are hidden from sight and from assistive technology", () => {
    render(<RunStage run={demoRun} />);
    act(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const all = board.timeline.length;
    const reachedAt: number[] = [];
    for (let sec = 0; sec <= Math.ceil(t.durationMs / 1000); sec++) {
      fireEvent.change(screen.getByRole("slider"), { target: { value: String(sec) } });
      const rows = document.querySelectorAll("details li");
      expect(rows, `second ${sec}`).toHaveLength(all);
      const shown = document.querySelectorAll("details li[data-reached='true']").length;
      expect(document.querySelectorAll("details li[aria-hidden='true']")).toHaveLength(all - shown);
      reachedAt.push(shown);
      // Nothing is claimed early: the unreached rows carry no sighted or spoken text.
      if (sec === 0) expect(visibleText(document.body)).not.toMatch(/Booked Minh/);
    }
    expect(reachedAt[0]).toBeLessThan(all);
    expect(reachedAt.at(-1)).toBe(all);
    expect([...reachedAt].sort((a, b) => a - b)).toEqual(reachedAt);
  });

  it("styles the list so hidden rows keep their height, and opens it under reduced motion in CSS", () => {
    const css = CSS("landing/run-stage.module.css");
    expect(css).toMatch(/\[data-reached="false"\]\s*\{\s*visibility:\s*hidden;/);
    expect(css).not.toMatch(/\[data-reached="false"\][^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.events\s*\{\s*display:\s*none;[^@]*\.eventsOpen\s*\{\s*display:\s*grid;/);
  });

  it("says 'real run' and not 'simulated' for a recorded live run (M5)", () => {
    const { container } = render(<RunStage run={{ ...demoRun, source: "live", label: "Recorded run" }} />);
    expect(screen.getByText("Real calls")).toBeTruthy(); // the source lives in the frame's source label
    expect(container.textContent).not.toMatch(/simulated/i);
    expect(screen.getByRole("slider").getAttribute("aria-label")).toBe("Position in the real run");
  });

  it("hydrates the prerendered first frame without a mismatch", () => {
    const errors: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a); });
    const html = renderToString(<RunStage run={demoRun} />);
    expect(html).toContain('data-warm="off"');
    expect(html).toContain(`At 5:02:00${NBSP}a.m.: Lan called in sick.`);
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    act(() => { hydrateRoot(host, <RunStage run={demoRun} />, { onRecoverableError: (e) => errors.push(e) }); });
    expect(errors).toEqual([]);
    expect(host.querySelector("[data-frame]")).not.toBeNull();
    host.remove();
  });
});
