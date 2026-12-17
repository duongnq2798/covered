import { describe, expect, it, vi } from "vitest";
import { buildLive } from "../../src/app/live.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { liveTestConfig, TwilioDriver } from "../support/twilio-driver.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const GREETING = "Hi, this is Covered, the AI scheduling line for Northfield Home Care.";
/** What may never play before the AMD verdict (ruling I2): a caregiver, client, family or scheduler name, a day, a time, an address. */
const IDENTIFYING = /Alvarez|Pine|Minh|Grace|Rosa|\bLan\b|Sofia|Dana|today|tomorrow|\d{1,2}(:\d\d)?\s?(a\.m\.|p\.m\.|[AP]M)/i;
const unxml = (s: string) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const greetingOf = (xml: string) => unxml(/welcomeGreeting="([^"]*)"/.exec(xml)?.[1] ?? "");
const roleOf = (xml: string) => /<Parameter name="role" value="([^"]+)"\/>/.exec(xml)?.[1] ?? "";

async function liveWith(extra: Record<string, string> = {}) {
  const db = openDb(":memory:");
  const rest = new FakeTwilioRest();
  const live = await buildLive(liveTestConfig(extra), { db, clock: new ManualClock(NOW), rest, llm: new FakeLlm([]), log: createLogger("silent"), startWaitMs: 50 });
  const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
  if (!r.ok) throw new Error(r.error);
  return { db, rest, live, id: r.campaign.id, twilio: new TwilioDriver(live.app) };
}

describe("the opening that plays on connect names nobody and nothing (ruling I2)", () => {
  it("is the same AI disclosure for every role: candidate, family, follow-up and scheduler legs", async () => {
    const greetings: Record<string, string[]> = {};
    const seen = (xml: string) => { (greetings[roleOf(xml)] ??= []).push(greetingOf(xml)); };

    const a = await liveWith();
    a.db.prepare("UPDATE campaigns SET followup_preference = 'callback' WHERE id = ?").run(a.id);
    await a.live.coordinator.start(a.id);
    const lanes = a.live.coordinator.board(a.id).lanes;
    for (const l of lanes) seen((await a.twilio.outbound(l.attemptId, a.rest.sidFor(l.attemptId), "+15550100000")).body);
    const minh = lanes.find((l) => l.firstName === "Minh")!.attemptId;
    await a.twilio.status(minh, a.rest.sidFor(minh), "in-progress");
    await a.twilio.amd(minh, a.rest.sidFor(minh), "human");
    await a.live.coordinator.accept({ attemptId: minh });
    await vi.waitFor(() => expect(a.rest.created.filter((c) => c.url.includes("followup="))).toHaveLength(2));
    for (const c of a.rest.created.filter((x) => x.url.includes("followup="))) {
      seen((await a.twilio.outbound(`fu:${new URL(c.url).searchParams.get("followup")}`, c.sid, c.to)).body);
    }
    await a.live.stop();

    const b = await liveWith({ DAILY_SPEND_CEILING_USD: "0" }); // escalates at once: the scheduler is called
    await b.live.coordinator.start(b.id);
    await vi.waitFor(() => expect(b.rest.created.some((c) => c.url.includes("followup="))).toBe(true));
    const dana = b.rest.created.find((c) => c.url.includes("followup="))!;
    seen((await b.twilio.outbound(`fu:${new URL(dana.url).searchParams.get("followup")}`, dana.sid, dana.to)).body);
    await b.live.stop();

    expect(Object.keys(greetings).sort()).toEqual(["candidate", "family", "followup", "scheduler"]);
    for (const [role, list] of Object.entries(greetings)) {
      for (const g of list) {
        expect(g, role).toBe(GREETING);
        expect(g, role).not.toMatch(IDENTIFYING);
      }
    }
  });
});
