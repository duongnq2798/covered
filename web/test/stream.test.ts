import { foldEvents, initialBoardState } from "@shared/board-reducer";
import type { StreamSnapshot } from "@shared/api";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { applyStreamMessage, INITIAL_VIEW, parseStreamMessage } from "../src/board/stream";
import { useCampaignStream } from "../src/board/use-campaign-stream";
import { demoRun } from "../src/runs/demo-run";
import { FakeEventSource, fakeDeps } from "./fake-event-source";

const events = demoRun.events;
const snap = (n: number, serverNow = "2026-12-10T10:02:05.000Z"): StreamSnapshot => ({ board: foldEvents(events.slice(0, n)), serverNow, canApprove: false, source: "sim" });

describe("applyStreamMessage", () => {
  it("starts from the snapshot and measures the clock offset against the server", () => {
    const v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(10) }, Date.parse("2026-12-10T10:02:00.000Z"));
    expect(v.status).toBe("live");
    expect(v.board).toEqual(foldEvents(events.slice(0, 10)));
    expect(v.clockOffsetMs).toBe(5_000);
    expect(v.lastLive).toBeNull();
  });

  it("applies each delta once, ignores repeats and stale ids, and ends equal to a fold of everything", () => {
    let v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(10) }, 0);
    for (const e of events.slice(10)) {
      v = applyStreamMessage(v, { kind: "delta", event: e }, 0);
      v = applyStreamMessage(v, { kind: "delta", event: e }, 0); // the poll and the listener can both deliver it
    }
    v = applyStreamMessage(v, { kind: "delta", event: events[3]! }, 0);
    expect(v.board).toEqual(foldEvents(events));
    expect(v.lastLive?.id).toBe(events.at(-1)!.id);
  });

  it("ignores a delta that arrives before any snapshot", () => {
    expect(applyStreamMessage(INITIAL_VIEW, { kind: "delta", event: events[0]! }, 0)).toEqual(INITIAL_VIEW);
  });

  it("never folds out of order: an older id is ignored even when newer ones were applied", () => {
    let v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(10) }, 0);
    v = applyStreamMessage(v, { kind: "delta", event: events[12]! }, 0);
    const after = v;
    v = applyStreamMessage(v, { kind: "delta", event: events[11]! }, 0);
    expect(v).toBe(after);
    expect(v.board!.lastEventId).toBe(events[12]!.id);
  });

  it("applies a delta whose id skips ahead: event ids are store-wide, so another campaign's events leave holes", () => {
    let v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(10) }, 0);
    const skipped = { ...events[10]!, id: events[9]!.id + 40 };
    v = applyStreamMessage(v, { kind: "delta", event: skipped }, 0);
    expect(v.board!.lastEventId).toBe(skipped.id);
    expect(v.lastLive).toEqual(skipped);
  });

  it("replaces the whole state on a fresh snapshot (a reconnect the server could not resume), even an older one", () => {
    let v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(10) }, 0);
    for (const e of events.slice(10, 14)) v = applyStreamMessage(v, { kind: "delta", event: e }, 0);
    expect(v.lastLive).not.toBeNull();
    v = applyStreamMessage({ ...v, status: "reconnecting" }, { kind: "snapshot", snapshot: snap(8, "2026-12-10T10:09:00.000Z") }, Date.parse("2026-12-10T10:08:00.000Z"));
    expect(v.status).toBe("live");
    expect(v.board).toEqual(foldEvents(events.slice(0, 8)));
    expect(v.lastLive).toBeNull();
    expect(v.clockOffsetMs).toBe(60_000);
  });
});

describe("the Snap's trigger", () => {
  const filledAt = events.findIndex((e) => e.type === "shift.filled");
  const fillId = events[filledAt]!.id;

  it("remembers a live booking across the events that follow it, and forgets it on a snapshot", () => {
    let v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(filledAt) }, 0);
    expect(v.liveFillId).toBeNull();
    v = applyStreamMessage(v, { kind: "delta", event: events[filledAt]! }, 0);
    expect(v.liveFillId).toBe(fillId);
    for (const e of events.slice(filledAt + 1)) v = applyStreamMessage(v, { kind: "delta", event: e }, 0);
    expect(v.liveFillId).toBe(fillId); // callout.update, followup.planned and the rest do not clear it
    v = applyStreamMessage(v, { kind: "snapshot", snapshot: snap(events.length) }, 0);
    expect(v.liveFillId).toBeNull();
  });

  it("is not set by a repeated booking or by a booking that is already in the snapshot", () => {
    let v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(filledAt + 1) }, 0);
    v = applyStreamMessage(v, { kind: "delta", event: events[filledAt]! }, 0);
    expect(v.liveFillId).toBeNull();
  });
});

describe("parseStreamMessage", () => {
  it("parses snapshots and deltas, and drops anything malformed", () => {
    expect(parseStreamMessage("snapshot", JSON.stringify(snap(3)))).toEqual({ kind: "snapshot", snapshot: snap(3) });
    expect(parseStreamMessage("delta", JSON.stringify(events[0]))).toEqual({ kind: "delta", event: events[0] });
    for (const [type, data] of [["delta", "{not json"], ["delta", "null"], ["delta", '{"id":"7"}'], ["snapshot", '{"board":null}'], ["other", "{}"]]) {
      expect(parseStreamMessage(type!, data!), `${type} ${data}`).toBeNull();
    }
  });

  it("drops a snapshot without a clock or an approval flag, and a delta without a time", () => {
    const ok = snap(3);
    expect(parseStreamMessage("snapshot", JSON.stringify({ ...ok, serverNow: 5 }))).toBeNull();
    expect(parseStreamMessage("snapshot", JSON.stringify({ ...ok, serverNow: "not a time" }))).toBeNull(); // would make every timer NaN
    expect(parseStreamMessage("snapshot", JSON.stringify({ board: ok.board, serverNow: ok.serverNow }))).toBeNull();
    expect(parseStreamMessage("delta", JSON.stringify({ id: 4, type: "x" }))).toBeNull();
  });
});

describe("source comes from the snapshot (spec §3.7, ruling B4)", () => {
  const withSource = (source: unknown) => JSON.stringify({ board: initialBoardState(), serverNow: "2026-12-10T10:00:00.000Z", canApprove: false, source });
  it("reads sim and live, and refuses a snapshot without a known source", () => {
    expect(parseStreamMessage("snapshot", withSource("live"))).toMatchObject({ kind: "snapshot", snapshot: { source: "live" } });
    expect(parseStreamMessage("snapshot", withSource("sim"))).toMatchObject({ snapshot: { source: "sim" } });
    expect(parseStreamMessage("snapshot", withSource("real"))).toBeNull();
    expect(parseStreamMessage("snapshot", withSource(undefined))).toBeNull();
  });
  it("puts it on the view", () => {
    const msg = parseStreamMessage("snapshot", withSource("live"))!;
    expect(applyStreamMessage(INITIAL_VIEW, msg, Date.parse("2026-12-10T10:00:00.000Z")).source).toBe("live");
    expect(INITIAL_VIEW.source).toBeNull();
  });
});

describe("useCampaignStream's base (Try it streams a run from its own URL)", () => {
  it("opens <base>/<id>/stream and, when the browser gives up, asks <base>/<id> why", async () => {
    FakeEventSource.instances = [];
    const deps = fakeDeps(404);
    const { result } = renderHook(() => useCampaignStream("RUN_1", deps, "/api/try/runs"));
    expect(FakeEventSource.latest().url).toBe("/api/try/runs/RUN_1/stream");
    act(() => FakeEventSource.latest().fail(2));
    await waitFor(() => expect(result.current.status).toBe("missing"));
    expect(deps.fetched).toEqual(["/api/try/runs/RUN_1"]);
  });

  it("defaults to the campaign stream", () => {
    FakeEventSource.instances = [];
    renderHook(() => useCampaignStream("cmp_1", fakeDeps()));
    expect(FakeEventSource.latest().url).toBe("/api/campaigns/cmp_1/stream");
  });
});
