import { describe, expect, it } from "vitest";
import type { LaneConversation } from "../../src/coordination/campaign.js";
import { Repo } from "../../src/domain/repo.js";
import type { DialRequest, DialResult } from "../../src/telephony/dialer.js";
import { candidateTools } from "../../src/tools/candidate.js";
import { ToolRegistry } from "../../src/tools/registry.js";
import { answer, harness } from "./harness.js";

/** A promise the test resolves by hand. */
function gate() {
  let open!: () => void;
  const p = new Promise<void>((r) => { open = r; });
  return { p, open };
}

describe("effects after a commit run detached from the tool's reply (I2)", () => {
  it("a wrap-up slower than the tool timeout still returns won to Minh, and the audit row says ok", async () => {
    const slow = gate();
    let wrapUpStarted = false;
    // eslint-disable-next-line prefer-const
    let h: ReturnType<typeof harness>;
    h = harness({
      scripts: { cg_minh: answer(), cg_rosa: answer() },
      onAnswered: (lane) => {
        if (lane.by !== "human") return h.coord.hangUpLane(lane.attemptId);
        const conv: LaneConversation = {
          // Rosa's relay speaks a closing line that takes longer than accept_shift's 5 s tool timeout.
          wrapUp: async () => { wrapUpStarted = true; await slow.p; await h.coord.hangUpLane(lane.attemptId); },
        };
        h.coord.attachLane(lane.attemptId, conv);
      },
    });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(3500);
    const registry = new ToolRegistry(candidateTools({ actions: h.coord }));
    const t0 = Date.now();
    const r = await registry.execute("accept_shift", {}, {
      sandboxId: "demo", callId: "call_minh", role: "candidate", personId: "cg_minh", attemptId: h.attemptOf(id, "Minh"),
      now: () => h.clock.now(), repo: new Repo(h.db), requestEnd: () => {},
    });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r).toMatchObject({ ok: true, data: { result: "won" } });
    expect(wrapUpStarted).toBe(true);
    expect(h.db.prepare("SELECT ok FROM tool_calls WHERE call_id = 'call_minh'").all()).toEqual([{ ok: 1 }]);
    expect(h.status(id)).toBe("FILLED");
    // The wrap-up is still in flight; idle() waits for it.
    let idle = false;
    const waiting = h.coord.idle().then(() => { idle = true; });
    await new Promise((r) => setImmediate(r));
    expect(idle).toBe(false);
    slow.open();
    await waiting;
    expect(h.dialer.hungUp).toContain(h.attemptOf(id, "Rosa"));
  }, 10_000);

  it("a wave dials its legs concurrently, not one after another", async () => {
    const h = harness();
    const gates: { req: DialRequest; g: ReturnType<typeof gate> }[] = [];
    const fake = h.dialer.dial.bind(h.dialer);
    h.dialer.dial = async (req: DialRequest): Promise<DialResult> => {
      const g = gate();
      gates.push({ req, g });
      await g.p;
      return fake(req);
    };
    const id = h.callout();
    let started = false;
    const starting = h.coord.start(id).then(() => { started = true; });
    await new Promise((r) => setImmediate(r));
    // All three legs are being placed while none of them has returned yet.
    expect(gates.map((x) => x.req.caregiverId)).toEqual(["cg_minh", "cg_grace", "cg_rosa"]);
    expect(started).toBe(false);
    for (const x of gates) x.g.open();
    await starting;
    expect(h.db.prepare("SELECT COUNT(*) n FROM attempts WHERE campaign_id = ? AND call_sid IS NOT NULL").get(id)).toEqual({ n: 3 });
  });
});
