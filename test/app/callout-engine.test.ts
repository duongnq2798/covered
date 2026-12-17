import { beforeEach, describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { makeEngineFactory } from "../../src/app/callout-engine.js";
import { loadConfig } from "../../src/config.js";
import { calloutGreeting } from "../../src/conversation/context.js";
import { DEFAULT_ERROR } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";

let repo: Repo;
let callId: string;
const speaker = { say: () => {} };
const log = { info: () => {}, warn: () => {}, error: () => {} };
const setup = (cid: string, callSid = "CA1") =>
  ({ type: "setup" as const, sessionId: "s", callSid, customParameters: { callId: cid } });

beforeEach(() => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date(), callerPhone: "+84900000001" });
  repo = new Repo(db);
  callId = repo.createCall({ sandboxId: "demo", callSid: "CA1", role: "callout", direction: "inbound", personId: null, from: null, to: null, now: new Date() });
});

function factory() {
  return makeEngineFactory({ repo, config: loadConfig({}), llm: new FakeLlm([]), log });
}

describe("makeEngineFactory binding", () => {
  it("returns an engine for a matching, live call", async () => {
    expect(await factory()(setup(callId), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" })).not.toBeNull();
  });
  it("exposes the same greeting it seeds into history (and Twilio speaks)", async () => {
    const engine = await factory()(setup(callId), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" });
    expect(engine?.greeting).toBe(calloutGreeting(loadConfig({}).AGENCY_NAME, null));
    expect(engine?.items[1]).toMatchObject({ kind: "assistant", spoken: engine?.greeting });
  });
  it("refuses an unknown callId", async () => {
    expect(await factory()(setup("call_nope"), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" })).toBeNull();
  });
  it("refuses a mismatched callSid", async () => {
    expect(await factory()(setup(callId, "CA-other"), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" })).toBeNull();
  });
  it("refuses an ended call", async () => {
    repo.endCall(callId, "completed", new Date());
    expect(await factory()(setup(callId), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" })).toBeNull();
  });
  it("refuses a second live session for the same call, and allows it after dispose", async () => {
    const f = factory();
    const first = await f(setup(callId), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" });
    expect(first).not.toBeNull();
    expect(await f(setup(callId), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" })).toBeNull();
    first?.dispose();
    expect(await f(setup(callId), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" })).not.toBeNull();
  });

  it("does not leave the call bound when engine setup throws", async () => {
    const person = repo.findPersonByPhone("demo", "+84900000001");
    const cid = repo.createCall({ sandboxId: "demo", callSid: "CA2", role: "callout", direction: "inbound", personId: person?.id ?? null, from: null, to: null, now: new Date() });
    vi.spyOn(repo, "upcomingShifts").mockImplementationOnce(() => { throw new Error("boom"); });
    const f = factory();
    await expect(f(setup(cid, "CA2"), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" })).rejects.toThrow("boom");
    expect(await f(setup(cid, "CA2"), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" })).not.toBeNull();
  });
});

describe("makeEngineFactory calloutDeps", () => {
  it("hands the deps to the callout tools", async () => {
    const lan = repo.findPersonByPhone("demo", "+84900000001");
    const cid = repo.createCall({ sandboxId: "demo", callSid: "CA3", role: "callout", direction: "inbound", personId: lan?.id ?? null, from: null, to: null, now: new Date() });
    const startCampaign = vi.fn(async () => ({ calling: ["Minh"] }));
    const llm = new FakeLlm([
      { toolCalls: [{ id: "tu_1", name: "report_callout", input: { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } }] },
      { text: ["On it."] },
    ]);
    const engine = await makeEngineFactory({ repo, config: loadConfig({}), llm, log, calloutDeps: { startCampaign } })(setup(cid, "CA3"), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" });
    await engine?.handleUtterance("yes");
    expect(startCampaign).toHaveBeenCalledTimes(1);
  });
});

describe("makeEngineFactory onTurnError (opt-in, Try it)", () => {
  it("reports a failed turn with its call id (no attempt on a call-out line)", async () => {
    const onTurnError = vi.fn();
    const f = makeEngineFactory({ repo, config: loadConfig({}), llm: new FakeLlm([{ throws: new Error("model unavailable") }]), log, onTurnError });
    const engine = await f(setup(callId), speaker, () => {}, { closeWith: () => {}, callSid: "CA1" });
    await engine?.handleUtterance("hello");
    expect(onTurnError).toHaveBeenCalledExactlyOnceWith({ callId, attemptId: null });
  });

  it("unset, a failed turn still says the fallback line and records the turn as before", async () => {
    const said: string[] = [];
    const f = makeEngineFactory({ repo, config: loadConfig({}), llm: new FakeLlm([{ throws: new Error("model unavailable") }]), log });
    const engine = await f(setup(callId), { say: (t) => { if (t) said.push(t); } }, () => {}, { closeWith: () => {}, callSid: "CA1" });
    await engine?.handleUtterance("hello");
    expect(said).toEqual([DEFAULT_ERROR]);
    expect(repo.lastTurn(callId)).toMatchObject({ spoken: DEFAULT_ERROR });
  });
});
