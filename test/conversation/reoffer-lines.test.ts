import { describe, expect, it } from "vitest";
import { candidateOffer } from "../../src/conversation/lane-lines.js";
import { Repo } from "../../src/domain/repo.js";
import { candidateContext } from "../../src/llm/prompts/candidate.js";
import type { Rule } from "../../src/rules/catalog.js";
import { SimLane } from "../../src/sim/sim-lane.js";
import { ScriptedPersona } from "../../src/sim/persona.js";
import { candidateTools } from "../../src/tools/candidate.js";
import { ToolRegistry } from "../../src/tools/registry.js";
import { answer, harness, TZ } from "../coordination/harness.js";

// The second call to someone who said yes during a hold (owner, 2026-12-12) must not sound like a cold offer: they already
// said yes and were told they weren't needed for now.

const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };
const BOOKING_WORDS = /\ball set\b|\bbooked\b|\byou're on\b|\bconfirmed\b/i;

describe("the re-offer call", () => {
  const offer = candidateOffer({ firstName: "Rosa", client: "Mrs. Alvarez", when: "today at 8 a.m.", reasons: ["12 min away"], reoffer: true });

  it("says the shift is open again, names her, the client and the time, and asks once", () => {
    expect(offer).toBe("Rosa, the shift with Mrs. Alvarez today at 8 a.m. is open again after all: can you still take it?");
    expect(offer).not.toMatch(BOOKING_WORDS);
    expect(offer.replace(/\b[ap]\.m\./g, "am").replace(/\b(Mrs|Mr|Ms|Dr)\./g, "$1").match(/[.?!](\s|$)/g)?.length).toBe(1); // one sentence (commitment 3)
  });

  it("tells the agent this is a second call, so it does not pitch the shift as new", () => {
    const facts = candidateContext({ firstName: "Rosa", client: "Mrs. Alvarez", when: "today at 8 a.m.", until: "12 p.m.", length: "4 hours", hours: "2026-12-10T08:00:00-05:00 to 2026-12-10T12:00:00-05:00", reasons: [], scheduler: "Dana", reoffer: true });
    expect(facts).toMatch(/second call/i);
    expect(facts).toMatch(/said yes/i);
    expect(facts).toContain("2026-12-10T08:00:00-05:00 to 2026-12-10T12:00:00-05:00"); // offer_partial takes times: the date and offset must be known
    expect(candidateContext({ firstName: "Rosa", client: "Mrs. Alvarez", when: "today at 8 a.m.", until: "12 p.m.", length: "4 hours", hours: "2026-12-10T08:00:00-05:00 to 2026-12-10T12:00:00-05:00", reasons: [], scheduler: "Dana" })).not.toMatch(/second call/i);
  });

  async function reofferLane() {
    const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, rules: [askFirst] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4000);
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    await h.coord.accept({ attemptId: h.attemptOf(id, "Rosa") });
    await h.clock.advance(1000);
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    const lane = h.coord.board(id).lanes.find((l) => l.reoffer)!;
    return { h, id, lane };
  }

  it("the live kit reads the re-offer from the attempt", async () => {
    const { h, id, lane } = await reofferLane();
    const repo = new Repo(h.db);
    expect(repo.attemptForCall("demo", lane.attemptId)).toMatchObject({ firstName: "Rosa", reoffer: true });
    expect(repo.attemptForCall("demo", h.attemptOf(id, "Minh"))).toMatchObject({ reoffer: false });
  });

  it("the SIM stand-in opens with the re-offer line", async () => {
    const { h, id, lane } = await reofferLane();
    const registry = new ToolRegistry(candidateTools({ tz: "America/New_York", actions: h.coord }));
    const sim = new SimLane({
      lane: { attemptId: lane.attemptId, campaignId: id, sandboxId: "demo", caregiverId: lane.caregiverId, firstName: lane.firstName, by: "human", playedByAi: true },
      persona: new ScriptedPersona("Rosa", { kind: "decline", reason: "made other plans" }),
      coordinator: h.coord, registry, repo: new Repo(h.db), clock: h.clock, agencyName: "Northfield Home Care", tz: TZ, turnMs: 0,
    });
    const run = sim.run();
    await h.clock.advance(10_000);
    await run;
    const first = h.events.forCampaign(id).find((e) => e.type === "attempt.turn" && e.attemptId === lane.attemptId && e.speaker === "agent");
    expect(first && "text" in first ? first.text : "").toMatch(/is open again after all: can you still take it\?$/);
  });
});
