import { foldEvents } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Scrubber } from "../src/replay/scrubber";
import { isSnapping, replayFrame, replayTimeline } from "../src/replay/timeline";
import { usePlayback } from "../src/replay/use-playback";
import { demoRun } from "../src/runs/demo-run";

const events = demoRun.events;
const t = replayTimeline(events);

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const at = (ms: number) => new Date(Date.parse("2026-12-10T10:00:00Z") + ms).toISOString();
const withAt = (e: CampaignEvent, ms: number): CampaignEvent => ({ ...e, at: at(ms) });

describe("replayTimeline and replayFrame", () => {
  it("spans the run from its first to its last event and knows when the shift was filled", () => {
    expect(t.startMs).toBe(Date.parse(events[0]!.at));
    expect(t.durationMs).toBe(Date.parse(events.at(-1)!.at) - Date.parse(events[0]!.at));
    expect(t.fillAtMs).toBe(Date.parse(events.find((e) => e.type === "shift.filled")!.at) - t.startMs);
    expect(t.marks.map((m) => m.label)).toContain("Booked Minh");
  });

  it("draws the Board as it was at each moment, using the shared reducer", () => {
    const first = replayFrame(events, t, 0);
    expect(first.board.status).not.toBe("FILLED");
    expect(first.now.toISOString()).toBe(events[0]!.at);
    expect(replayFrame(events, t, t.durationMs).board).toEqual(foldEvents(events));
    expect(replayFrame(events, t, t.fillAtMs! - 1).board.receipt).toBeNull();
    expect(replayFrame(events, t, t.fillAtMs!).board.receipt?.firstName).toBe("Minh");
  });

  it("snaps only while playing through the 1.2 s after the booking", () => {
    expect(isSnapping(t, t.fillAtMs!, true)).toBe(true);
    expect(isSnapping(t, t.fillAtMs! + 1199, true)).toBe(true);
    expect(isSnapping(t, t.fillAtMs! + 1200, true)).toBe(false);
    expect(isSnapping(t, t.fillAtMs!, false)).toBe(false);
  });

  it("spans the true earliest to latest instant when a later id carries an earlier time (ruling P11)", () => {
    const skewed = events.map((e) => ({ ...e }));
    // The last event by id happens first on the clock; a middle one happens last.
    skewed[skewed.length - 1] = withAt(skewed.at(-1)!, -5_000);
    skewed[10] = withAt(skewed[10]!, 40_000);
    const times = skewed.map((e) => Date.parse(e.at));
    const tl = replayTimeline(skewed);
    expect(tl.startMs).toBe(Math.min(...times));
    expect(tl.durationMs).toBe(Math.max(...times) - Math.min(...times));
    // At the end every event has happened, so the last one is reached.
    expect(replayFrame(skewed, tl, tl.durationMs).board).toEqual(foldEvents(skewed));
    expect(replayFrame(skewed, tl, 0).now.toISOString()).toBe(at(-5_000));
    for (const m of tl.marks) expect(m.atMs).toBeGreaterThanOrEqual(0);
  });

  it("ignores events whose time cannot be read", () => {
    const messy = [...events, { ...events[0]!, id: 999, at: "not a time" } as CampaignEvent];
    const tl = replayTimeline(messy);
    expect(tl.startMs).toBe(t.startMs);
    expect(tl.durationMs).toBe(t.durationMs);
    expect(Number.isFinite(tl.fillAtMs!)).toBe(true);
  });

  it("has no length with zero or one event, and no NaN anywhere", () => {
    const none = replayTimeline([]);
    expect([none.durationMs, none.fillAtMs, none.marks]).toEqual([0, null, []]);
    const one = replayTimeline(events.slice(0, 1));
    expect(one.durationMs).toBe(0);
    const filledOnly = events.filter((e) => e.type === "shift.filled");
    const lone = replayTimeline(filledOnly);
    expect(lone.durationMs).toBe(0);
    expect(lone.marks).toEqual([{ atMs: 0, label: "Booked Minh" }]);
    expect(replayFrame(events.slice(0, 1), one, 0).now.toISOString()).toBe(events[0]!.at);
    expect(Number.isNaN(replayFrame([], none, 0).now.getTime())).toBe(false);
  });
});

describe("replayTimeline with hostile or huge logs", () => {
  it("marks the moment the run goes to the scheduler with the Board's own words, never \"Escalated\"", () => {
    const escalated = { ...events[0]!, type: "campaign.escalated", reason: "timer" } as CampaignEvent;
    const labels = replayTimeline([events[0]!, withAt(escalated, 5_000)]).marks.map((m) => m.label);
    expect(labels).toEqual(["Needs you"]);
  });

  it("handles 130k events without a stack overflow (spreading into Math.min would throw)", () => {
    const big = Array.from({ length: 130_000 }, (_, i) => ({ ...events[0]!, id: i + 1, at: at(i) }) as CampaignEvent);
    const tl = replayTimeline(big);
    expect(tl.durationMs).toBe(129_999);
  });

  it("cleans a booked caregiver's name before it becomes a mark label (ruling M4)", () => {
    const rlo = String.fromCharCode(0x202e);
    const zw = String.fromCharCode(0x200b);
    const hostile = events.map((e) => (e.type === "shift.filled" ? { ...e, firstName: `Mi${rlo}nh${zw}` } : e));
    const label = replayTimeline(hostile).marks.find((m) => m.label.startsWith("Booked"))!.label;
    expect(label).toBe("Booked Minh");
    expect(label).not.toContain(rlo);
    expect(label).not.toContain(zw);
  });

  it("snaps only when playback started before the booking (ruling M7)", () => {
    expect(isSnapping(t, t.fillAtMs! + 100, true, t.fillAtMs! - 1_000)).toBe(true);
    expect(isSnapping(t, t.fillAtMs! + 100, true, t.fillAtMs!)).toBe(false); // pressed Play inside the window: no cut-off Snap
    expect(isSnapping(t, t.fillAtMs! + 100, true, t.fillAtMs! + 50)).toBe(false);
  });
});

describe("usePlayback", () => {
  it("plays in real time, pauses, seeks within bounds, stops at the end and starts over", () => {
    const { result } = renderHook(() => usePlayback({ durationMs: 5_000 }));
    expect([result.current.positionMs, result.current.playing]).toEqual([0, false]);
    act(() => result.current.play());
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current.positionMs).toBe(1_000);
    act(() => result.current.pause());
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current.positionMs).toBe(1_000);
    act(() => result.current.seek(99_000));
    expect([result.current.positionMs, result.current.ended]).toEqual([5_000, true]);
    act(() => result.current.seek(-5));
    expect(result.current.positionMs).toBe(0);
    act(() => { result.current.seek(4_500); result.current.play(); });
    act(() => vi.advanceTimersByTime(2_000));
    expect([result.current.positionMs, result.current.playing, result.current.ended]).toEqual([5_000, false, true]);
    act(() => result.current.play());
    expect([result.current.positionMs, result.current.playing]).toEqual([0, true]);
  });

  it("can start playing by itself", () => {
    const { result } = renderHook(() => usePlayback({ durationMs: 5_000, autoplay: true }));
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.positionMs).toBe(500);
  });

  it("never starts by itself when the reader asked for reduced motion, whatever autoplay says", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
    const { result } = renderHook(() => usePlayback({ durationMs: 5_000, autoplay: true }));
    act(() => vi.advanceTimersByTime(2_000));
    expect([result.current.playing, result.current.positionMs]).toEqual([false, 0]);
    act(() => result.current.play()); // an explicit press still plays
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.positionMs).toBe(500);
  });

  it("follows the monotone clock: a throttled timer catches up the whole gap", () => {
    let perf = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => perf);
    const { result } = renderHook(() => usePlayback({ durationMs: 60_000, tickMs: 100 }));
    act(() => result.current.play());
    perf += 3_000;
    act(() => vi.advanceTimersByTime(100));
    expect(result.current.positionMs).toBe(3_000);
    vi.restoreAllMocks();
  });

  it("jumps to the wall clock when a hidden tab is shown again, and stops at the end", () => {
    let perf = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => perf);
    const { result } = renderHook(() => usePlayback({ durationMs: 10_000 }));
    act(() => result.current.play());
    perf += 4_000;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(result.current.positionMs).toBe(4_000);
    perf += 60_000;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect([result.current.positionMs, result.current.playing, result.current.ended]).toEqual([10_000, false, true]);
    vi.restoreAllMocks();
  });

  it("never goes backwards or negative when the device clock steps back mid-play (ruling M5)", () => {
    const seen: number[] = [];
    const { result } = renderHook(() => { const pb = usePlayback({ durationMs: 60_000 }); seen.push(pb.positionMs); return pb; });
    act(() => result.current.play());
    act(() => vi.advanceTimersByTime(1_000));
    act(() => { vi.setSystemTime(Date.now() - 10_000); });
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current.positionMs).toBe(2_000);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0);
    expect(seen).toEqual([...seen].sort((x, y) => x - y));
  });

  it("pauses at the exact moment, not the last tick (ruling M6)", () => {
    const { result } = renderHook(() => usePlayback({ durationMs: 60_000, tickMs: 250 }));
    act(() => result.current.play());
    act(() => vi.advanceTimersByTime(450));
    expect(result.current.positionMs).toBe(250);
    act(() => result.current.pause());
    expect(result.current.positionMs).toBe(450);
  });

  it("pressing Play while already playing re-anchors at the exact moment (ruling M6)", () => {
    const { result } = renderHook(() => usePlayback({ durationMs: 60_000, tickMs: 250 }));
    act(() => result.current.play());
    act(() => vi.advanceTimersByTime(450));
    act(() => result.current.play());
    expect(result.current.positionMs).toBe(450);
    act(() => vi.advanceTimersByTime(300)); // the tick at 750 ms reads 450 + 300
    expect(result.current.positionMs).toBe(750);
  });

  it("keeps the new position when seeking while playing", () => {
    const { result } = renderHook(() => usePlayback({ durationMs: 60_000 }));
    act(() => result.current.play());
    act(() => vi.advanceTimersByTime(1_000));
    act(() => result.current.seek(30_000));
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.positionMs).toBe(30_500);
  });

  it("leaves no timer behind: paused, finished or unmounted", () => {
    const base = vi.getTimerCount();
    const { result, unmount } = renderHook(() => usePlayback({ durationMs: 3_000 }));
    act(() => result.current.play());
    expect(vi.getTimerCount()).toBeGreaterThan(base);
    act(() => result.current.pause());
    expect(vi.getTimerCount()).toBe(base);
    act(() => result.current.play());
    act(() => vi.advanceTimersByTime(4_000));
    expect([result.current.playing, vi.getTimerCount()]).toEqual([false, base]);
    act(() => result.current.play());
    unmount();
    expect(vi.getTimerCount()).toBe(base);
    const auto = renderHook(() => usePlayback({ durationMs: 3_000, autoplay: true }));
    auto.unmount();
    expect(vi.getTimerCount()).toBe(base);
  });

  it("does not double-advance under StrictMode", () => {
    const { result } = renderHook(() => usePlayback({ durationMs: 10_000, autoplay: true }), { wrapper: StrictMode });
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current.positionMs).toBe(1_000);
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("Scrubber", () => {
  it("is a named button and a native slider that speaks the position in words", () => {
    const onSeek = vi.fn();
    const onToggle = vi.fn();
    const { rerender } = render(<Scrubber positionMs={12_400} durationMs={28_500} playing={false} onToggle={onToggle} onSeek={onSeek} clock="5:02:12 a.m." />);
    const slider = screen.getByRole("slider", { name: "Position in the run" });
    expect(slider.getAttribute("aria-valuetext")).toBe("0:12 of 0:28");
    expect([slider.getAttribute("min"), slider.getAttribute("max"), (slider as HTMLInputElement).value]).toEqual(["0", "29", "12"]); // the last partial second stays reachable
    fireEvent.change(slider, { target: { value: "20" } });
    expect(onSeek).toHaveBeenCalledWith(20_000);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(onToggle).toHaveBeenCalledOnce();
    rerender(<Scrubber positionMs={0} durationMs={28_500} playing onToggle={onToggle} onSeek={onSeek} />);
    expect(screen.getByRole("button", { name: "Pause" }).querySelector("[data-glyph='pause']")).not.toBeNull();
  });

  it("steps one second with the arrow keys, rests at the far end when the run is over, and keeps its marks out of the tab order", () => {
    const marks = [{ atMs: 18_000, label: "Booked Minh" }, { atMs: 18_000, label: "Escalated" }]; // two marks, one instant
    const { container, rerender } = render(<Scrubber positionMs={28_500} durationMs={28_500} playing={false} onToggle={() => {}} onSeek={() => {}} marks={marks} />);
    const slider = screen.getByRole("slider") as HTMLInputElement;
    expect(slider.step).toBe("1");
    expect(slider.value).toBe("29");
    const list = container.querySelector("ul")!;
    expect(list.getAttribute("aria-hidden")).toBe("true");
    expect(list.querySelectorAll("li")).toHaveLength(1); // two marks on one instant become one label (ruling M3)
    expect(list.querySelector("li")!.textContent).toBe("Booked Minh · Escalated");
    expect(container.querySelectorAll("a, button, input, [tabindex]")).toHaveLength(2); // the toggle and the slider only
    expect(container.querySelector("[aria-live]")).toBeNull();
    rerender(<Scrubber positionMs={0} durationMs={0} playing={false} onToggle={() => {}} onSeek={() => {}} marks={[{ atMs: 0, label: "x" }]} />);
    expect(container.querySelector("li")!.getAttribute("style")).toContain("left: 0%");
  });

  it("anchors a mark left near the start, right near the end, centred between, and merges close neighbours (ruling M3)", () => {
    const marks = [{ atMs: 1_000, label: "A" }, { atMs: 50_000, label: "B" }, { atMs: 54_000, label: "C" }, { atMs: 99_000, label: "D" }];
    const { container } = render(<Scrubber positionMs={0} durationMs={100_000} playing={false} onToggle={() => {}} onSeek={() => {}} marks={marks} />);
    const items = [...container.querySelectorAll("li")];
    expect(items.map((li) => [li.textContent, li.getAttribute("data-anchor")])).toEqual([["A", "start"], ["B · C", "centre"], ["D", "end"]]);
    expect(items[0]!.getAttribute("style")).toContain("left: 1%");
    expect(items[2]!.getAttribute("style")).toContain("right: 1%");
  });
});
