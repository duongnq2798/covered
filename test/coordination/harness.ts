import { seedSandbox } from "../../db/seed.js";
import { CampaignCoordinator, type AnsweredLane, type CoordinatorDeps, type LaneConversation } from "../../src/coordination/campaign.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import type { Rule } from "../../src/rules/catalog.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { FakeDialer, type FakeScript } from "../../src/telephony/fake-dialer.js";

export const NOW = new Date("2026-12-10T10:02:00Z");
export const TZ = "America/New_York";

/** A seeded agency, a manual clock, a fake dialer scripted per caregiver id, and a coordinator over them. */
export function harness(o: { scripts?: Record<string, FakeScript>; rules?: Rule[]; echo?: boolean; db?: Db; seed?: boolean; maxTalkMs?: number; holdRecheckMs?: number; onError?: CoordinatorDeps["onError"]; onAnswered?: CoordinatorDeps["onAnswered"]; coordinator?: Partial<CoordinatorDeps> } = {}) {
  const db = o.db ?? openDb(":memory:");
  if (o.seed !== false) seedSandbox(db, { sandboxId: "demo", now: NOW });
  if (o.rules?.length) new RulesRepo(db).change({ sandboxId: "demo", upsert: o.rules, author: "test", note: "", now: NOW });
  const clock = new ManualClock(NOW);
  const events = new EventStore(db);
  const dialer = new FakeDialer({ clock, script: (r) => o.scripts?.[r.caregiverId] ?? { kind: "no_answer" }, echo: o.echo });
  const answered: AnsweredLane[] = [];
  const wrapUps: { attemptId: string; reason: string }[] = [];
  const heard: CampaignEvent[] = [];
  events.subscribe((e) => heard.push(e));
  const coord = new CampaignCoordinator({
    db, events, dialer, clock, tz: TZ, playedByAi: () => true, maxTalkMs: o.maxTalkMs, holdRecheckMs: o.holdRecheckMs, onError: o.onError,
    onAnswered: o.onAnswered ?? ((lane) => {
      answered.push(lane);
      if (lane.by === "human") {
        const conv: LaneConversation = { wrapUp: (reason) => { wrapUps.push({ attemptId: lane.attemptId, reason }); return coord.hangUpLane(lane.attemptId); } };
        coord.attachLane(lane.attemptId, conv);
      } else {
        return coord.hangUpLane(lane.attemptId);
      }
    }),
    ...o.coordinator,
  });
  const callout = (shiftId = "sh_lan_1", caregiverId = "cg_lan") => {
    const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId, caregiverId, reason: "sick", note: null, now: clock.now() });
    if (!r.ok) throw new Error(r.error);
    return r.campaign.id;
  };
  const attemptOf = (campaignId: string, firstName: string) => {
    const lane = coord.board(campaignId).lanes.find((l) => l.firstName === firstName);
    if (!lane) throw new Error(`no lane for ${firstName}`);
    return lane.attemptId;
  };
  const status = (campaignId: string) => (db.prepare("SELECT status FROM campaigns WHERE id = ?").get(campaignId) as { status: string }).status;
  const types = (campaignId: string) => events.forCampaign(campaignId).map((e) => e.type);
  /** Spec 6.2: the stored campaign status must equal the status the Board reducer folds from the events. */
  const statusMatchesBoard = (campaignId: string) => ({ stored: status(campaignId), folded: coord.board(campaignId).status });
  return { db, clock, events, dialer, coord, answered, wrapUps, heard, callout, attemptOf, status, types, statusMatchesBoard };
}

export const answer = (ringMs = 3000): FakeScript => ({ kind: "answer", by: "human", ringMs });
