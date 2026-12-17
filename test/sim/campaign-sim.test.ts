import { voicemailLine } from "../../src/conversation/lane-lines.js";
import { describe, expect, it, vi } from "vitest";
import { FakeLlm } from "../../src/llm/fake.js";
import { runCampaignSim, type SimResult } from "../../src/sim/campaign-sim.js";
import type { LlmAdapter } from "../../src/llm/types.js";
import { LlmPersona, ScriptedPersona, type PersonaGoal } from "../../src/sim/persona.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const DEMO: Record<string, PersonaGoal> = {
  cg_minh: { kind: "accept" },
  cg_grace: { kind: "decline", reason: "I can't do mornings now", availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: "2027-03-01" } },
  cg_rosa: { kind: "accept" },
};
/** Grace picks up first, then Minh, then Rosa. */
const RING = { cg_grace: 2000, cg_minh: 6000, cg_rosa: 9000 };

/** §6.2: the stored campaign status is the status the Board reducer folds from the events. */
function storedStatus(r: SimResult): string {
  return (r.db.prepare("SELECT status FROM campaigns WHERE id = ?").get(r.campaignId) as { status: string }).status;
}

describe("a whole campaign in SIM", () => {
  it("plays the demo story: Grace declines, Minh is booked, Rosa is wrapped up, Sofia will be told", async () => {
    const r = await runCampaignSim({ now: NOW, goals: DEMO, ringMs: RING, followupPreference: "callback" });
    const b = r.board;
    expect(b.status).toBe("FILLED");
    expect(storedStatus(r)).toBe(b.status);
    expect(b.receipt).toMatchObject({ firstName: "Minh", via: "auto" });
    expect(b.lanes.map((l) => [l.firstName, l.state, l.playedByAi])).toEqual([["Minh", "won", true], ["Grace", "declined", true], ["Rosa", "lost_race", true]]);
    expect(b.lanes.every((l) => l.endedAt)).toBe(true);
    expect(b.proposals.map((p) => p.sentence)).toEqual(["Don't offer Grace shifts between 06:00 and 12:00 until 2027-03-01."]);
    expect(b.followups.map((f) => [f.kind, f.to])).toEqual([["family", "Sofia"], ["callback", "Lan"]]);
    expect(b.callerHears?.text).toBe("Minh is covering Mrs. Alvarez at 8 a.m. You're all set.");
    const minh = r.transcript.filter((t) => t.firstName === "Minh").map((t) => `${t.speaker}: ${t.text}`);
    expect(minh).toEqual([
      "agent: Hi, this is Covered, the AI scheduling line for Northfield Home Care. Minh, you've worked with Mrs. Alvarez before: can you take a shift there today at 8 a.m.?",
      "person: Yes, I can take it.",
      "agent: You're booked. Thank you so much!",
      "agent: It's at 214 Pine Street.",
      "agent: Bye for now.",
    ]);
    expect(r.transcript.find((t) => t.firstName === "Rosa" && t.speaker === "agent" && t.text.includes("Someone else"))?.text)
      .toBe("Someone else has just taken this shift, so I don't need you for it. Thanks for picking up, bye!");
    expect(r.liveBoard).toEqual(b);
    expect(r.statusMismatches).toEqual([]);
    r.db.close();
  });

  it("discloses AI in the first sentence of every candidate call and never says booked before the tool did", async () => {
    const r = await runCampaignSim({ now: NOW, goals: DEMO, ringMs: RING });
    for (const name of ["Minh", "Grace", "Rosa"]) {
      const first = r.transcript.find((t) => t.firstName === name && t.speaker === "agent")!;
      const firstSentence = first.text.split(/(?<=[.!?])\s/)[0]!;
      // The first sentence names Covered and says it is the AI scheduling line (or is Rosa's wrap-up opening, which also discloses).
      expect(firstSentence, name).toMatch(/this is Covered, the AI scheduling line for Northfield Home Care/);
    }
    const grace = r.transcript.filter((t) => t.firstName === "Grace" && t.speaker === "agent").map((t) => t.text);
    expect(grace.join(" ")).not.toMatch(/booked/i);
    expect(storedStatus(r)).toBe(r.board.status);
    r.db.close();
  });

  it("is deterministic: the same goals give the same events", async () => {
    const strip = (r: Awaited<ReturnType<typeof runCampaignSim>>) => r.events.map((e) => {
      const { id: _id, campaignId: _c, ...rest } = e as unknown as Record<string, unknown>;
      return JSON.stringify(rest).replace(/(att|bk|po|pr)_[0-9a-f-]{36}/g, "$1_*");
    });
    const a = await runCampaignSim({ now: NOW, goals: DEMO, ringMs: RING });
    const b = await runCampaignSim({ now: NOW, goals: DEMO, ringMs: RING });
    expect(strip(a)).toEqual(strip(b));
    a.db.close();
    b.db.close();
  });

  it("leaves a non-identifying voicemail, records partial offers, and ends PARTIAL_PENDING", async () => {
    const r = await runCampaignSim({
      now: NOW,
      goals: {
        cg_minh: { kind: "voicemail" },
        cg_rosa: { kind: "partial", startAt: "2026-12-10T09:00:00-05:00", endAt: "2026-12-10T12:00:00-05:00", say: "9 to noon" },
        cg_fatima: { kind: "opt_out" },
      },
    });
    expect(r.board.status).toBe("PARTIAL_PENDING");
    expect(storedStatus(r)).toBe(r.board.status);
    const vm = r.transcript.find((t) => t.firstName === "Minh")!;
    expect(vm.text).toBe(voicemailLine("Northfield Home Care"));
    // Non-identifying: no client name, street or absence reason, checked against the seeded data.
    const client = r.board.shift!.clientName;
    expect(client).toBe("Mrs. Alvarez");
    expect(vm.text).not.toContain("Alvarez");
    expect(vm.text).not.toContain("Pine");
    expect(vm.text).not.toMatch(/sick|ill|absent|called out/i);
    expect(r.board.partialOffers.map((p) => p.firstName)).toEqual(["Rosa"]);
    expect(r.board.optedOut).toEqual(["cg_fatima"]);
    expect(r.board.lanes.map((l) => l.state)).toEqual(["voicemail", "no_answer", "partial", "opted_out", "no_answer", "no_answer"]);
    r.db.close();
  });

  it("the caller taking the shift back ends the campaign CANCELLED and wraps up open calls", async () => {
    const r = await runCampaignSim({ now: NOW, goals: { cg_minh: { kind: "no_answer" } }, cancelAtMs: 3000 });
    expect(r.board.status).toBe("CANCELLED");
    expect(storedStatus(r)).toBe(r.board.status);
    expect(r.liveBoard).toEqual(r.board);
    r.db.close();
  });
});

describe("held wrap-up (minor 1)", () => {
  it("a caregiver wrapped up because someone else is held is not told the shift is taken", async () => {
    const ASK_FIRST = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 5, onTimeout: "keep_waiting" } } as const;
    const r = await runCampaignSim({ now: NOW, goals: { cg_minh: { kind: "accept" }, cg_rosa: { kind: "accept" } }, ringMs: { cg_minh: 2000, cg_rosa: 3000 }, rules: [ASK_FIRST], maxMinutes: 4 });
    const rosa = r.transcript.filter((t) => t.firstName === "Rosa" && t.speaker === "agent").map((t) => t.text);
    expect(r.board.status).toBe("PENDING_APPROVAL");
    expect(rosa.at(-1)).toBe("Someone else just said yes to this shift, so I don't need you for it right now. Thanks for picking up, bye!");
    expect(rosa.join(" ")).not.toMatch(/taken|it'?s yours|covered(?!, an AI)/i);
    r.db.close();
  });
});

describe("personas", () => {
  it("scripted personas say one short line for their goal", async () => {
    expect(await new ScriptedPersona("Grace", { kind: "decline", reason: "my car broke down" }).reply()).toBe("Sorry, I can't. My car broke down.");
    expect(await new ScriptedPersona("Rosa", { kind: "partial", startAt: "", endAt: "", say: "9 to noon" }).reply()).toBe("I can only do 9 to noon.");
  });

  it("a scripted decline with an empty reason does not crash", async () => {
    expect(await new ScriptedPersona("Grace", { kind: "decline", reason: "" }).reply()).toBe("Sorry, I can't.");
  });

  it("LLM personas keep their own history and only ask the model for words (FakeLlm, no network)", async () => {
    const llm = new FakeLlm([{ text: ["Yeah, I can ", "do it."] }, { text: ["Sure."] }]);
    const p = new LlmPersona("Minh", { kind: "accept" }, llm);
    expect(await p.reply("Can you take it?")).toBe("Yeah, I can do it.");
    expect(await p.reply("Great, you're booked.")).toBe("Sure.");
    expect(llm.requests[1]).toEqual([
      { kind: "user", text: "Can you take it?" },
      { kind: "assistant", spoken: "Yeah, I can do it.", toolCalls: [] },
      { kind: "user", text: "Great, you're booked." },
    ]);
  });

  it("a slow model (real-time latency) does not let the simulated clock run ahead: same result as no delay", async () => {
    const steps = () => Array.from({ length: 10 }, () => ({ text: ["Sure thing."], delayMs: 400 }));
    const slow = await runCampaignSim({ now: NOW, goals: { cg_minh: { kind: "accept" } }, personaLlm: new FakeLlm(steps()) });
    expect(slow.board.status).toBe("FILLED");
    expect(slow.board.receipt).toMatchObject({ firstName: "Minh" });
    expect(slow.transcript.filter((t) => t.firstName === "Minh" && t.speaker === "person").map((t) => t.text)).toEqual(["Sure thing."]);
    expect(storedStatus(slow)).toBe(slow.board.status);
    const fast = await runCampaignSim({ now: NOW, goals: { cg_minh: { kind: "accept" } }, personaLlm: new FakeLlm(steps().map((s) => ({ ...s, delayMs: 0 }))) });
    expect(slow.board.timeline.map((t) => t.text)).toEqual(fast.board.timeline.map((t) => t.text));
    slow.db.close();
    fast.db.close();
  }, 5000);

  it("a persona that throws is reported, its call is hung up, and the run still ends consistently", async () => {
    const boom: LlmAdapter = { async *streamTurn() { throw new Error("model down"); } };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const r = await runCampaignSim({ now: NOW, goals: { cg_minh: { kind: "accept" } }, personaLlm: boom });
      expect(err).toHaveBeenCalled();
      expect(r.board.lanes.find((l) => l.firstName === "Minh")?.endedAt).toBeTruthy();
      expect(r.board.lanes.every((l) => l.endedAt)).toBe(true);
      expect(r.board.status).not.toBe("FILLED");
      expect(storedStatus(r)).toBe(r.board.status);
      expect(r.liveBoard).toEqual(r.board);
      r.db.close();
    } finally {
      err.mockRestore();
    }
  });

  it("a whole campaign can run with FakeLlm personas, goals still scripted", async () => {
    const llm = new FakeLlm(Array.from({ length: 10 }, () => ({ text: ["Sure thing."] })));
    const r = await runCampaignSim({ now: NOW, goals: { cg_minh: { kind: "accept" } }, personaLlm: llm });
    expect(r.board.status).toBe("FILLED");
    expect(r.transcript.filter((t) => t.firstName === "Minh" && t.speaker === "person")[0]!.text).toBe("Sure thing.");
    expect(storedStatus(r)).toBe(r.board.status);
    r.db.close();
  });
});
