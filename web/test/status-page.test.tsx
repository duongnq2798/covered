import type { StatusReport } from "@shared/api";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingPage } from "../src/pages/landing-page";
import { StatusPage } from "../src/pages/status-page";
import { agoText, LiveLine, liveLineText } from "../src/status/live-line";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const EMPTY: StatusReport = { version: "0.1.0", lastRealCallAt: null, lastSelfCheck: null, latencyP50Ms24h: null, latencyTurns24h: 0, spendToday: { day: "2026-12-10", twilioUsd: 0, llmUsd: 0, totalUsd: 0, ceilingUsd: null }, spendMetered: false };
const BUSY: StatusReport = { ...EMPTY, lastRealCallAt: "2026-12-10T11:56:00.000Z", latencyP50Ms24h: 412, latencyTurns24h: 37, spendToday: { day: "2026-12-10", twilioUsd: 0.42, llmUsd: 0.31, totalUsd: 0.73, ceilingUsd: null }, spendMetered: true };
const serve = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const dd = (term: string) => screen.getByText(term).nextElementSibling as HTMLElement;
const row = (term: string) => { const c = dd(term).cloneNode(true) as HTMLElement; c.querySelectorAll("[data-hint]").forEach((h) => h.remove()); return c.textContent; };

afterEach(() => { vi.useRealTimers(); });

describe("agoText and liveLineText", () => {
  const ago = (ms: number) => agoText(new Date(NOW.getTime() - ms).toISOString(), NOW);
  it("says how long ago in words, and nothing at all without a real call", () => {
    expect([ago(20_000), ago(4 * 60_000), ago(2 * 3_600_000), ago(3 * 86_400_000), ago(-5_000)]).toEqual(["just now", "4 min ago", "2 h ago", "3 days ago", "just now"]);
    expect(liveLineText(BUSY, NOW)).toBe("Live · last real call 4 min ago");
    expect(liveLineText(EMPTY, NOW)).toBeNull();
  });

  it("changes words exactly at the minute, hour and day boundaries", () => {
    expect([ago(59_000), ago(60_000), ago(59 * 60_000), ago(60 * 60_000), ago(23 * 3_600_000), ago(24 * 3_600_000), ago(47 * 3_600_000), ago(48 * 3_600_000)])
      .toEqual(["just now", "1 min ago", "59 min ago", "1 h ago", "23 h ago", "1 day ago", "1 day ago", "2 days ago"]);
  });

  it("never gives a negative or NaN time: the future reads 'just now', garbage reads nothing", () => {
    expect(ago(-4 * 60_000 - 59_000)).toBe("just now");
    expect(ago(-5 * 60_000 - 1_000)).toBeNull();
    expect(ago(-3 * 86_400_000)).toBeNull();
    expect(agoText("2099-01-01T00:00:00.000Z", NOW)).toBeNull();
    expect(agoText(NOW.toISOString(), new Date(Number.NaN))).toBeNull();
    expect(agoText("not a date", NOW)).toBeNull();
    expect(agoText("", NOW)).toBeNull();
    expect(liveLineText({ ...BUSY, lastRealCallAt: "yesterday-ish" }, NOW)).toBeNull();
    expect(liveLineText({ ...BUSY, lastRealCallAt: "2099-01-01T00:00:00.000Z" }, NOW)).toBeNull();
  });

  it("says 'Live' only within 24 h; older is a plain 'Last real call' (I2)", () => {
    const line = (ms: number) => liveLineText({ ...BUSY, lastRealCallAt: new Date(NOW.getTime() - ms).toISOString() }, NOW);
    expect(line(23 * 3_600_000 + 59 * 60_000)).toBe("Live · last real call 23 h ago");
    expect(line(24 * 3_600_000)).toBe("Last real call 1 day ago");
    expect(line(999 * 86_400_000)).toBe("Last real call 999 days ago");
  });
});

/** The live line fetches after the page has loaded (a macrotask), so a test lets one pass, then the fetch settles. */
const settle = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); };

describe("LiveLine", () => {
  it("renders nothing until the server reports a real call, and no 'Live' word", async () => {
    const { container } = render(<LiveLine fetchImpl={serve(EMPTY)} />);
    expect(container.textContent).toBe("");
    await settle();
    expect(container.textContent).toBe("");
    expect(container.innerHTML).not.toMatch(/live/i);
  });

  it("asks the server only after the page has loaded, never during the first paint (landing LCP)", async () => {
    const f = serve(BUSY);
    render(<LiveLine fetchImpl={f} />);
    expect(f).not.toHaveBeenCalled(); // not in the hydration effect
    await settle();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("shows the live line with a drawn dot when there is one", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const { container } = render(<LiveLine fetchImpl={serve(BUSY)} />);
    await settle();
    expect(container.textContent).toBe("Live · last real call 4 min ago");
    expect(container.querySelector("[data-glyph='dot']")).not.toBeNull();
  });

  it("stays silent when the status call fails, answers non-2xx, or sends a wrong shape", async () => {
    for (const f of [vi.fn().mockRejectedValue(new TypeError("offline")), serve({}, 500), serve({ ...BUSY, latencyTurns24h: "many" }), serve("live", 200), serve(null)]) {
      const { container, unmount } = render(<LiveLine fetchImpl={f as never} />);
      await settle();
      expect(container.textContent).toBe("");
      unmount();
    }
  });

  it("an old call gets no 'Live' word and no dot", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const { container } = render(<LiveLine fetchImpl={serve({ ...BUSY, lastRealCallAt: "2026-10-01T00:00:00.000Z" })} />);
    await settle();
    expect(container.textContent).toBe("Last real call 70 days ago");
    expect(container.querySelector("[data-glyph]")).toBeNull();
  });

  it("stays silent for a last-call time in the far future", async () => {
    const { container } = render(<LiveLine fetchImpl={serve({ ...BUSY, lastRealCallAt: "2099-01-01T00:00:00.000Z" })} />);
    await settle();
    expect(container.textContent).toBe("");
  });

  it("the whole landing says no 'Live' anywhere when no real call exists", async () => {
    const { container } = render(<LandingPage liveLine={<LiveLine fetchImpl={serve(EMPTY)} />} />);
    await settle();
    expect(container.textContent).not.toMatch(/\blive\b/i);
  });

  it("stays silent for a last-call time it cannot read", async () => {
    const { container } = render(<LiveLine fetchImpl={serve({ ...BUSY, lastRealCallAt: "soon" })} />);
    await settle();
    expect(container.textContent).toBe("");
  });
});

describe("StatusPage", () => {
  it("shows every value with its honest empty wording", async () => {
    render(<StatusPage fetchImpl={serve(EMPTY)} />);
    expect(screen.getByRole("status", { name: "Loading status" })).toBeTruthy();
    await act(async () => {});
    expect(screen.getByRole("heading", { level: 1, name: "Status" })).toBeTruthy();
    expect(row("Last real call")).toBe("None yet");
    expect(row("Daily self-check")).toBe("Not run yet");
    expect(row("Server reply time (median, 24 h)")).toBe("No real calls in the last 24 h");
    expect(row("Spend today")).toBe("Not metered yet");
    expect(row("Version")).toBe("0.1.0");
    expect(document.body.textContent).not.toMatch(/\$0\.00|passed|Nothing here is estimated|\b0 ms/);
    expect(document.title).toBe("Status · Covered");
  });

  // Lighthouse measured CLS 0.195 on /status: the footer moved when the answer replaced a short skeleton. The loading state
  // is the page's own shape (the same five rows and the latency hint), so the answer changes words and nothing else.
  it("while loading, already draws the five rows it will fill, so nothing moves when the answer arrives", async () => {
    const { container } = render(<StatusPage fetchImpl={serve(EMPTY)} />);
    const terms = () => [...container.querySelectorAll("dt")].map((t) => t.textContent);
    const expected = ["Last real call", "Daily self-check", "Server reply time (median, 24 h)", "Spend today", "Version"];
    expect(terms()).toEqual(expected);
    expect(container.querySelector("dl")!.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector("[data-hint]")).not.toBeNull();
    expect(screen.getByRole("status", { name: "Loading status" })).toBeTruthy();
    const loadingHint = container.querySelector("[data-hint]")!.textContent;
    await act(async () => {});
    expect(terms()).toEqual(expected);
    expect(container.querySelector("dl")!.getAttribute("aria-busy")).toBeNull();
    expect(container.querySelector("[data-hint]")!.textContent).toBe(loadingHint);
  });

  it("shows real values with their sample size, and marks metered spend as an estimate", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    render(<StatusPage fetchImpl={serve(BUSY)} />);
    await act(async () => {});
    expect(row("Last real call")).toBe("4 min ago");
    expect(row("Server reply time (median, 24 h)")).toBe("412 ms (n=37 turns)");
    expect(row("Spend today")).toBe("est. $0.73 (Twilio est. $0.42 · model est. $0.31) · No ceiling set");
    expect(row("Daily self-check")).toBe("Not run yet");
  });

  it("says 'turn' for a sample of one and never 0 ms for no turns", async () => {
    render(<StatusPage fetchImpl={serve({ ...BUSY, latencyP50Ms24h: 380, latencyTurns24h: 1 })} />);
    await act(async () => {});
    expect(row("Server reply time (median, 24 h)")).toBe("380 ms (n=1 turn)");
  });

  it("reads 'No real calls' when a median arrives with no turns behind it", async () => {
    render(<StatusPage fetchImpl={serve({ ...BUSY, latencyP50Ms24h: 0, latencyTurns24h: 0 })} />);
    await act(async () => {});
    expect(row("Server reply time (median, 24 h)")).toBe("No real calls in the last 24 h");
  });

  it("clamps small clock skew, and calls a time far in the future unreadable", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
    for (const [iso, want] of [[at(4 * 60_000 + 59_000), "just now"], [at(5 * 60_000 + 1_000), "Time not readable"], ["2099-01-01T00:00:00.000Z", "Time not readable"], ["garbage", "Time not readable"]] as const) {
      const { unmount } = render(<StatusPage fetchImpl={serve({ ...BUSY, lastRealCallAt: iso })} />);
      await act(async () => {});
      expect(row("Last real call")).toBe(want);
      unmount();
    }
    expect(document.body.textContent).not.toMatch(/NaN|-\d+ (min|h)/);
  });

  it("puts absence phrases in the UI voice and real values in mono (M1)", async () => {
    const { unmount } = render(<StatusPage fetchImpl={serve(EMPTY)} />);
    await act(async () => {});
    for (const t of ["Last real call", "Daily self-check", "Server reply time (median, 24 h)", "Spend today"]) expect(dd(t).classList.contains("voice-machine")).toBe(false);
    expect(dd("Version").classList.contains("voice-machine")).toBe(true);
    unmount();
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    render(<StatusPage fetchImpl={serve(BUSY)} />);
    await act(async () => {});
    for (const t of ["Last real call", "Server reply time (median, 24 h)", "Spend today"]) expect(dd(t).classList.contains("voice-machine")).toBe(true);
    expect(dd("Daily self-check").classList.contains("voice-machine")).toBe(false);
  });

  it("says what the reply time measures, in a muted hint (I3)", async () => {
    render(<StatusPage fetchImpl={serve(BUSY)} />);
    await act(async () => {});
    const hint = dd("Server reply time (median, 24 h)").querySelector("[data-hint]")!;
    expect(hint.textContent).toBe("From the caller's words reaching Covered to its first reply text; speech and network time not included.");
    expect(hint.classList.contains("voice-machine")).toBe(false);
  });

  it("is one definition list, with one h1", async () => {
    const { container } = render(<StatusPage fetchImpl={serve(EMPTY)} />);
    await act(async () => {});
    expect(container.querySelectorAll("dl")).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(container.querySelectorAll("dt")).toHaveLength(5);
  });

  it("has an error state with a retry, and retrying asks exactly once more", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response("", { status: 500 })).mockResolvedValueOnce(new Response(JSON.stringify(EMPTY)));
    render(<StatusPage fetchImpl={fetchImpl as never} />);
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain("status_unavailable");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await act(async () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Version")).toBeTruthy();
  });

  it("words the error by its cause, and keeps Try again", async () => {
    const cases: [typeof fetch, string][] = [
      [vi.fn().mockRejectedValue(new TypeError("offline")) as never, "The server didn't answer."],
      [serve({}, 503), "The server answered with an error."],
      [serve({ nope: 1 }), "The server's answer couldn't be read."],
      [vi.fn(async () => new Response("<html>", { status: 200 })) as never, "The server's answer couldn't be read."],
    ];
    for (const [f, words] of cases) {
      const { unmount } = render(<StatusPage fetchImpl={f} />);
      await act(async () => {});
      expect(screen.getByRole("alert").textContent).toContain(words);
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
      unmount();
    }
  });

  it("treats a wrong-shaped body as the error state, never as values", async () => {
    for (const bad of [{}, null, [], "ok", { ...EMPTY, version: 3 }, { ...EMPTY, spendMetered: "yes" }, { ...EMPTY, latencyP50Ms24h: "412" }, { ...EMPTY, latencyTurns24h: -1 }, { ...EMPTY, lastSelfCheck: "passed" }, { ...EMPTY, spendToday: { ...EMPTY.spendToday, totalUsd: null } }, { ...EMPTY, lastRealCallAt: 5 }]) {
      const { unmount } = render(<StatusPage fetchImpl={serve(bad)} />);
      await act(async () => {});
      expect(screen.getByRole("alert").textContent).toContain("status_unavailable");
      expect(screen.queryByText("Version")).toBeNull();
      unmount();
    }
  });

  it("does not show a late answer after unmounting", async () => {
    let release!: (r: Response) => void;
    const f = vi.fn(() => new Promise<Response>((r) => { release = r; })) as unknown as typeof fetch;
    const { unmount } = render(<StatusPage fetchImpl={f} />);
    unmount();
    await act(async () => { release(new Response(JSON.stringify(EMPTY))); });
    expect(document.body.textContent).toBe("");
  });
});
