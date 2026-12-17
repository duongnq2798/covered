import { beforeEach, describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import type { CampaignEvent, NewEvent } from "../../src/shared/events.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const ev = (campaignId: string, type: "attempt.ringing" | "callout.update", extra = "a1"): NewEvent =>
  type === "attempt.ringing"
    ? { sandboxId: "demo", campaignId, at: NOW.toISOString(), type, attemptId: extra }
    : { sandboxId: "demo", campaignId, at: NOW.toISOString(), type, text: extra };

let db: Db;
let store: EventStore;
let heard: CampaignEvent[];
const count = () => (db.prepare("SELECT COUNT(*) n FROM events").get() as { n: number }).n;

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  store = new EventStore(db);
  heard = [];
  store.subscribe((e) => heard.push(e));
});

describe("EventStore", () => {
  it("writes events with their state change and publishes them only after commit", () => {
    const out = store.commit((emit) => {
      db.prepare("UPDATE shifts SET status = 'open' WHERE id = 'sh_lan_1'").run();
      const a = emit(ev("cmp_1", "attempt.ringing"));
      expect(heard).toEqual([]);
      return a;
    });
    expect(out).toMatchObject({ id: 1, type: "attempt.ringing", attemptId: "a1", campaignId: "cmp_1", sandboxId: "demo" });
    expect(heard).toEqual([out]);
    expect(store.forCampaign("cmp_1")).toEqual([out]);
  });

  it("rolls back state and events together and publishes nothing when the work throws", () => {
    expect(() => store.commit((emit) => {
      db.prepare("UPDATE shifts SET status = 'open' WHERE id = 'sh_lan_1'").run();
      emit(ev("cmp_1", "attempt.ringing"));
      throw new Error("boom");
    })).toThrow("boom");
    expect(count()).toBe(0);
    expect(heard).toEqual([]);
    expect((db.prepare("SELECT status FROM shifts WHERE id = 'sh_lan_1'").get() as { status: string }).status).toBe("scheduled");
  });

  it("publishes nested commits once, after the outermost commit, in order", () => {
    store.commit((emit) => {
      emit(ev("cmp_1", "callout.update", "one"));
      store.commit((inner) => inner(ev("cmp_1", "callout.update", "two")));
      store.append(ev("cmp_1", "callout.update", "three"));
      expect(heard).toEqual([]);
    });
    expect(heard.map((e) => (e as { text: string }).text)).toEqual(["one", "two", "three"]);
  });

  it("reads a campaign's events in id order after an id, skipping Plan 1 event types", () => {
    const repo = new Repo(db);
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error("callout failed");
    const id = r.campaign.id;
    const first = store.append(ev(id, "callout.update", "x"));
    store.append(ev(id, "callout.update", "y"));
    store.append(ev("cmp_other", "callout.update", "z"));
    expect(store.forCampaign(id).map((e) => e.type)).toEqual(["callout.update", "callout.update"]);
    expect(store.forCampaign(id, first.id).map((e) => (e as { text: string }).text)).toEqual(["y"]);
  });

  it("filters subscribers by campaign, supports unsubscribe, and isolates a throwing listener", () => {
    const errors: unknown[] = [];
    const s2 = new EventStore(db, (e) => errors.push(e));
    const mine: CampaignEvent[] = [];
    s2.subscribe(() => { throw new Error("bad listener"); });
    const off = s2.subscribe((e) => mine.push(e), { campaignId: "cmp_2" });
    s2.append(ev("cmp_1", "attempt.ringing"));
    s2.append(ev("cmp_2", "attempt.ringing"));
    off();
    s2.append(ev("cmp_2", "attempt.ringing"));
    expect(mine.map((e) => e.campaignId)).toEqual(["cmp_2"]);
    expect(errors).toHaveLength(3);
  });

  it("keeps notifying other listeners when one throws, and reports the error to the injected handler", () => {
    const errors: unknown[] = [];
    const s2 = new EventStore(db, (e) => errors.push(e));
    const bad = new Error("bad listener");
    const after: CampaignEvent[] = [];
    s2.subscribe(() => { throw bad; });
    s2.subscribe((e) => after.push(e));
    s2.append(ev("cmp_1", "attempt.ringing"));
    expect(after).toHaveLength(1);
    expect(errors).toEqual([bad]);
  });

  it("logs a throwing listener's error to the console by default instead of swallowing it", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const s2 = new EventStore(db);
      const bad = new Error("bad listener");
      s2.subscribe(() => { throw bad; });
      s2.append(ev("cmp_1", "attempt.ringing"));
      expect(spy).toHaveBeenCalledWith("event listener failed", bad);
    } finally {
      spy.mockRestore();
    }
  });
});

import { inTransaction, openDb as openGuardDb } from "../../src/domain/db.js";
import { EventStore as GuardStore } from "../../src/coordination/events.js";

describe("commit guard (spec §2.8)", () => {
  it("throws inside a foreign database transaction, and still nests inside its own commit", () => {
    const db = openGuardDb(":memory:");
    const store = new GuardStore(db);
    expect(() => inTransaction(db, () => store.commit(() => 1))).toThrow(/inside a database transaction/);
    expect(store.commit(() => store.commit(() => 2))).toBe(2);
  });
});

import { harness as eventHarness } from "./harness.js";
describe("EventStore.byId", () => {
  it("reads one event by id", async () => {
    const h = eventHarness();
    const id = h.callout();
    await h.coord.start(id);
    const first = h.events.forCampaign(id)[0]!;
    expect(h.events.byId(first.id)).toEqual(first);
    expect(h.events.byId(999_999)).toBeNull();
  });
});
