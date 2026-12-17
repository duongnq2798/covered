import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hero } from "../src/landing/hero";
import { LandingPage } from "../src/pages/landing-page";
import { replayTimeline } from "../src/replay/timeline";
import { demoRun } from "../src/runs/demo-run";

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
let reduced = false;
let hidden = false;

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

describe("Hero", () => {
  it("says what Covered does, with an honest primary action and a way to watch the run", () => {
    render(<Hero run={demoRun} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Call in sick. Go back to bed.");
    expect(screen.getByText("When a caregiver calls in sick, Covered phones three of the right people at once and books the first one who says yes.")).toBeTruthy();
    expect(screen.getByText(`Built on Twilio Voice · an AI that says it${AP}s an AI`)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Real phone calls/); // spec 1619e97: no real-call claim beside a simulated run
    expect(document.querySelector(".eyebrow")!.textContent).toBe("For home-care agencies");
    // With a server, taking the call yourself opens Try it (text mode); the static build keeps the disabled pill (static-site.test).
    const primary = screen.getByRole("link", { name: /Take the call yourself/ });
    expect(primary.getAttribute("href")).toBe("/try");
    expect(screen.queryByText("Opens once Covered has a public phone number.")).toBeNull();
    // Watching the run comes first, as the primary; the phone line is the quiet second.
    const watch = screen.getByRole("link", { name: "See a morning, start to finish" });
    expect(watch.compareDocumentPosition(primary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link", { name: "See a morning, start to finish" }).getAttribute("href")).toBe("/campaigns/cmp_demo_run/replay");
    expect(screen.getByText(demoRun.label)).toBeTruthy();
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

  it("plays the run once in real time, from a calm band to a warm one, and stops on the last frame", () => {
    render(<Hero run={demoRun} />);
    act(() => {});
    expect(warm()).toBe("off");
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.fillAtMs! + 100));
    expect(warm()).toBe("on");
    expect(screen.getByText("Covered in 18 seconds")).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.durationMs * 3));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(warm()).toBe("on");
  });

  it("says how many events the run has reached while it plays, and \"Every event\" only once it has reached them all", () => {
    render(<Hero run={demoRun} />);
    act(() => {});
    const total = foldEvents(demoRun.events).timeline.length;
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
    render(<Hero run={demoRun} />);
    act(() => {});
    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("does not start in a hidden tab", () => {
    hidden = true;
    render(<Hero run={demoRun} />);
    act(() => vi.advanceTimersByTime(5_000));
    expect(warm()).toBe("off");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("starts, once, when a tab that opened hidden is first shown", () => {
    hidden = true;
    render(<Hero run={demoRun} />);
    act(() => vi.advanceTimersByTime(5_000));
    hidden = false;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.fillAtMs! + 100));
    expect(warm()).toBe("on");
  });

  it("carries on from where it paused when the tab comes back, and never restarts a finished run", () => {
    render(<Hero run={demoRun} />);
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
    render(<Hero run={demoRun} />);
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
    const { container } = render(<Hero run={demoRun} />);
    const exact = [...container.querySelectorAll("*")].filter((n) => n.children.length === 0 && n.textContent === "Simulated run");
    expect(exact).toHaveLength(1);
    expect(frameEl().contains(exact[0]!)).toBe(true);
    const caption = screen.getByText(demoRun.label);
    expect(screen.getByRole("slider").compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the final frame and every event under reduced motion", () => {
    reduced = true;
    render(<Hero run={demoRun} />);
    act(() => {});
    expect(warm()).toBe("on");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    // "Open" is chosen by CSS (reduced motion), so the first paint is already final: no `open` attribute to flip after hydration.
    const details = screen.getByText("Every event in this run").closest("details")!;
    expect(details.open).toBe(false);
    const all = foldEvents(demoRun.events).timeline.length;
    const list = screen.getByRole("group", { name: "Every event in this run" });
    expect(list.querySelectorAll("li[data-reached='true']")).toHaveLength(all);
    expect(details.querySelectorAll("li[data-reached='true']")).toHaveLength(all);
    act(() => vi.advanceTimersByTime(60_000));
    expect(warm()).toBe("on");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("lets the scrubber move the frame to any second; the stamp appears only once covered", () => {
    render(<Hero run={demoRun} />);
    act(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.floor(t.fillAtMs! / 1000) - 1) } });
    expect(warm()).toBe("off");
    expect(screen.queryByText(/^Covered in /)).toBeNull();
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.ceil(t.durationMs / 1000)) } });
    expect(warm()).toBe("on");
    expect(screen.getByText("Covered in 18 seconds")).toBeTruthy();
    expect(screen.getByText("Next: Covered lets the family (Sofia) know and calls Lan back.")).toBeTruthy();
  });

  it("phase tabs in the frame jump the run; their times come from the run, and the reached one is the current step (not a toggle)", () => {
    render(<Hero run={demoRun} />);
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
    render(<Hero run={demoRun} />);
    act(() => {});
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    fireEvent.change(screen.getByRole("slider"), { target: { value: "3" } });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(30_000));
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toMatch(/^0:03 of /);
    expect(screen.getByRole("slider").getAttribute("aria-label")).toBe("Position in the simulated run");
  });

  it("warms the band slowly only when playback crosses the booking, never when the reader scrubs", () => {
    render(<Hero run={demoRun} />);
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
    render(<Hero run={demoRun} />);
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

  it("shows the Board in a frame: the shift card, Lan's card, one row per person called; one h1, no live region", () => {
    const { container } = render(<LandingPage />);
    act(() => {});
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelectorAll("[aria-live], [role='status'], [role='alert']")).toHaveLength(0);
    const frame = frameEl() as HTMLElement;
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
    const { container } = render(<Hero run={timed} />);
    act(() => {});
    expect(container.textContent).not.toMatch(/4242|\d\s?ms\b/);
  });

  it("claims no booking, live call or real call before the board shows one", () => {
    const { container } = render(<Hero run={demoRun} />);
    const text = () => visibleText(container);
    expect(text()).not.toMatch(/booked|\blive\b|real call/i);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.floor(t.fillAtMs! / 1000) - 1) } });
    expect(text()).not.toMatch(/booked|\blive\b|real call/i);
    expect(visibleText(container)).not.toContain("Covered in");
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.ceil(t.durationMs / 1000)) } });
    expect(text()).toMatch(/Booked/);
  });

  it("keeps the page when the run cannot be drawn", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken: RecordedRun = { ...demoRun, tz: "Not/A_Zone" };
    const { container } = render(<LandingPage />);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const { container: c2 } = render(<Hero run={broken} />);
    expect(c2.querySelectorAll("h1")).toHaveLength(1);
    expect(c2.querySelector("h1")!.textContent).toBe("Call in sick. Go back to bed.");
    expect(c2.querySelector("[role='alert']")).not.toBeNull();
    expect(screen.getByText("The run can't be drawn")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "See a morning, start to finish" }).length).toBeGreaterThan(0);
  });

  it("keeps the event list exactly as tall at every second: every row is always there, rows not yet reached are hidden from sight and from assistive technology", () => {
    render(<Hero run={demoRun} />);
    act(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const all = foldEvents(demoRun.events).timeline.length;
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
    const css = CSS("landing/hero.module.css");
    expect(css).toMatch(/\[data-reached="false"\]\s*\{\s*visibility:\s*hidden;/);
    expect(css).not.toMatch(/\[data-reached="false"\][^{]*\{[^}]*display:\s*none/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.events\s*\{\s*display:\s*none;[^@]*\.eventsOpen\s*\{\s*display:\s*grid;/);
  });

  it("lays the headline out as two whole sentences and keeps the grid from re-centring the copy (I1, I2)", () => {
    const { container } = render(<Hero run={demoRun} />);
    const spans = [...container.querySelectorAll("h1 > span")].map((n) => n.textContent);
    expect(spans).toEqual(["Call in sick.", "Go back to bed."]);
    expect(container.querySelector("h1 > span:last-child")!.classList.contains("accent")).toBe(true);
    const css = CSS("landing/hero.module.css");
    expect(css).toMatch(/\.line\s*\{\s*display:\s*inline-block;/);
    expect(css).toMatch(/\.copy h1\s*\{[^}]*max-width:\s*none;/);
    expect(css).toMatch(/clamp\(2\.5rem,\s*1\.6rem \+ 3\.6vw,\s*4\.5rem\)/);
    expect(css).toMatch(/\.grid\s*\{[^}]*align-items:\s*start;/);
  });

  it("says 'real run' and not 'simulated' for a recorded live run (M5)", () => {
    render(<Hero run={{ ...demoRun, source: "live" }} />);
    expect(screen.getByRole("link", { name: "See a morning, start to finish" })).toBeTruthy();
    expect(screen.getByText("Real calls")).toBeTruthy(); // the source lives in the frame's source label
    expect(screen.queryByRole("link", { name: /simulated/ })).toBeNull();
    expect(screen.getByRole("slider").getAttribute("aria-label")).toBe("Position in the real run");
  });

  it("hydrates the prerendered first frame without a mismatch", () => {
    const errors: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a); });
    const html = renderToString(<Hero run={demoRun} />);
    expect(html).toContain('data-warm="off"');
    expect(html).toContain(`At 5:02:00${NBSP}a.m.: Lan called in sick.`);
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    act(() => { hydrateRoot(host, <Hero run={demoRun} />, { onRecoverableError: (e) => errors.push(e) }); });
    expect(errors).toEqual([]);
    expect(host.querySelector("[data-frame]")).not.toBeNull();
    host.remove();
  });
});
