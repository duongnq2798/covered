import type { StreamSnapshot } from "@shared/api";
import { foldEvents } from "@shared/board-reducer";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { statusSentence } from "../src/board/board-view";
import { railItems } from "../src/board/timeline";
import { useCampaignStream } from "../src/board/use-campaign-stream";
import { BoardPage } from "../src/pages/board-page";
import { demoRun } from "../src/runs/demo-run";
import { FakeEventSource, fakeDeps } from "./fake-event-source";

const events = demoRun.events;
const filledAt = events.findIndex((e) => e.type === "shift.filled");
const opened = Date.parse(foldEvents(events).openedAt!);
const snapshot = (n: number, serverNowMs = opened + 38_000): StreamSnapshot => ({ board: foldEvents(events.slice(0, n)), serverNow: new Date(serverNowMs).toISOString(), canApprove: false, source: "sim" });

/**
 * A status word that changed while someone watched carries its crossfade layers (CrossfadeWord: the arriving word is
 * marked "changed", the leaving one stays until its fade ends, which jsdom never fires). Those are motion markers, not
 * content: with them folded away, a live Board and a reloaded one must be the same markup.
 */
const settled = (html: string) => html.replace(/<span[^>]*data-state="leaving"[^>]*>[^<]*<\/span>/g, "").replaceAll('data-state="changed"', 'data-state="first"');

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.useFakeTimers({ now: new Date("2031-01-01T00:00:00Z") }); // the device clock is years off: the Board must not care
});
afterEach(() => { vi.useRealTimers(); delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate; vi.restoreAllMocks(); });

describe("BoardPage", () => {
  it("shows a skeleton, then the Board from the snapshot, then each delta", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    expect(FakeEventSource.latest().url).toBe("/api/campaigns/cmp_demo_run/stream");
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
    expect(container.querySelector("footer")).toBeNull(); // the Board that arrives must not push a footer down (CLS 0)
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(filledAt - 3)));
    expect(container.querySelector("footer")).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^Mrs\. Alvarez · \w{3} 8:00\u00A0a\.m\.–12:00\u00A0p\.m\.$/); // the shift card adds the weekday; clockTime puts a no-break space before a.m./p.m.
    expect(container.querySelector("[data-status]")!.getAttribute("data-status")).not.toBe("FILLED");
    act(() => { for (const e of events.slice(filledAt - 3)) FakeEventSource.latest().emit("delta", e); });
    expect(screen.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeTruthy();
    expect(document.querySelector("p[data-frozen='true'] span")!.textContent).toBe("Covered in");
  });

  it("measures time with the server's clock, not the device's", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    expect(document.querySelector("[data-status] time, p[data-frozen] time")!.textContent).toBe("0:38");
    act(() => vi.advanceTimersByTime(2_000));
    expect(document.querySelector("p[data-frozen] time")!.textContent).toBe("0:40");
  });

  it.each([-10 * 60_000, 10 * 60_000])("shows the server's time open with the device clock %i ms off", (skew) => {
    const serverNow = opened + 38_000;
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    vi.setSystemTime(new Date(serverNow + skew));
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12, serverNow)));
    const open = () => document.querySelector("p[data-status] time")!.textContent;
    expect(open()).toBe("0:38");
    // The rail's "… seconds ago" reads the same corrected clock.
    const countdown = () => container.querySelector("ol[aria-label='Events in order'] time")?.textContent;
    const before = countdown();
    act(() => vi.advanceTimersByTime(3_000));
    expect(open()).toBe("0:41");
    expect(countdown()).not.toBe(before);
    // A reconnect snapshot re-measures the offset, so a device clock that moved in between does not matter.
    vi.setSystemTime(new Date(serverNow + 3_000 - skew));
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12, serverNow + 3_000)));
    expect(open()).toBe("0:41");
  });

  it("draws the same Board after a reload as it drew live", () => {
    const live = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(5, opened + 60_000)));
    act(() => { for (const e of events.slice(5)) FakeEventSource.latest().emit("delta", e); });
    act(() => vi.advanceTimersByTime(1_200)); // let the Snap finish
    const reloaded = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length, opened + 61_200)));
    expect(settled(reloaded.container.innerHTML)).toBe(settled(live.container.innerHTML));
  });

  it("plays the Snap once for a live booking, and never for a Board that loads already covered", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(filledAt)));
    const board = () => container.querySelector("[data-snap]")!;
    expect(board().getAttribute("data-snap")).toBe("off");
    act(() => FakeEventSource.latest().emit("delta", events[filledAt]));
    expect(board().getAttribute("data-snap")).toBe("on");
    expect(container.querySelector("li[data-key][data-state='covered']")).not.toBeNull();
    expect(container.querySelectorAll("li[data-key][data-state='settled']")).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1_199));
    expect(board().getAttribute("data-snap")).toBe("on");
    act(() => vi.advanceTimersByTime(1));
    expect(board().getAttribute("data-snap")).toBe("off");
    act(() => { for (const e of events.slice(filledAt + 1)) FakeEventSource.latest().emit("delta", e); });
    expect(board().getAttribute("data-snap")).toBe("off");

    const animate = vi.fn();
    (HTMLElement.prototype as unknown as { animate: typeof animate }).animate = animate;
    const covered = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length)));
    expect(covered.container.querySelector("[data-snap]")!.getAttribute("data-snap")).toBe("off");
    expect(within(covered.container).getByText((_, el) => el?.tagName === "P" && el.textContent === "Covered by Minh")).toBeTruthy();
    expect(within(covered.container.querySelector("section[aria-labelledby='people-heading']") as HTMLElement).getAllByRole("listitem")[0]!.textContent).toContain("Minh");
    expect(animate).not.toHaveBeenCalled(); // a Board opened after the fact never plays the moment (Review Focus 4)
  });

  it("the winner's row really slides at the receipt: the order changes with the fill, the snap turns on a render later", () => {
    const animate = vi.fn(() => ({ cancel: vi.fn() }));
    (HTMLElement.prototype as unknown as { animate: typeof animate }).animate = animate;
    // Every row's top is its place in the list, so a reorder is a real move.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { top: this.dataset.key ? [...this.parentElement!.children].indexOf(this) * 80 : 0 } as DOMRect;
    });
    // In the demo the winner is already ranked first, so nothing would move: rank Grace ahead of Minh to give the fill a real reorder.
    const dial = (name: string) => events.find((e) => e.type === "attempt.dialing" && e.firstName === name) as Extract<typeof events[number], { type: "attempt.dialing" }>;
    const [minh, grace] = [dial("Minh"), dial("Grace")];
    const swapped = events.map((e) => e === minh ? { ...e, wave: grace.wave, rank: grace.rank } : e === grace ? { ...e, wave: minh.wave, rank: minh.rank } : e);
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", { ...snapshot(filledAt), board: foldEvents(swapped.slice(0, filledAt)) }));
    const names = () => within(screen.getByRole("region", { name: "Who Covered called" })).getAllByRole("listitem").map((li) => li.querySelector("strong")!.textContent);
    expect(names()[0]).toBe("Grace");
    expect(animate).not.toHaveBeenCalled();
    act(() => FakeEventSource.latest().emit("delta", swapped[filledAt]));
    expect(names()[0]).toBe("Minh");
    expect(animate).toHaveBeenCalled();
    const frames = (animate.mock.calls as unknown as [{ transform: string }[]][]).map(([f]) => f[0]!.transform);
    expect(frames.some((t) => /^translateY\(\d+px\)$/.test(t) && t !== "translateY(0px)")).toBe(true);
  });

  it("announces status changes politely, in exactly one live region", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length)));
    const region = document.querySelector("[aria-live='polite']")!;
    expect(region.textContent).toBe("Covered. Minh is booked for Mrs. Alvarez.");
    // The caller ticker, timers and the connection badge are not announced: one region, so a screen reader is not flooded.
    expect(container.querySelectorAll("[aria-live], [role='status'], [role='alert'], [role='log']")).toHaveLength(1);
    expect(statusSentence(foldEvents(events.slice(0, 1)))).toBe("Starting.");
  });

  it("keeps the Board and says so while the browser reconnects", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    act(() => FakeEventSource.latest().fail(0));
    expect(screen.getByText("Reconnecting")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    act(() => FakeEventSource.latest().emit("delta", events[12]));
    expect(screen.queryByText("Reconnecting")).toBeNull();
    expect(screen.getByText("Updating live")).toBeTruthy();
  });

  it("is live again as soon as the browser reconnects, even when nothing new was said", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    act(() => FakeEventSource.latest().fail(0));
    expect(screen.getByText("Reconnecting")).toBeTruthy();
    act(() => FakeEventSource.latest().open());
    expect(screen.getByText("Updating live")).toBeTruthy();
  });

  it("keeps the Board when the server ends the stream, and a fresh snapshot after the reconnect replaces it", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    act(() => FakeEventSource.latest().fail(0)); // the server ended the stream; EventSource retries by itself
    expect(FakeEventSource.instances).toHaveLength(1);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(filledAt)));
    expect(screen.getByText("Updating live")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Booked:/ })).toBeNull();
    act(() => FakeEventSource.latest().fail(0));
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length)));
    expect(screen.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeTruthy();
  });

  it("ignores a repeated delta and a delta older than the Board", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    act(() => { FakeEventSource.latest().emit("delta", events[12]); FakeEventSource.latest().emit("delta", events[12]); });
    const once = container.innerHTML;
    act(() => { FakeEventSource.latest().emit("delta", events[12]); FakeEventSource.latest().emit("delta", events[4]); });
    expect(container.innerHTML).toBe(once);
    // Rosa's "Sorry, I can't…" (id 12) is a quote card on the rail by then: cards are rows too.
    expect(container.querySelectorAll("ol[aria-label='Events in order'] li")).toHaveLength(railItems(foldEvents(events.slice(0, 13))).length);
  });

  it("shows a designed empty state for an unknown campaign", async () => {
    const deps = fakeDeps(404);
    render(<BoardPage campaignId="cmp_nope" deps={deps} />);
    await act(async () => FakeEventSource.latest().fail(2));
    expect(deps.fetched).toEqual(["/api/campaigns/cmp_nope"]);
    expect(screen.getByRole("heading", { name: "We can't find this call-out" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Watch the simulated run/ }).getAttribute("href")).toBe("/campaigns/cmp_demo_run/replay");
  });

  it("never keeps drawing a campaign once the server says it does not exist", async () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps(404)} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^Mrs\. Alvarez · \w{3} 8:00\u00A0a\.m\.–12:00\u00A0p\.m\.$/);
    await act(async () => FakeEventSource.latest().fail(2));
    expect(screen.getByRole("heading", { name: "We can't find this call-out" })).toBeTruthy();
    expect(screen.queryByText(/Alvarez/)).toBeNull();
  });

  it("shows an error with a retry that opens a new stream", async () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps(500)} />);
    await act(async () => FakeEventSource.latest().fail(2));
    expect(screen.getByRole("alert").textContent).toContain("stream_closed");
    const first = FakeEventSource.latest();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(first.readyState).toBe(2);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
  });

  it("shows an error when even the existence check cannot be made", async () => {
    const deps = { ...fakeDeps(), fetch: (async () => { throw new TypeError("offline"); }) as typeof fetch };
    render(<BoardPage campaignId="cmp_demo_run" deps={deps} />);
    await act(async () => FakeEventSource.latest().fail(2));
    expect(screen.getByRole("alert").textContent).toContain("stream_closed");
  });

  it("ignores hostile or malformed stream data", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", "<script>"));
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
  });

  it("starts clean for another campaign: the old Board never shows under the new id", () => {
    const deps = fakeDeps();
    const { rerender } = render(<BoardPage campaignId="cmp_demo_run" deps={deps} />);
    const first = FakeEventSource.latest();
    act(() => first.emit("snapshot", snapshot(12)));
    rerender(<BoardPage campaignId="cmp_other" deps={deps} />);
    expect(first.readyState).toBe(2);
    expect(FakeEventSource.latest().url).toBe("/api/campaigns/cmp_other/stream");
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
    expect(screen.queryByText(/Alvarez/)).toBeNull();
  });

  it("closes the stream on unmount and leaves no timers behind", () => {
    const { unmount } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    const source = FakeEventSource.latest();
    act(() => source.emit("snapshot", snapshot(filledAt)));
    act(() => source.emit("delta", events[filledAt])); // starts the Snap timer as well as the clock tick
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(source.readyState).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not update after unmount when the existence check answers late", async () => {
    let answer!: (r: Response) => void;
    const deps = { ...fakeDeps(), fetch: (() => new Promise<Response>((r) => { answer = r; })) as typeof fetch };
    const { unmount } = render(<BoardPage campaignId="cmp_demo_run" deps={deps} />);
    act(() => FakeEventSource.latest().fail(2));
    unmount();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => answer(new Response("{}", { status: 404 })));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("the Snap in the real flow", () => {
  const board = (c: HTMLElement) => c.querySelector("[data-snap]")!.getAttribute("data-snap");

  it("turns on and then off when the booking and the events that follow it arrive in one go", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(filledAt)));
    act(() => FakeEventSource.latest().emitBatch(events.slice(filledAt).map((e) => ["delta", e] as const)));
    expect(board(container)).toBe("on");
    act(() => vi.advanceTimersByTime(1_199));
    expect(board(container)).toBe("on");
    act(() => vi.advanceTimersByTime(1));
    expect(board(container)).toBe("off");
  });

  it("turns off after 1.2 s when the next delta lands in a later render", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(filledAt)));
    act(() => FakeEventSource.latest().emit("delta", events[filledAt]));
    expect(board(container)).toBe("on");
    act(() => vi.advanceTimersByTime(300));
    for (const e of events.slice(filledAt + 1, filledAt + 4)) act(() => FakeEventSource.latest().emit("delta", e));
    expect(board(container)).toBe("on");
    act(() => vi.advanceTimersByTime(900));
    expect(board(container)).toBe("off");
  });

  it("paints the booking with the Snap already on, never a covered frame without it", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(filledAt)));
    const frames: (string | null)[] = [];
    const watch = new MutationObserver(() => { if (container.querySelector("li[data-key][data-state='covered']")) frames.push(board(container)); });
    watch.observe(container, { subtree: true, childList: true, attributes: true });
    act(() => FakeEventSource.latest().emit("delta", events[filledAt]));
    watch.disconnect();
    expect(board(container)).toBe("on");
    expect(frames.every((f) => f === "on")).toBe(true);
  });

  it("draws the same Board as a reload once the Snap is over, however the deltas were delivered", () => {
    const live = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(5, opened + 60_000)));
    for (const e of events.slice(5)) act(() => FakeEventSource.latest().emit("delta", e));
    expect(board(live.container)).toBe("on");
    act(() => vi.advanceTimersByTime(1_200));
    const reloaded = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length, opened + 61_200)));
    expect(settled(reloaded.container.innerHTML)).toBe(settled(live.container.innerHTML));
  });
});

describe("what the page says about itself", () => {
  it("labels a simulated board as a simulated run and never claims a bare Live", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    const hero = () => within(screen.getByRole("region", { name: "Shift" }));
    expect(hero().getByText("Simulated run")).toBeTruthy();
    expect(screen.getByText("Updating live")).toBeTruthy();
    expect(container.textContent).not.toMatch(/(^|[^A-Za-z])Live([^A-Za-z]|$)/);
    act(() => FakeEventSource.latest().fail(0));
    expect(screen.getByText("Reconnecting")).toBeTruthy();
    expect(hero().getByText("Simulated run")).toBeTruthy();
  });

  it("has a page heading on the loading, error and unreachable pages too", async () => {
    const first = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps(500)} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await act(async () => FakeEventSource.latest().fail(2));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    first.unmount();
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("says it is still trying when the server cannot be reached on first load, and keeps trying", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().fail(0));
    act(() => vi.advanceTimersByTime(9_999));
    expect(screen.queryByText(/Still trying to reach Covered/)).toBeNull();
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("heading", { level: 1, name: /Still trying to reach Covered/ })).toBeTruthy();
    expect(document.querySelector("footer")).toBeNull(); // still waiting for the Board: it must not push a footer down
    expect(FakeEventSource.instances).toHaveLength(1); // the browser's own retry continues; nothing is torn down
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    expect(screen.queryByText(/Still trying to reach Covered/)).toBeNull();
    expect(screen.getByText("Updating live")).toBeTruthy();
    expect(document.querySelector("footer")).not.toBeNull();
  });
});

describe("reconnecting and switching", () => {
  it("resumes with deltas only and keeps the server's clock (the offset is unchanged)", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    const es = FakeEventSource.latest();
    act(() => es.emit("snapshot", snapshot(12)));
    expect(es.lastEventId).toBe(String(events[11]!.id));
    act(() => es.fail(0));
    act(() => vi.advanceTimersByTime(4_000));
    act(() => es.emit("delta", events[12])); // the browser sent Last-Event-ID, the server replied with deltas only
    expect(es.lastEventId).toBe(String(events[12]!.id));
    expect(screen.getByText("Updating live")).toBeTruthy();
    expect(document.querySelector("p[data-status] time")!.textContent).toBe("0:42");
  });

  it("never renders the old Board for even one commit under a new campaign id", () => {
    const seen: (unknown)[] = [];
    const deps = fakeDeps();
    const { result, rerender } = renderHook(({ id }) => { const v = useCampaignStream(id, deps); seen.push(v.board); return v; }, { initialProps: { id: "cmp_a" } });
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    const old = result.current.board;
    expect(old).not.toBeNull();
    seen.length = 0;
    rerender({ id: "cmp_b" });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((b) => b === null)).toBe(true);
  });
});

describe("what the data is, and who is looking", () => {
  const closeWith = async (status: number, id = "cmp_1") => {
    const r = render(<BoardPage campaignId={id} deps={fakeDeps(status)} />);
    act(() => FakeEventSource.latest().fail(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    return r;
  };

  it("a stream refused for sign-in shows a sign-in page, not an error (Review Focus 5)", async () => {
    await closeWith(401);
    expect(screen.getByRole("heading", { level: 1, name: "Sign in to see this Board" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in with your passkey" }).getAttribute("href")).toBe("/sign-in?next=%2Fboard%2Fcmp_1");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("signed out, the Board is a faint empty frame behind one card: one sentence, one action, whom to ask (spec §3.5 gallery, §3.6)", async () => {
    const { container } = await closeWith(401);
    const ghost = container.querySelector("[data-ghost]")!;
    expect(ghost.getAttribute("aria-hidden")).toBe("true");
    expect(ghost.textContent).toBe(""); // shapes only: no names, no calls, nothing to read
    expect(ghost.querySelectorAll("[data-ghost-row]")).toHaveLength(3);
    const card = screen.getByRole("heading", { level: 1 }).closest("[data-card]")!;
    expect(card.querySelectorAll("a, button")).toHaveLength(1);
    expect(card.textContent).toContain("ask your agency owner for an invite");
    const css = readFileSync(join(__dirname, "..", "src", "board", "board.module.css"), "utf8");
    expect(css).toMatch(/\.ghost\s*\{[^}]*opacity:\s*0?\.\d+/);
  });

  it("a session for another agency is told plainly it is not theirs, with no sign-in prompt", async () => {
    await closeWith(403);
    expect(screen.getByRole("heading", { level: 1, name: "This Board belongs to another agency" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in with your passkey" })).toBeNull();
  });

  it.each([["sim", "Simulated run"], ["live", "Real calls"]] as const)("labels the Board from the snapshot: %s", (source, shown) => {
    const { container } = render(<BoardPage campaignId="cmp_1" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", { ...snapshot(filledAt), source }));
    const tags = [...container.querySelectorAll("[data-source]")];
    expect(tags.map((e) => e.textContent)).toEqual([shown]);
  });
});
