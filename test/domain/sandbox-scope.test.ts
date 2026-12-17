import { describe, expect, it } from "vitest";
import { Repo } from "../../src/domain/repo.js";
import { harness, NOW } from "../coordination/harness.js";

describe("attempt reads are sandbox-scoped (spec §4)", () => {
  it("answers null for an attempt of another sandbox", async () => {
    const h = harness();
    h.db.prepare("INSERT INTO sandboxes (id, kind, created_at) VALUES ('other', 'demo', ?)").run(NOW.toISOString());
    const id = h.callout();
    await h.coord.start(id);
    const minh = h.attemptOf(id, "Minh");
    const repo = new Repo(h.db);
    expect(repo.attemptOwner("demo", minh)).toBe("cg_minh");
    expect(repo.attemptOwner("other", minh)).toBeNull();
    expect(repo.attemptCampaign("other", minh)).toBeNull();
    expect(repo.bookingDetails("other", minh)).toBeNull();
    expect(repo.attemptForCall("demo", minh)).toMatchObject({ caregiverId: "cg_minh", firstName: "Minh", status: "dialing" });
    expect(repo.attemptForCall("other", minh)).toBeNull();
  });

  it("every repo method that reads attempts, partial offers, turns or tool calls filters by sandbox", () => {
    const CHILD = /\b(?:FROM|JOIN) (?:attempts|partial_offers|turns|tool_calls)\b/;
    // Not id reads from a caller: status-page aggregates over real calls, per-call turn bookkeeping (recordTurn, the receipt's turnTimings) keyed by a server-minted call id,
    // and the sandbox of a server-minted attempt id from a Twilio-signed URL (the outbound TwiML route then reads the attempt scoped to it).
    const EXEMPT = new Set(["lastTurn", "latencyRows", "realLatencyRows", "recordTurn", "turnTimings", "sandboxOfAttempt"]);
    const proto = Repo.prototype as unknown as Record<string, unknown>;
    const offenders = Object.getOwnPropertyNames(Repo.prototype)
      .filter((n) => n !== "constructor" && !EXEMPT.has(n))
      .filter((n) => { const src = String(proto[n]); return CHILD.test(src) && !/sandbox_id\s*=\s*\?/.test(src); });
    expect(offenders).toEqual([]);
  });
});
