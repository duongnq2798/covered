import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BoardState } from "@shared/board-reducer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phoneState } from "../src/tryit/phone-panel";
import { TryRunPage } from "../src/tryit/try-run-page";
import { FakeEventSource, fakeDeps } from "./fake-event-source";
import ringing from "./fixtures/tryit-ringing.json";
import offered from "./fixtures/tryit-offered.json";
import partial from "./fixtures/tryit-partial.json";
import won from "./fixtures/tryit-won.json";
import declined from "./fixtures/tryit-declined.json";
import missed from "./fixtures/tryit-missed.json";
import dropped from "./fixtures/tryit-dropped.json";
import restarted from "./fixtures/tryit-restarted.json";

const RUN = "A".repeat(22);
const KEY = "k".repeat(43);
const snapshot = (board: unknown) => ({ board, serverNow: "2026-12-12T10:00:05.000Z", canApprove: false, source: "sim" });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let fetchImpl: ReturnType<typeof vi.fn>;
beforeEach(() => { FakeEventSource.instances = []; fetchImpl = vi.fn(async (url: string) => url.endsWith("/status") ? json({ mode: "text", endedAt: null, endReason: null, messagesLeft: 20, maxMinutes: 5 }) : new Response(null, { status: 204 })); scriptFetch(fetchImpl); sessionStorage.setItem(`try:${RUN}`, KEY); });
afterEach(() => sessionStorage.clear());
/** A test's own fetch script need not answer /status: the run's text-mode status is filled in unless it does (the page waits for the status). */
const textStatus = () => json({ mode: "text", endedAt: null, endReason: null, messagesLeft: 20, maxMinutes: 5 });
function scriptFetch(f: ReturnType<typeof vi.fn>) {
  const set = f.mockImplementation.bind(f);
  f.mockImplementation = ((impl: (url: string, init?: RequestInit) => Promise<Response>) => set(async (url: string, init?: RequestInit) => {
    const r = await impl(url, init);
    return String(url).endsWith("/status") && r.status === 204 ? textStatus() : r;
  })) as typeof f.mockImplementation;
  return f;
}
/** Renders the page and waits for GET status to be read and shown: Response.json() settles on a later task than one act()
 * flushes, so under load a snapshot could land first and the panel (the buttons a test clicks) not be there yet. */
const page = async ({ statusArrives = true } = {}) => {
  const r = render(<TryRunPage runId={RUN} deps={fakeDeps()} fetchImpl={fetchImpl as unknown as typeof fetch} />);
  await act(async () => {});
  if (statusArrives) await waitFor(() => expect(screen.queryByRole("status", { name: "Loading your run" })).toBeNull());
  return r;
};
const calls = (suffix: string) => fetchImpl.mock.calls.filter(([url]) => String(url).endsWith(suffix));

describe("/try/:runId", () => {
  it("streams the run from its own URL and says text mode, never Real calls", async () => {
    await page();
    expect(FakeEventSource.latest().url).toBe(`/api/try/runs/${RUN}/stream`);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(ringing)));
    await screen.findAllByText("Text mode: no phone rang");
    expect(document.body.textContent).not.toContain("Real calls");
  });

  it("ringing: Answer posts with the write key", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(ringing)));
    expect(screen.getByText("Covered is calling")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledWith(`/api/try/runs/${RUN}/answer`, expect.objectContaining({ method: "POST", headers: expect.objectContaining({ "x-try-key": KEY }) })));
    // Picked up here: the phone shows the call at once and the reply box has focus, before the stream catches up.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Your reply" })));
  });

  it("a message sent reads the status again, so the messages left stay true", async () => {
    let left = 20;
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/status") ? json({ endedAt: null, endReason: null, messagesLeft: left, maxMinutes: 5 })
      : url.endsWith("/say") ? (left--, new Response(null, { status: 204 })) : json({ transcript: [] }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    expect(await screen.findByText(/20 messages left/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "I can only come at 9 a.m." }));
    expect(await screen.findByText(/19 messages left/)).toBeTruthy();
  });

  it("talking: a quick reply posts /say; 301 characters are refused before any request", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    fireEvent.click(screen.getByRole("button", { name: "Yes, I can take it" }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledWith(`/api/try/runs/${RUN}/say`, expect.objectContaining({ body: JSON.stringify({ text: "Yes, I can take it" }) })));
    await waitFor(() => expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true)); // the box is empty again
    fetchImpl.mockClear();
    fireEvent.change(screen.getByRole("textbox", { name: "Your reply" }), { target: { value: "x".repeat(301) } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByText("Keep it under 300 characters.")).toBeTruthy();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("talking: an empty reply cannot be sent, and the coach line shows", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "Your reply" }), { target: { value: "   " } });
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Ask where it is, or say you can only come at 9 a.m.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hang up" })).toBeTruthy();
  });

  it("a refusal from the server is said in the polite live region", async () => {
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/say")
      ? json({ error: "too_many", message: "That's the last message for this run." }, 409)
      : new Response(null, { status: 204 }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    fireEvent.click(screen.getByRole("button", { name: "No, sorry" }));
    const line = await screen.findByText("That's the last message for this run.");
    expect(line.closest("[aria-live='polite']")).toBeTruthy();
  });

  it("Hang up posts with the write key", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    fireEvent.click(screen.getByRole("button", { name: "Hang up" }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledWith(`/api/try/runs/${RUN}/hang-up`, expect.objectContaining({ method: "POST", headers: expect.objectContaining({ "x-try-key": KEY }) })));
  });

  it("missed: says Covered moved on", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(missed)));
    expect(screen.getByText("Missed call. Covered moved on to the next people.")).toBeTruthy();
  });

  it("dropped: says so, with the receipt", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(dropped)));
    expect(screen.getByText("The call dropped.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See your receipt" }).getAttribute("href")).toBe(`/r/${RUN}`);
  });

  it("a run dropped by a server restart says the call dropped, though Minh's lane only ended (spec §3.6, §4.1)", async () => {
    const lane = (restarted as unknown as BoardState).lanes.find((l) => l.firstName === "Minh")!;
    expect(lane.state).not.toBe("failed"); // the restart hangs the call up: the lane alone would say "Call ended."
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/status")
      ? json({ endedAt: "2026-12-10T10:02:01.000Z", endReason: "dropped", messagesLeft: 20, maxMinutes: 5 })
      : json({ transcript: [] }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(restarted)));
    expect(await screen.findByText("The call dropped.")).toBeTruthy();
    expect(screen.queryByText("Call ended.")).toBeNull();
    expect(screen.getByRole("link", { name: "See your receipt" }).getAttribute("href")).toBe(`/r/${RUN}`);
  });

  it("past the last message: Send and the quick replies say why and send nothing (spec §4.1)", async () => {
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/status")
      ? json({ endedAt: null, endReason: null, messagesLeft: 0, maxMinutes: 5 })
      : url.endsWith("/receipt") ? json({ transcript: [] }) : new Response(null, { status: 204 }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    await waitFor(() => expect(calls("/status").length).toBeGreaterThan(0));
    await screen.findByText(/0 messages left/);
    fireEvent.click(screen.getByRole("button", { name: "Yes, I can take it" }));
    const line = screen.getByText("That's the last message for this run.");
    expect(line.closest("[aria-live='polite']")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Your reply" }), { target: { value: "Where is it?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByText("That's the last message for this run.")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls("/say")).toHaveLength(0);
  });

  it("the chat keeps every line, though the Board keeps only the last 3", async () => {
    // Seed /receipt with 4 earlier lines, then emit the snapshot (whose Minh lane holds the last 3): 4 + new lines, no repeats.
    const lines = ["one", "two", "three", "four"].map((text, i) => ({ speaker: i % 2 ? "person" : "agent", text, at: `2026-12-12T10:00:0${i}Z` }));
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/receipt")
      ? new Response(JSON.stringify({ transcript: lines }), { status: 200 })
      : url.endsWith("/status") ? new Response(JSON.stringify({ endedAt: null, endReason: null, messagesLeft: 20, maxMinutes: 5 }), { status: 200 })
      : new Response(null, { status: 204 }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    await waitFor(() => expect(screen.getByText("one")).toBeTruthy());
    const chat = screen.getByRole("log", { name: "Your call with Covered" });
    const texts = [...chat.querySelectorAll("[data-speaker]")].map((n) => n.textContent);
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts.slice(0, 4)).toEqual(["one", "two", "three", "four"]);
    expect(texts.length).toBe(4 + (offered as unknown as BoardState).lanes.find((l) => l.firstName === "Minh")!.turns.length);
    expect([...chat.querySelectorAll("[data-speaker]")].map((n) => n.getAttribute("data-speaker")).slice(0, 2)).toEqual(["agent", "person"]);
  });

  it("the chat seeds again from the receipt when the stream reconnects, and still repeats nothing", async () => {
    const board = offered as unknown as BoardState;
    const lane = board.lanes.find((l) => l.firstName === "Minh")!;
    const seed = lane.turns.map((t) => ({ speaker: t.speaker, text: t.text, at: t.at }));
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/receipt") ? json({ transcript: seed }) : new Response(null, { status: 204 }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    await waitFor(() => expect(calls("/receipt").length).toBeGreaterThan(0));
    const before = calls("/receipt").length;
    act(() => FakeEventSource.latest().fail(0));
    act(() => FakeEventSource.latest().open());
    await waitFor(() => expect(calls("/receipt").length).toBe(before + 1));
    const texts = [...screen.getByRole("log", { name: "Your call with Covered" }).querySelectorAll("[data-speaker]")].map((n) => n.textContent);
    expect(texts).toHaveLength(lane.turns.length); // the seed and the lane hold the same lines: each shows once
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("time limit: says the run ended, with the receipt; the minutes come from the status", async () => {
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/status")
      ? new Response(JSON.stringify({ endedAt: "2026-12-12T10:05:00Z", endReason: "time_limit", messagesLeft: 12, maxMinutes: 5 }), { status: 200 })
      : new Response(JSON.stringify({ transcript: [] }), { status: 200 }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    expect(await screen.findByText("This run has ended: runs last up to 5 minutes.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See your receipt" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Your reply" })).toBeNull();
  });

  it("time limit with another setting: never a hard-coded 5", async () => {
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/status")
      ? json({ endedAt: "2026-12-12T10:05:00Z", endReason: "time_limit", messagesLeft: 12, maxMinutes: 3 })
      : json({ transcript: [] }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    expect(await screen.findByText("This run has ended: runs last up to 3 minutes.")).toBeTruthy();
  });

  it("the status is read again when Minh's lane changes", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(ringing)));
    await waitFor(() => expect(calls("/status").length).toBeGreaterThan(0));
    const before = calls("/status").length;
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    await waitFor(() => expect(calls("/status").length).toBeGreaterThan(before));
  });

  it("no write key in this tab: watch only", async () => {
    sessionStorage.clear();
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(ringing)));
    expect(screen.getByText("This run is someone else's. Start your own.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
    expect(screen.getByRole("link", { name: /Be the replacement/ }).getAttribute("href")).toBe("/try");
  });

  it("no write key, while talking: the chat can be read, but there is no text box", async () => {
    sessionStorage.clear();
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    expect(screen.getByRole("log", { name: "Your call with Covered" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("the phone and the Board are one page with exactly one h1, and the Board is drawn from the same snapshot", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(won)));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(document.body.textContent).toContain("That booking is real in this run: watch the Board.");
  });
});

describe("the tab switch below 1024 px", () => {
  beforeEach(() => { vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })); });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the phone first; arrow keys and clicks move between Your phone and See the Board, one h1 each way", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    const phoneTab = screen.getByRole("tab", { name: "Your phone" });
    const boardTab = screen.getByRole("tab", { name: "See the Board" });
    expect(phoneTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel", { name: "Your phone" })).toBeTruthy();
    expect(screen.queryByRole("tabpanel", { name: "See the Board" })).toBeNull(); // hidden
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    fireEvent.keyDown(phoneTab, { key: "ArrowRight" });
    expect(boardTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(boardTab);
    expect(screen.getByRole("tabpanel", { name: "See the Board" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    fireEvent.click(phoneTab);
    expect(phoneTab.getAttribute("aria-selected")).toBe("true");
  });
});

describe("1024 px and wider", () => {
  beforeEach(() => { vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })); });
  afterEach(() => vi.unstubAllGlobals());

  it("the phone and the Board side by side: no tabs, the Board's shift card is the one h1, the phone's heading an h2", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 2, name: "Your phone" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Shift" })).toBeTruthy();
  });
});

describe("phoneState", () => {
  const b = (x: unknown) => x as unknown as BoardState;
  const minhId = (x: unknown) => b(x).lanes.find((l) => l.firstName === "Minh")!.attemptId;
  it.each([
    ["ringing", ringing, false, "ringing"],
    ["ringing, just answered here", ringing, true, "talking"],
    ["offered", offered, false, "talking"],
    ["partial", partial, false, "talking"],
    ["won (still on the line)", won, false, "talking"],
    ["declined (still on the line)", declined, false, "talking"],
    ["missed", missed, false, "missed"],
    ["dropped", dropped, false, "dropped"],
  ])("%s", (_n, board, answered, state) => {
    expect(phoneState(b(board), minhId(board), answered as boolean)).toBe(state);
  });

  it("waiting before Minh's lane exists; ended once a talked call ends", async () => {
    const w = b(won);
    expect(phoneState(w, null, false)).toBe("waiting");
    const id = minhId(won);
    const ended = { ...w, lanes: w.lanes.map((l) => (l.attemptId === id ? { ...l, endedAt: "2026-12-10T10:03:00.000Z" } : l)) };
    expect(phoneState(ended, id, false)).toBe("ended");
  });
});

describe("/try/:runId: final review fixes", () => {
  it("the Board on a run has no Raw events link: that route belongs to the demo sandbox and would answer 404 (C1)", async () => {
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(won)));
    expect(screen.getByText("Technical details")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Raw events (JSON)" })).toBeNull();
    expect(document.querySelector("a[href^='/api/campaigns/']")).toBeNull();
  });

  it("the names come from the run's data, through the untrusted-text path; neutral words while the Board loads (C2)", async () => {
    const renamed = (board: unknown, callout: string) => {
      const x = structuredClone(board) as BoardState;
      return { ...x, callout: x.callout ? { ...x.callout, firstName: callout } : null };
    };
    const { unmount } = await page();
    // Before any snapshot: no name is guessed.
    expect(screen.getByText("Covered is calling caregivers for an open shift. You're one of them.")).toBeTruthy();
    expect(screen.getByText("You're a caregiver.")).toBeTruthy();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(renamed(offered, "Bích"))));
    const note = screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "Covered is calling caregivers for Bích's shift. You're one of them.");
    expect(note.querySelector("bdi")?.textContent).toBe("Bích");
    const who = screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "You're Minh, a caregiver.");
    expect(who.querySelector("bdi")?.textContent).toBe("Minh");
    expect(document.body.textContent).not.toContain("Lan's shift");
    unmount();
  });

  it("a watcher sees the starter's lines labelled Minh, never You, and is not told they are Minh (C3, R19)", async () => {
    sessionStorage.clear();
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/receipt")
      ? json({ transcript: [{ speaker: "agent", text: "Hi Minh.", at: "2026-12-10T10:02:10.000Z" }, { speaker: "person", text: "Hello there", at: "2026-12-10T10:02:12.000Z" }] })
      : new Response(null, { status: 204 }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    const log = await screen.findByRole("log", { name: "Your call with Covered" });
    await waitFor(() => expect(log.textContent).toContain("Hello there"));
    const labels = [...log.querySelectorAll("[data-side='person'] > span")].map((x) => x.textContent);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every((l) => l === "Minh")).toBe(true);
    expect(log.textContent).not.toMatch(/\bYou\b/);
    expect(document.body.textContent).not.toContain("You're Minh");
    expect(document.body.textContent).not.toContain("You're one of them");
  });

  it("a watcher is told nothing about who is on the call until Minh's lane exists: never before anyone was dialed (R27)", async () => {
    sessionStorage.clear();
    await page();
    expect(document.body.textContent).not.toMatch(/caregiver is on this call|is the caregiver/);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot({ ...(ringing as unknown as BoardState), lanes: [] })));
    expect(screen.getByText("Waiting for Covered to call…")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/caregiver is on this call|is the caregiver/);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(ringing)));
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "Minh is the caregiver on this call.")).toBeTruthy();
  });

  it("the person who started the run still sees You on their own lines (C3)", async () => {
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/receipt")
      ? json({ transcript: [{ speaker: "person", text: "Hello there", at: "2026-12-10T10:02:12.000Z" }] })
      : new Response(null, { status: 204 }));
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
    const log = await screen.findByRole("log", { name: "Your call with Covered" });
    await waitFor(() => expect(log.textContent).toContain("Hello there"));
    expect([...log.querySelectorAll("[data-side='person'] > span")].map((x) => x.textContent)).toEqual(["You"]);
  });

  it("missed: once the run has ended, the receipt link is there too; not before (C4)", async () => {
    let ended = false;
    fetchImpl.mockImplementation(async (url: string) => url.endsWith("/status")
      ? json({ endedAt: ended ? "2026-12-10T10:03:00.000Z" : null, endReason: ended ? "finished" : null, messagesLeft: 20, maxMinutes: 5 })
      : json({ transcript: [] }));
    const { unmount } = await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(missed)));
    await waitFor(() => expect(calls("/status").length).toBeGreaterThan(0));
    expect(screen.getByText("Missed call. Covered moved on to the next people.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "See your receipt" })).toBeNull();
    unmount();
    ended = true;
    await page();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(missed)));
    expect(await screen.findByRole("link", { name: "See your receipt" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "See your receipt" }).getAttribute("href")).toBe(`/r/${RUN}`);
    expect(screen.getByText("Missed call. Covered moved on to the next people.")).toBeTruthy();
  });

  for (const [code, error, words] of [
    [429, "rate_limited", "Too many requests. Wait a moment and try again."],
    [401, "key_required", "Only the person who started this run can speak in it."],
  ] as const) {
    it(`a ${code} ${error} on a message gets its own plain words, not "could not be reached" (C6)`, async () => {
      fetchImpl.mockImplementation(async (url: string) => url.endsWith("/say") ? json({ error, message: "x" }, code) : new Response(null, { status: 204 }));
      await page();
      act(() => FakeEventSource.latest().emit("snapshot", snapshot(offered)));
      fireEvent.click(screen.getByRole("button", { name: "No, sorry" }));
      const line = await screen.findByText(words);
      expect(line.closest("[aria-live='polite']")).toBeTruthy();
      expect(document.body.textContent).not.toContain("could not be reached");
    });
  }
});

describe("/try/:runId: a phone-mode run", () => {
  const phoneRun = (lines: unknown[] = []) => fetchImpl.mockImplementation(async (url: string) => url.endsWith("/status")
    ? json({ mode: "phone", endedAt: null, endReason: null, messagesLeft: 0, maxMinutes: 5 })
    : url.endsWith("/receipt") ? json({ transcript: lines }) : new Response(null, { status: 204 }));
  const emit = (board: unknown) => act(() => FakeEventSource.latest().emit("snapshot", snapshot(board)));

  it("says Phone mode: Covered called your phone, never the text-mode line", async () => {
    phoneRun();
    await page();
    emit(ringing);
    expect(await screen.findAllByText("Phone mode: Covered called your phone")).not.toHaveLength(0);
    expect(screen.queryByText("Text mode: no phone rang")).toBeNull();
  });

  it("has no text box, no quick replies and no Answer button, in any state", async () => {
    phoneRun();
    await page();
    for (const board of [ringing, offered]) {
      emit(board);
      await screen.findAllByText("Phone mode: Covered called your phone");
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("group", { name: "Quick replies" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
    }
  });

  it("names the call's state: calling, on the call, call ended", async () => {
    phoneRun();
    await page();
    emit(ringing);
    expect(await screen.findByText("Covered is calling your phone")).toBeTruthy();
    emit(offered);
    expect(await screen.findByText("On the call")).toBeTruthy();
    const w = won as unknown as BoardState;
    emit({ ...w, lanes: w.lanes.map((l) => (l.firstName === "Minh" ? { ...l, endedAt: "2026-12-10T10:03:00.000Z" } : l)) });
    expect(await screen.findByText("Call ended")).toBeTruthy();
  });

  it("shows the agent's and the person's turns as lines", async () => {
    phoneRun([
      { speaker: "agent", text: "Hi Minh, this is Covered calling.", at: "2026-12-12T10:00:30Z" },
      { speaker: "person", text: "Yes, I can take it.", at: "2026-12-12T10:00:38Z" },
    ]);
    await page();
    emit(offered);
    expect(await screen.findByText("Hi Minh, this is Covered calling.")).toBeTruthy();
    expect(screen.getByText("Yes, I can take it.")).toBeTruthy();
    expect(screen.getByRole("log", { name: "Your call with Covered" })).toBeTruthy();
  });

  const phoneStatus = (extra: Record<string, unknown> = {}) => (url: string) => url.endsWith("/status")
    ? json({ mode: "phone", endedAt: null, endReason: null, messagesLeft: 0, maxMinutes: 5, ...extra })
    : url.endsWith("/receipt") ? json({ transcript: [] }) : new Response(null, { status: 204 });

  it("before the status arrives, a run says neither mode and offers no text box or Answer button", async () => {
    fetchImpl.mockImplementation(() => new Promise<Response>(() => {})); // the status never answers
    await page({ statusArrives: false });
    emit(ringing);
    expect(document.body.textContent).not.toContain("Text mode");
    expect(document.body.textContent).not.toContain("Phone mode");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
  });

  it("a missed call says so, with no receipt link while the run goes on, and a link once it has ended", async () => {
    fetchImpl.mockImplementation(async (url: string) => phoneStatus()(url));
    const first = await page();
    emit(missed);
    expect(await screen.findByText("Missed call")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "See your receipt" })).toBeNull();
    first.unmount();
    fetchImpl.mockImplementation(async (url: string) => phoneStatus({ endedAt: "2026-12-12T10:02:00Z", endReason: "finished" })(url));
    await page();
    emit(missed);
    expect(await screen.findByRole("link", { name: "See your receipt" })).toBeTruthy();
  });

  it("the time limit and the spend limit are said in words, with the receipt", async () => {
    fetchImpl.mockImplementation(async (url: string) => phoneStatus({ endedAt: "2026-12-12T10:05:00Z", endReason: "time_limit" })(url));
    const first = await page();
    emit(offered);
    expect(await screen.findByText("This run has ended: runs last up to 5 minutes.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See your receipt" })).toBeTruthy();
    first.unmount();
    fetchImpl.mockImplementation(async (url: string) => phoneStatus({ endedAt: "2026-12-12T10:05:00Z", endReason: "spend_cap" })(url));
    await page();
    FakeEventSource.latest();
    emit(offered);
    expect(await screen.findByText("This run has reached its limit.")).toBeTruthy();
  });

  it("a voicemail on the judge's phone is a missed call, never On the call (final review C1)", async () => {
    fetchImpl.mockImplementation(async (url: string) => phoneStatus()(url));
    await page();
    const r = ringing as unknown as BoardState;
    const minhLane = (patch: Record<string, unknown>) => ({ ...r, lanes: r.lanes.map((l) => (l.firstName === "Minh" ? { ...l, ...patch } : l)) });
    // The verdict with no message: the lane is still up while Twilio hangs up.
    emit(minhLane({ noMessage: true }));
    expect(await screen.findByText("Missed call")).toBeTruthy();
    expect(screen.queryByText("On the call")).toBeNull();
    // Then ended as not answered.
    emit(minhLane({ noMessage: true, state: "no_answer", endedAt: "2026-12-12T10:00:40.000Z" }));
    expect(await screen.findByText("Missed call")).toBeTruthy();
    expect(screen.queryByText("Call ended")).toBeNull();
  });

  it.each([
    ["a machine verdict", { state: "machine", answeredAt: "2026-12-12T10:00:10.000Z" }],
    ["a voicemail", { state: "voicemail", answeredAt: "2026-12-12T10:00:10.000Z", endedAt: "2026-12-12T10:00:40.000Z" }],
  ])("phoneState: %s on Minh's lane is a missed call", (_n, patch) => {
    const r = ringing as unknown as BoardState;
    const board = { ...r, lanes: r.lanes.map((l) => (l.firstName === "Minh" ? { ...l, ...patch } : l)) } as BoardState;
    const id = board.lanes.find((l) => l.firstName === "Minh")!.attemptId;
    expect(phoneState(board, id, false)).toBe("missed");
  });

  it("the shift card says Minh's call is real and the others simulated, never Simulated run or Real calls (final review I3)", async () => {
    phoneRun();
    await page();
    emit(ringing);
    await screen.findAllByText("Phone mode: Covered called your phone");
    const card = screen.getByRole("region", { name: "Shift" });
    expect(card.textContent).toContain("Minh's call is real. Rosa and Grace are simulated.");
    expect(card.textContent).not.toContain("Simulated run");
    expect(document.body.textContent).not.toContain("Real calls");
  });

  it("a text run's shift card still says Simulated run", async () => {
    await page();
    emit(ringing);
    await screen.findAllByText("Text mode: no phone rang");
    const card = screen.getByRole("region", { name: "Shift" });
    expect(card.textContent).toContain("Simulated run");
    expect(card.textContent).not.toContain("Minh's call is real");
  });

  it("a call that never connected says it didn't go through; one that connected and failed says it dropped (final review M4)", async () => {
    fetchImpl.mockImplementation(async (url: string) => phoneStatus()(url));
    await page();
    const r = ringing as unknown as BoardState;
    const minhLane = (patch: Record<string, unknown>) => ({ ...r, lanes: r.lanes.map((l) => (l.firstName === "Minh" ? { ...l, ...patch } : l)) });
    emit(minhLane({ state: "failed", answeredAt: null, endedAt: "2026-12-12T10:00:02.000Z" }));
    expect(await screen.findByText("The call didn't go through")).toBeTruthy();
    expect(screen.queryByText("The call dropped")).toBeNull();
    emit(minhLane({ state: "failed", answeredAt: "2026-12-12T10:00:10.000Z", endedAt: "2026-12-12T10:01:00.000Z" }));
    expect(await screen.findByText("The call dropped")).toBeTruthy();
  });

  it("a call Twilio refused with 21216 says why, honestly, and offers calling Covered instead", async () => {
    fetchImpl.mockImplementation(async (url: string) => phoneStatus({ callError: "us_calls_blocked" })(url));
    await page();
    const r = ringing as unknown as BoardState;
    emit({ ...r, lanes: r.lanes.map((l) => (l.firstName === "Minh" ? { ...l, state: "failed", answeredAt: null, endedAt: "2026-12-12T10:00:02.000Z" } : l)) });
    expect(await screen.findByText("The call didn't go through")).toBeTruthy();
    expect(screen.getByText("Twilio refused this call (error 21216): Covered's Twilio account can't call +1 numbers. You can call Covered instead.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Call Covered instead" }).getAttribute("href")).toBe("/try");
  });

  it("a call that failed for another reason gives no such explanation", async () => {
    fetchImpl.mockImplementation(async (url: string) => phoneStatus()(url));
    await page();
    const r = ringing as unknown as BoardState;
    emit({ ...r, lanes: r.lanes.map((l) => (l.firstName === "Minh" ? { ...l, state: "failed", answeredAt: null, endedAt: "2026-12-12T10:00:02.000Z" } : l)) });
    expect(await screen.findByText("The call didn't go through")).toBeTruthy();
    expect(screen.queryByText(/21216/)).toBeNull();
  });

  it("the page keeps one h1", async () => {
    phoneRun();
    await page();
    emit(offered);
    await screen.findByText("On the call");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});
