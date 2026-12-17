import type { CampaignEvent } from "@shared/events";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadReplayRun } from "../src/replay/run-source";
import { ReplayPage } from "../src/pages/replay-page";
import { replayTimeline } from "../src/replay/timeline";
import { demoRun } from "../src/runs/demo-run";

const t = replayTimeline(demoRun.events);
const noFetch = vi.fn(async () => { throw new Error("the recorded run needs no network"); }) as unknown as typeof fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const chr = (n: number) => String.fromCharCode(n);
/** A logged run is two requests: the events (answered by `f`) and the campaign's summary, which says what the run is. */
const asFetch = (f: unknown, source: unknown = "sim") => ((url: string, ...rest: unknown[]) =>
  (url.endsWith("/events") ? (f as (...a: unknown[]) => unknown)(url, ...rest) : Promise.resolve(json({ campaignId: "cmp_x", source })))) as unknown as typeof fetch;

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function load(ui: React.ReactElement) {
  const r = render(ui);
  await act(async () => { await vi.dynamicImportSettled(); });
  return r;
}
const seekTo = (seconds: number) => fireEvent.change(screen.getByRole("slider"), { target: { value: String(seconds) } });

describe("ReplayPage", () => {
  it("replays the recorded run without a server, labelled as simulated", async () => {
    await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    expect(noFetch).not.toHaveBeenCalled();
    expect(screen.getByText(demoRun.label)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Mrs. Alvarez · Thu 8:00\u00A0a.m.–12:00\u00A0p.m.");
    expect(screen.queryByRole("heading", { name: /^Booked:/ })).toBeNull();
    seekTo(Math.ceil(t.durationMs / 1000));
    expect(screen.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeTruthy();
  });

  it("plays through the booking with the Snap, then stops at the end", async () => {
    const { container } = await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    seekTo(Math.floor(t.fillAtMs! / 1000) - 1);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => vi.advanceTimersByTime(1_100));
    expect(container.querySelector("[data-snap]")!.getAttribute("data-snap")).toBe("on");
    act(() => vi.advanceTimersByTime(t.durationMs));
    expect(container.querySelector("[data-snap]")!.getAttribute("data-snap")).toBe("off");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("never plays the Snap while scrubbing or paused, even inside the second after the booking", async () => {
    const { container } = await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    const snap = () => container.querySelector("[data-snap]")!.getAttribute("data-snap");
    const fillSecond = Math.floor(t.fillAtMs! / 1000);
    seekTo(fillSecond); // paused, right on the booking
    expect(snap()).toBe("off");
    seekTo(fillSecond - 1);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => vi.advanceTimersByTime(200));
    seekTo(fillSecond); // scrubbing while playing pauses it
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(snap()).toBe("off");
  });

  it("leaves the footer out while the log loads, so the Board that arrives never pushes it (Lighthouse CLS 0)", async () => {
    let answer!: (r: Response) => void;
    const pending = vi.fn(() => new Promise<Response>((r) => { answer = r; }));
    const { container } = render(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(pending)} />);
    expect(screen.getByRole("status", { name: "Loading the replay" })).toBeTruthy();
    expect(container.querySelector("footer")).toBeNull();
    await act(async () => { answer(json({ campaignId: "cmp_x", events: demoRun.events })); });
    expect(screen.getByRole("slider")).toBeTruthy();
    expect(container.querySelector("footer")).not.toBeNull();
  });

  it("shows neither a hold control nor a connection badge, and one h1 only", async () => {
    const { container } = await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    for (let s = 0; s <= Math.ceil(t.durationMs / 1000); s++) {
      seekTo(s);
      const buttons = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
      expect(buttons.filter((n) => /confirm|approve|hold/i.test(n ?? ""))).toEqual([]);
    }
    expect(container.textContent).not.toMatch(/Updating live|Reconnecting|Closed/);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("cannot approve from a replay, even while the log shows a booking waiting for approval", async () => {
    const filled = demoRun.events.findIndex((e) => e.type === "shift.filled");
    const f = demoRun.events[filled]! as Extract<CampaignEvent, { type: "shift.filled" }>;
    const pending = { id: 0, sandboxId: f.sandboxId, campaignId: f.campaignId, at: "2026-12-10T10:02:17.000Z", type: "campaign.pending_approval", attemptId: f.attemptId, caregiverId: f.caregiverId, firstName: f.firstName, holdUntil: "2026-12-10T10:10:00.000Z", onTimeout: "keep_waiting" } as CampaignEvent;
    // In time order: a replay folds the id-ordered prefix up to the first event after the cut (C10).
    const at = demoRun.events.findIndex((e) => e.at > pending.at);
    const log = [...demoRun.events.slice(0, at), pending, ...demoRun.events.slice(at)].map((e, i) => ({ ...e, id: i + 1 }));
    const fetchImpl = vi.fn(async () => json({ campaignId: "cmp_x", events: log }));
    const { container } = await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(fetchImpl)} />);
    seekTo(17);
    expect(container.querySelector("[data-status]")!.getAttribute("data-status")).toBe("PENDING_APPROVAL");
    expect(screen.queryByRole("button", { name: /confirm|approve|hold/i })).toBeNull();
    fireEvent.keyDown(document.body, { key: "Enter" });
    fireEvent.click(container.querySelector("main")!);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith("/api/campaigns/cmp_x/events");
  });

  it("does not re-announce every second: its status line changes only with the campaign's status", async () => {
    await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    const region = () => document.querySelector("[role='status'][aria-live]")!.textContent;
    const seen = new Set<string | null>();
    for (let s = 0; s <= 15; s++) { seekTo(s); seen.add(region()); }
    expect(seen.size).toBe(1);
    expect(document.querySelectorAll("[aria-live]").length).toBe(1);
  });

  it("replays a campaign from the server's event log", async () => {
    const fetchImpl = vi.fn(async () => json({ campaignId: "cmp_x", events: demoRun.events }));
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(fetchImpl)} />);
    expect(fetchImpl).toHaveBeenCalledWith("/api/campaigns/cmp_x/events");
    expect(document.querySelector(".run-label")!.textContent).toBe("Simulated run");
    expect(screen.getByRole("slider")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\blive\b/i);
  });

  it("has designed states for an unknown campaign and a failed load", async () => {
    const missing = vi.fn(async () => new Response("{}", { status: 404 }));
    const { unmount } = await load(<ReplayPage campaignId="cmp_nope" fetchImpl={asFetch(missing)} />);
    expect(screen.getByRole("heading", { name: "We can't find this call-out" })).toBeTruthy();
    unmount();
    const broken = vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(json({ campaignId: "cmp_x", events: demoRun.events }));
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(broken)} />);
    expect(screen.getByRole("alert").textContent).toContain("events_unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await act(async () => {});
    expect(screen.getByRole("slider")).toBeTruthy();
  });

  it.each([
    ["not an object", "oops"],
    ["null", null],
    ["no events", { campaignId: "cmp_x" }],
    ["events is not a list", { events: { 0: 1 } }],
    ["an event that is not an object", { events: [7] }],
    ["an event with a fractional id", { events: [{ id: 1.5, type: "campaign.created", at: "2026-12-10T10:00:00Z" }] }],
    ["an event with no type", { events: [{ id: 1, at: "2026-12-10T10:00:00Z" }] }],
    ["an event with a numeric time", { events: [{ id: 1, type: "campaign.created", at: 5 }] }],
    ["an event whose time cannot be read", { events: [{ id: 1, type: "campaign.created", at: "yesterday-ish" }] }],
  ])("shows the unusable-log error for a body without a valid event list: %s", async (_name, body) => {
    const fetchImpl = vi.fn(async () => json(body));
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(fetchImpl)} />);
    expect(screen.getByRole("alert").textContent).toContain("This event log can't be replayed.");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("refuses a log that spans more than 48 hours, or starts before 2020, with copy about its times (ruling M2)", async () => {
    const long = [{ ...demoRun.events[0]! }, { ...demoRun.events[1]!, at: "2026-12-13T10:02:00.000Z" }];
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => json({ events: long })))} />);
    expect(screen.getByRole("alert").textContent).toContain("times aren't usable for a replay");
    cleanup();
    const old = demoRun.events.map((e) => ({ ...e, at: "2019-12-31T23:59:59.000Z" }));
    await load(<ReplayPage campaignId="cmp_y" fetchImpl={asFetch(vi.fn(async () => json({ events: old })))} />);
    expect(screen.getByRole("alert").textContent).toContain("times aren't usable for a replay");
  });

  it("words the error by its cause: network, server, unusable (ruling M8)", async () => {
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn().mockRejectedValue(new TypeError("offline")))} />);
    expect(screen.getByRole("alert").textContent).toContain("The event log didn't arrive. Check your connection, then try again.");
    cleanup();
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => new Response("x", { status: 503 })))} />);
    expect(screen.getByRole("alert").textContent).toContain("The server hit an error reading this log. Try again.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    cleanup();
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => json({ events: "nope" })))} />);
    expect(screen.getByRole("alert").textContent).toContain("This event log can't be replayed.");
  });

  describe("hostile logs never blank the page (ruling I1)", () => {
    const keepsTheFrame = (container: HTMLElement) => {
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(container.textContent).toContain("Every step here is written down");
      expect(document.getElementById("main")).not.toBeNull();
    };
    const created = (e: CampaignEvent, patch: Record<string, unknown>) => ({ ...e, ...patch }) as CampaignEvent;

    it("a 130k-event body (refused before the slow reducer ever sees it)", async () => {
      const big = Array.from({ length: 130_000 }, (_, i) => ({ ...demoRun.events[0]!, id: i + 1, at: demoRun.events[0]!.at }));
      const { container } = await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => json({ events: big })))} />);
      keepsTheFrame(container);
      expect(screen.getByRole("alert").textContent).toContain("This event log can't be replayed.");
    });

    it("an unknown time zone", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const log = demoRun.events.map((e) => (e.type === "campaign.created" ? created(e, { tz: "Mars/Olympus" }) : e));
      const { container } = await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => json({ events: log })))} />);
      keepsTheFrame(container);
      expect(screen.getByRole("alert")).toBeTruthy();
    });

    it("a campaign.created with no shift", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const log = demoRun.events.map((e) => { if (e.type !== "campaign.created") return e; const { shift: _s, ...rest } = e; return rest as unknown as CampaignEvent; });
      const { container } = await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => json({ events: log })))} />);
      keepsTheFrame(container);
      expect(screen.getByRole("alert")).toBeTruthy();
    });
  });

  it("plays the Snap only when playback crosses the booking, not when Play is pressed inside its window (ruling M7)", async () => {
    const { container } = await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    const snap = () => container.querySelector("[data-snap]")!.getAttribute("data-snap");
    seekTo(Math.floor(t.fillAtMs! / 1000));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => vi.advanceTimersByTime(300));
    expect(snap()).toBe("off");
  });

  it("reads the replayed instant, ignoring a device clock years off, after a forced re-render (ruling M9)", async () => {
    await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    seekTo(10);
    const timeOpen = () => document.querySelector("p[data-status] time")!.textContent;
    const clock = () => document.querySelector("[data-clock]")!.textContent;
    expect(timeOpen()).toBe("0:10");
    const at10 = clock();
    act(() => { vi.setSystemTime(new Date("2033-06-01T12:00:00Z")); });
    seekTo(11); // forces a re-render with the device clock seven years away
    expect(timeOpen()).toBe("0:11");
    expect(clock()).not.toBe(at10);
    expect(at10).toBe("5:02:10" + chr(160) + "a.m.");
    expect(clock()).toBe("5:02:11" + chr(160) + "a.m."); // 10:02:11Z in America/New_York, whatever the device says
  });

  it("answers a body that is not JSON with the error state", async () => {
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => new Response("<html>", { status: 200 })))} />);
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("shows a designed note, not a slider, when the log has no length to scrub", async () => {
    const one = demoRun.events.slice(0, 1);
    const { container } = await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => json({ campaignId: "cmp_x", events: one })))} />);
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByRole("button", { name: /^(Play|Pause)$/ })).toBeNull();
    expect(screen.getByText(/nothing to scrub/i)).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });
});

describe("what a logged run is, and who is looking", () => {
  const eventsBody = { campaignId: "cmp_1", events: demoRun.events };
  const routeFetch = (map: Record<string, unknown>) => vi.fn(async (url: string) => new Response(JSON.stringify(map[url]), { status: map[url] ? 200 : 404 })) as unknown as typeof fetch;
  const status = (code: number) => vi.fn(async () => new Response("{}", { status: code })) as unknown as typeof fetch;

  it("a logged run takes its label from the campaign summary", async () => {
    const fetchImpl = routeFetch({ "/api/campaigns/cmp_1/events": eventsBody, "/api/campaigns/cmp_1": { campaignId: "cmp_1", source: "live" } });
    expect(await loadReplayRun("cmp_1", fetchImpl)).toMatchObject({ kind: "ready", run: { source: "live", label: "Real calls" } });
    const sim = routeFetch({ "/api/campaigns/cmp_1/events": eventsBody, "/api/campaigns/cmp_1": { campaignId: "cmp_1", source: "sim" } });
    expect(await loadReplayRun("cmp_1", sim)).toMatchObject({ kind: "ready", run: { source: "sim", label: "Simulated run" } });
  });
  it("refuses a summary that does not say what the run is, rather than guessing", async () => {
    const fetchImpl = routeFetch({ "/api/campaigns/cmp_1/events": eventsBody, "/api/campaigns/cmp_1": { campaignId: "cmp_1" } });
    expect(await loadReplayRun("cmp_1", fetchImpl)).toEqual({ kind: "error", cause: "unusable" });
  });
  it("401 is signed_out and 403 is forbidden", async () => {
    expect(await loadReplayRun("cmp_1", status(401))).toEqual({ kind: "signed_out" });
    expect(await loadReplayRun("cmp_1", status(403))).toEqual({ kind: "forbidden" });
  });
  it("the page shows the signed-out frame with a way back here, or a plain not-yours", async () => {
    await load(<ReplayPage campaignId="cmp_1" fetchImpl={status(401)} />);
    expect(screen.getByRole("heading", { level: 1, name: "Sign in to see this replay" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in with your passkey" }).getAttribute("href")).toBe("/sign-in?next=%2Fcampaigns%2Fcmp_1%2Freplay");
    cleanup();
    await load(<ReplayPage campaignId="cmp_1" fetchImpl={status(403)} />);
    expect(screen.getByRole("heading", { level: 1, name: "This replay belongs to another agency" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in with your passkey" })).toBeNull();
  });
  it("the Board of a real-calls log says Real calls, never Simulated run", async () => {
    const { container } = await load(<ReplayPage campaignId="cmp_x" fetchImpl={asFetch(vi.fn(async () => json({ events: demoRun.events })), "live")} />);
    expect([...container.querySelectorAll("[data-source]")].map((e) => e.textContent)).toEqual(["Real calls"]);
    expect(document.title).toBe("Replay · Real calls · Covered");
  });
});
