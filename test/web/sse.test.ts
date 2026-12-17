import type { FastifyRequest } from "fastify";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EventStore } from "../../src/coordination/events.js";
import type { StreamSnapshot } from "../../src/shared/api.js";
import { foldEvents } from "../../src/shared/board-reducer.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { StaffStore } from "../../src/staff/store.js";
import { newUserHandle } from "../../src/staff/tokens.js";
import { PasskeyStaffAuth, SESSION_COOKIE } from "../../src/web/passkey-auth.js";
import { parseLastEventId, sseMessage } from "../../src/web/sse.js";
import { demoStory } from "../shared/story.js";
import { addStory, rig } from "./rig.js";
import { openStream } from "./sse-client.js";

const NOW = new Date("2026-12-10T10:03:00Z");
const closers: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const c of closers.splice(0).reverse()) await c(); vi.restoreAllMocks(); });

async function live(o: { pollMs?: number; heartbeatMs?: number; maxBufferBytes?: number } = {}) {
  const r = await rig({ now: () => NOW, streamTiming: o });
  const stored = addStory(r.events, demoStory().events);
  await r.app.listen({ port: 0, host: "127.0.0.1" });
  closers.push(() => r.app.close());
  const base = `http://127.0.0.1:${(r.app.server.address() as AddressInfo).port}`;
  const stream = async (id = "cmp_1", headers: Record<string, string> = {}) => {
    const s = await openStream(`${base}/api/campaigns/${id}/stream`, headers);
    closers.push(() => s.close());
    return s;
  };
  return { ...r, stored, base, stream };
}

const update = (text: string, campaignId = "cmp_1") =>
  ({ sandboxId: "demo", campaignId, at: "2026-12-10T10:02:50.000Z", type: "callout.update", text }) as const;

describe("sseMessage and parseLastEventId", () => {
  it("frames one message per event", () => {
    expect(sseMessage({ event: "delta", id: 7, data: { a: 1 } })).toBe('id: 7\nevent: delta\ndata: {"a":1}\n\n');
  });

  it("accepts only whole non-negative numbers, from the header first", () => {
    expect(parseLastEventId("12", undefined)).toBe(12);
    expect(parseLastEventId(undefined, "5")).toBe(5);
    expect(parseLastEventId("12", "5")).toBe(12);
    for (const bad of ["", "abc", "-1", "1.5", "1e3", " 7", "99999999999999999999"]) expect(parseLastEventId(bad, undefined), bad).toBeNull();
  });
});

describe("GET /api/campaigns/:id/stream", () => {
  it("starts with one snapshot of the folded board, the server time and whether approval is available", async () => {
    const { stream, stored } = await live();
    const s = await stream();
    expect(s.status).toBe(200);
    expect(s.headers.get("content-type")).toMatch(/^text\/event-stream/);
    expect(s.headers.get("cache-control")).toContain("no-cache");
    const [first] = await s.next(1);
    expect(first!.event).toBe("snapshot");
    expect(first!.id).toBe(String(stored.at(-1)!.id));
    const snap = JSON.parse(first!.data) as StreamSnapshot;
    expect(snap).toEqual({ board: foldEvents(stored), serverNow: NOW.toISOString(), canApprove: false, source: "sim" });
    expect(s.raw().startsWith("retry: 2000\n\n")).toBe(true);
  });

  it("then sends each new event of this campaign once, in order, and nothing from other campaigns", async () => {
    const { stream, events } = await live();
    const s = await stream();
    await s.next(1);
    const a = events.append(update("one"));
    events.append(update("elsewhere", "cmp_other"));
    const b = events.append(update("two"));
    const deltas = await s.next(2);
    expect(deltas.map((m) => [m.event, m.id])).toEqual([["delta", String(a.id)], ["delta", String(b.id)]]);
    expect(JSON.parse(deltas[0]!.data) as CampaignEvent).toEqual(a);
    await s.readFor(100);
    expect(s.pending()).toBe(0);
  });

  it("resumes after Last-Event-ID with exactly the missing events and no snapshot", async () => {
    const { stream, stored } = await live();
    const from = stored[10]!.id;
    const s = await stream("cmp_1", { "last-event-id": String(from) });
    const missing = stored.filter((e) => e.id > from);
    const got = await s.next(missing.length);
    expect(got.every((m) => m.event === "delta")).toBe(true);
    expect(got.map((m) => Number(m.id))).toEqual(missing.map((e) => e.id));
    expect(foldEvents(got.map((m) => JSON.parse(m.data) as CampaignEvent), foldEvents(stored.filter((e) => e.id <= from)))).toEqual(foldEvents(stored));
  });

  it("sends a fresh snapshot when Last-Event-ID is unknown (ahead of the store) or garbage", async () => {
    const { stream } = await live();
    for (const id of ["999999", "abc"]) {
      const s = await stream("cmp_1", { "last-event-id": id });
      expect((await s.next(1))[0]!.event, id).toBe("snapshot");
    }
  });

  it("with Last-Event-ID equal to the newest event sends nothing extra, then only new events", async () => {
    const { stream, stored, events } = await live();
    const s = await stream("cmp_1", { "last-event-id": String(stored.at(-1)!.id) });
    await s.readFor(100);
    expect(s.pending()).toBe(0);
    const a = events.append(update("zzlater"));
    const [m] = await s.next(1);
    expect([m!.event, m!.id]).toEqual(["delta", String(a.id)]);
  });

  it("sends a fresh snapshot when Last-Event-ID is not an event of this campaign (id from another campaign or a rebuilt database)", async () => {
    const { stream, events } = await live();
    const foreign = events.append(update("elsewhere", "cmp_other"));
    const s = await stream("cmp_1", { "last-event-id": String(foreign.id) });
    expect((await s.next(1))[0]!.event).toBe("snapshot");
  });

  it("accepts the id as ?lastEventId= for clients that cannot set headers", async () => {
    const { base, stored } = await live();
    const s = await openStream(`${base}/api/campaigns/cmp_1/stream?lastEventId=${stored.at(-2)!.id}`);
    closers.push(() => s.close());
    const [m] = await s.next(1);
    expect([m!.event, m!.id]).toEqual(["delta", String(stored.at(-1)!.id)]);
  });

  it("picks up events written by another writer through the catch-up poll", async () => {
    const { stream, db } = await live({ pollMs: 20 });
    const s = await stream();
    await s.next(1);
    const otherWriter = new EventStore(db); // a second connection or process: our store's listeners never hear it
    const e = otherWriter.append(update("from elsewhere"));
    const [m] = await s.next(1);
    expect(Number(m!.id)).toBe(e.id);
  });

  it("keeps idle connections alive with comments", async () => {
    const { stream } = await live({ heartbeatMs: 20 });
    const s = await stream();
    await s.next(1);
    await s.readUntil((raw) => raw.includes(": keep-alive\n\n"), 2000, "a keep-alive comment");
  });

  it("answers 404 JSON for a campaign without events, before any stream starts", async () => {
    const { base } = await live();
    const res = await fetch(`${base}/api/campaigns/nope/stream`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found", message: "No campaign with this id." });
  });

  it("answers a campaign of another sandbox exactly like an unknown id, with no stream headers", async () => {
    const { base, events } = await live();
    events.append({ ...update("x", "cmp_foreign"), sandboxId: "other" });
    const foreign = await fetch(`${base}/api/campaigns/cmp_foreign/stream`);
    const unknown = await fetch(`${base}/api/campaigns/cmp_unknown/stream`);
    expect(foreign.status).toBe(404);
    expect(foreign.headers.get("content-type")).toMatch(/^application\/json/);
    expect(await foreign.json()).toEqual(await unknown.json());
  });

  it("leaves no listener or timer running once the client disconnects", async () => {
    const r = await rig({ now: () => NOW, streamTiming: { pollMs: 20, heartbeatMs: 20 } });
    addStory(r.events, demoStory().events);
    const unsubscribes: ReturnType<typeof vi.fn>[] = [];
    const realSubscribe = r.events.subscribe.bind(r.events);
    vi.spyOn(r.events, "subscribe").mockImplementation((fn, filter) => {
      const off = vi.fn(realSubscribe(fn, filter));
      unsubscribes.push(off);
      return off;
    });
    const live = new Set<unknown>();
    const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
    vi.spyOn(globalThis, "setInterval").mockImplementation(((fn: () => void, ms?: number) => {
      const t = realSet(fn, ms); live.add(t); return t;
    }) as typeof setInterval);
    vi.spyOn(globalThis, "clearInterval").mockImplementation(((t: Parameters<typeof clearInterval>[0]) => { live.delete(t); realClear(t); }) as typeof clearInterval);
    await r.app.listen({ port: 0, host: "127.0.0.1" });
    closers.push(() => r.app.close());
    const s = await openStream(`http://127.0.0.1:${(r.app.server.address() as AddressInfo).port}/api/campaigns/cmp_1/stream`);
    await s.next(1);
    expect(unsubscribes).toHaveLength(1);
    const during = live.size;
    expect(during).toBeGreaterThanOrEqual(2);
    s.close();
    await vi.waitFor(() => expect(unsubscribes[0]).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(live.size).toBe(during - 2);
  });

  it("ends open streams when the server closes", async () => {
    const r = await rig({ now: () => NOW });
    addStory(r.events, demoStory().events);
    await r.app.listen({ port: 0, host: "127.0.0.1" });
    const s = await openStream(`http://127.0.0.1:${(r.app.server.address() as AddressInfo).port}/api/campaigns/cmp_1/stream`);
    await s.next(1);
    const started = Date.now();
    await r.app.close();
    expect(Date.now() - started).toBeLessThan(5000); // far below the 15 s heartbeat it must not wait for
    s.close();
  });

  it("never loses an event another writer stored when this process then appends its own (listener is only a trigger)", async () => {
    const { stream, db, events } = await live({ pollMs: 60_000 });
    const s = await stream();
    await s.next(1);
    const x = new EventStore(db).append(update("X from another writer"));
    const y = events.append(update("Y from this process"));
    const got = await s.next(2);
    expect(got.map((m) => Number(m.id))).toEqual([x.id, y.id]);
    await s.readFor(80);
    expect(s.pending()).toBe(0);
  });

  it("does not drop a chunk that arrives while the reader is between calls (client regression)", async () => {
    const { stream, events } = await live();
    const s = await stream();
    await s.next(1);
    await s.readFor(50);
    const a = events.append(update("late"));
    await new Promise((r) => setTimeout(r, 100));
    expect((await s.next(1))[0]!.id).toBe(String(a.id));
  });

  it("never streams an event of another sandbox, and ends the stream instead", async () => {
    const { stream, events } = await live({ pollMs: 20 });
    const s = await stream();
    await s.next(1);
    events.append({ ...update("zzleak"), sandboxId: "other" });
    await s.readToEnd(); // the reconnect would then get the 404
    expect(s.raw()).not.toContain("zzleak");
  });

  it("drops a client that cannot keep up instead of buffering without bound", async () => {
    const r = await rig({ now: () => NOW, streamTiming: { maxBufferBytes: 1000 } });
    addStory(r.events, demoStory().events);
    const off: ReturnType<typeof vi.fn>[] = [];
    const real = r.events.subscribe.bind(r.events);
    vi.spyOn(r.events, "subscribe").mockImplementation((fn, f) => { const o = vi.fn(real(fn, f)); off.push(o); return o; });
    await r.app.listen({ port: 0, host: "127.0.0.1" });
    closers.push(() => r.app.close());
    const s = await openStream(`http://127.0.0.1:${(r.app.server.address() as AddressInfo).port}/api/campaigns/cmp_1/stream`);
    closers.push(() => s.close());
    await s.next(1);
    r.events.append(update("x".repeat(16 * 1024 * 1024)));
    await vi.waitFor(() => expect(off[0]).toHaveBeenCalledTimes(1), { timeout: 3000 });
  });

  it("ends the stream after three failed catch-up polls in a row", async () => {
    const r = await rig({ now: () => NOW, streamTiming: { pollMs: 10 } });
    addStory(r.events, demoStory().events);
    const off: ReturnType<typeof vi.fn>[] = [];
    const real = r.events.subscribe.bind(r.events);
    vi.spyOn(r.events, "subscribe").mockImplementation((fn, f) => { const o = vi.fn(real(fn, f)); off.push(o); return o; });
    await r.app.listen({ port: 0, host: "127.0.0.1" });
    closers.push(() => r.app.close());
    const s = await openStream(`http://127.0.0.1:${(r.app.server.address() as AddressInfo).port}/api/campaigns/cmp_1/stream`);
    closers.push(() => s.close());
    await s.next(1);
    vi.spyOn(r.events, "forCampaign").mockImplementation(() => { throw new Error("db gone"); });
    await vi.waitFor(() => expect(off[0]).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });

  it("falls back to a snapshot for Last-Event-ID -1, 0 and a huge value over HTTP", async () => {
    const { stream } = await live();
    for (const id of ["-1", "0", "9007199254740993", "99999999999999999999"]) {
      const s = await stream("cmp_1", { "last-event-id": id });
      expect((await s.next(1))[0]!.event, id).toBe("snapshot");
    }
  });

  it("carries a transcript containing blank lines and a fake event line as one data line that round-trips", async () => {
    const { stream, events } = await live();
    const s = await stream();
    await s.next(1);
    const text = "hi\n\nevent: x\nid: 1\r\n\r\ndata: y";
    const e = events.append(update(text));
    const [m] = await s.next(1);
    expect(m!.event).toBe("delta");
    expect((JSON.parse(m!.data) as { text: string }).text).toBe(text);
    expect(s.raw().split("\n").filter((l) => l.startsWith("data: ")).every((l) => !l.includes("\r"))).toBe(true);
    expect(m!.id).toBe(String(e.id));
  });
});

describe("the stream re-asks the staff gate while it is open (final review I1)", () => {
  let now = NOW;
  async function staffLive(o: { kind: "agency" | "demo"; pollMs?: number; heartbeatMs?: number }) {
    now = NOW;
    let store!: StaffStore;
    const r = await rig({
      now: () => now,
      streamTiming: { pollMs: o.pollMs ?? 20, heartbeatMs: o.heartbeatMs ?? 20 },
      depsFor: (db) => { store = new StaffStore(db, "s".repeat(32)); return { staffAuth: new PasskeyStaffAuth(store, () => now) }; },
    });
    r.db.prepare("UPDATE sandboxes SET kind = ? WHERE id = 'demo'").run(o.kind);
    addStory(r.events, demoStory().events);
    const inv = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "scheduler", now }).token, now);
    if (inv.kind !== "open") throw new Error("invite not open");
    const dana = store.enroll({ invite: inv.invite, userHandle: newUserHandle(), passkey: { id: "k-dana", publicKey: new Uint8Array([1]), counter: 0, transports: [], deviceType: "multiDevice", backedUp: true }, now })!;
    const token = store.createSession(dana, now);
    const cookie = `${SESSION_COOKIE}=${token}`;
    await r.app.listen({ port: 0, host: "127.0.0.1" });
    closers.push(() => r.app.close());
    const s = await openStream(`http://127.0.0.1:${(r.app.server.address() as AddressInfo).port}/api/campaigns/cmp_1/stream`, { cookie });
    closers.push(() => s.close());
    expect(s.status).toBe(200);
    await s.next(1);
    const lastSeen = () => String((r.db.prepare("SELECT last_seen_at FROM staff_sessions").get() as { last_seen_at: string }).last_seen_at);
    return { ...r, store, dana, token, s, lastSeen };
  }
  const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);

  it("ends an agency Board's stream when its person signs out in another tab", async () => {
    const { s, store, token } = await staffLive({ kind: "agency" });
    store.endSession(token, now);
    await s.readToEnd();
  });

  it("sends no event after sign-out, even before the next heartbeat", async () => {
    const { s, store, token, events } = await staffLive({ kind: "agency", heartbeatMs: 60_000 });
    store.endSession(token, now);
    events.append(update("zzafter-sign-out"));
    await s.readToEnd();
    expect(s.raw()).not.toContain("zzafter-sign-out");
  });

  it("ends the stream when the session passes 12 h idle, and watching the Board does not count as activity", async () => {
    const { s, lastSeen } = await staffLive({ kind: "agency" });
    const seen = lastSeen();
    now = hours(11);
    await s.readFor(100); // several re-checks at 11 h: they must not move last_seen
    expect(lastSeen()).toBe(seen);
    now = hours(12);
    await s.readToEnd();
  });

  it("ends the stream when the session passes its 7-day absolute limit, even while the person stays active", async () => {
    const { s, store, token } = await staffLive({ kind: "agency" });
    const auth = new PasskeyStaffAuth(store, () => now);
    const visit = { headers: { cookie: `${SESSION_COOKIE}=${token}` } } as unknown as FastifyRequest;
    for (let h = 6; h < 7 * 24; h += 6) { now = hours(h); expect(auth.sessionFor(visit)).not.toBeNull(); } // activity elsewhere keeps it from idling
    await s.readFor(50);
    now = hours(7 * 24);
    await s.readToEnd();
  });

  it("ends the stream at once when the person is disabled", async () => {
    const { s, db, dana } = await staffLive({ kind: "agency" });
    db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(now.toISOString(), dana.id);
    await s.readToEnd();
  });

  it("ends a demo Board's full-view stream on sign-out, so the reconnect gets the masked view", async () => {
    const { s, store, token } = await staffLive({ kind: "demo" });
    store.endSession(token, now);
    await s.readToEnd();
  });

  it("keeps a valid session's stream open with heartbeats", async () => {
    const { s } = await staffLive({ kind: "agency" });
    await s.readUntil((raw) => (raw.match(/: keep-alive\n\n/g) ?? []).length >= 3, 2000, "three keep-alives");
  });
});
