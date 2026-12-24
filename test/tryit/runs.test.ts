import { describe, expect, it, vi } from "vitest";
import type { ScriptStep } from "../../src/llm/script.js";
import { buildReceipt } from "../../src/tryit/receipt.js";
import { getExampleNumber } from "libphonenumber-js/max";
import examples from "libphonenumber-js/examples.mobile.json" with { type: "json" };
import { seedMinhPhone } from "../../db/seed.js";
import type { Db } from "../../src/domain/db.js";
import type { PhoneRequest } from "../../src/tryit/runs.js";
import { tryRig } from "./rig.js";

const accept: ScriptStep = { toolCalls: [{ id: "t1", name: "accept_shift", input: {} }] };

describe("RunService.create", () => {
  it("seeds an isolated judge sandbox, starts Lan's call-out there, and returns a run id and a write key", async () => {
    const r = tryRig();
    const res = await r.runs.create("1.2.3.4");
    expect(res).toMatchObject({ ok: true });
    if (!res.ok) return;
    expect(res.runId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(res.writeKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const run = r.runsRepo.find(res.runId)!;
    expect(run.sandboxId).toBe(`run_${res.runId}`);
    expect(r.repo.sandboxKind(run.sandboxId)).toBe("judge");
    expect(run.writeKeyHash).not.toContain(res.writeKey);
    const board = r.coord.board(run.campaignId);
    expect(board.sandboxId).toBe(run.sandboxId);
    expect(board.source).toBe("sim");
    expect(board.lanes.map((l) => l.firstName)).toEqual(expect.arrayContaining(["Minh", "Grace", "Rosa"]));
    expect(r.runs.find(res.runId)?.id).toBe(res.runId);
    expect(r.runs.find("nope")).toBeNull();
  });

  it("two runs, same instant: disjoint sandboxes and campaigns", async () => {
    const r = tryRig();
    const [a, b] = await Promise.all([r.runs.create("1.1.1.1"), r.runs.create("2.2.2.2")]);
    if (!a.ok || !b.ok) throw new Error("both should start");
    expect(r.runsRepo.find(a.runId)!.sandboxId).not.toBe(r.runsRepo.find(b.runId)!.sandboxId);
    expect(r.runsRepo.find(a.runId)!.campaignId).not.toBe(r.runsRepo.find(b.runId)!.campaignId);
  });

  it("refuses at the per-IP daily limit, allows exactly up to it", async () => {
    const r = tryRig({ TRY_RUNS_PER_IP_PER_DAY: 2, TRY_RUNS_AT_ONCE: 10 });
    expect((await r.runs.create("9.9.9.9")).ok).toBe(true);
    expect((await r.runs.create("9.9.9.9")).ok).toBe(true);
    expect(await r.runs.create("9.9.9.9")).toEqual({ ok: false, reason: "ip_limit" });
    expect((await r.runs.create("8.8.8.8")).ok).toBe(true);
  });

  it("the per-IP count starts at midnight UTC, not 24 hours back, so \"come back after midnight UTC\" is true (ruling R24)", async () => {
    const r = tryRig({ TRY_RUNS_PER_IP_PER_DAY: 1, TRY_RUNS_AT_ONCE: 10, TRY_RUN_MAX_MINUTES: 1 });
    await r.clock.advanceTo(new Date("2026-12-11T00:30:00Z"));
    expect((await r.runs.create("7.7.7.7")).ok).toBe(true);
    await r.clock.advanceTo(new Date("2026-12-11T23:59:59Z")); // the same UTC day: still counted
    expect(await r.runs.create("7.7.7.7")).toEqual({ ok: false, reason: "ip_limit" });
    await r.clock.advanceTo(new Date("2026-12-12T00:00:00Z")); // midnight UTC: a new day, though the first run is under 24 hours old
    expect((await r.runs.create("7.7.7.7")).ok).toBe(true);
    await r.clock.advanceTo(new Date("2026-12-12T00:10:00Z"));
    expect(await r.runs.create("7.7.7.7")).toEqual({ ok: false, reason: "ip_limit" });
  });

  it("refuses past the runs-at-once cap, and a finished run frees its place", async () => {
    const r = tryRig({ TRY_RUNS_AT_ONCE: 1 });
    const a = await r.runs.create("1.1.1.1");
    expect(await r.runs.create("2.2.2.2")).toEqual({ ok: false, reason: "busy" });
    if (a.ok) await r.runs.end(a.runId, "finished");
    expect((await r.runs.create("2.2.2.2")).ok).toBe(true);
  });

  // C7: a create that fails leaves nothing behind and gives its place back.
  const judgeRows = (r: ReturnType<typeof tryRig>) => ({
    sandboxes: (r.db.prepare("SELECT COUNT(*) AS n FROM sandboxes WHERE kind = 'judge'").get() as { n: number }).n,
    caregivers: (r.db.prepare("SELECT COUNT(*) AS n FROM caregivers WHERE sandbox_id LIKE 'run\\_%' ESCAPE '\\'").get() as { n: number }).n,
    runs: (r.db.prepare("SELECT COUNT(*) AS n FROM runs").get() as { n: number }).n,
  });

  it("a call-out that cannot be created: the half-seeded sandbox is purged and the place is given back", async () => {
    const r = tryRig({ TRY_RUNS_AT_ONCE: 1 });
    const spy = vi.spyOn(r.repo, "createCallout").mockReturnValueOnce({ ok: false, error: "shift_not_found" } as never);
    await expect(r.runs.create("1.1.1.1")).rejects.toThrow(/run call-out failed/);
    expect(spy).toHaveBeenCalledOnce();
    expect(judgeRows(r)).toEqual({ sandboxes: 0, caregivers: 0, runs: 0 });
    expect((await r.runs.create("2.2.2.2")).ok).toBe(true); // the place came back
  });

  it("a campaign that cannot start: the run ends dropped, its calls are stopped in honest words, and the place is given back", async () => {
    const r = tryRig({ TRY_RUNS_AT_ONCE: 1 });
    vi.spyOn(r.coord, "start").mockRejectedValueOnce(new Error("start exploded"));
    await expect(r.runs.create("1.1.1.1")).rejects.toThrow("start exploded");
    const [row] = r.db.prepare("SELECT id FROM runs").all() as { id: string }[];
    const run = r.runsRepo.find(row!.id)!;
    expect(run.endReason).toBe("dropped");
    await r.coord.idle();
    const b = r.coord.board(run.campaignId);
    expect(b.status).toBe("CANCELLED");
    expect(b.timeline.map((t) => t.text)).toContain("Covered stopped the calls: this Try it run could not start.");
    expect(b.timeline.map((t) => t.text).join("\n")).not.toMatch(/took the call-out back|server restarted/);
    await r.clock.advance(10 * 60_000); // no time-limit timer outlives it
    expect(r.runsRepo.find(run.id)!.endReason).toBe("dropped");
    expect((await r.runs.create("2.2.2.2")).ok).toBe(true);
  });

  it("refuses once today's spend has reached the daily ceiling", async () => {
    const r = tryRig({ DAILY_SPEND_CEILING_USD: 1 });
    r.spend.recordLlm({ sandboxId: "demo", campaignId: null, inputTokens: 0, outputTokens: 50_000 }); // $1.00 at $20/MTok
    expect(await r.runs.create("1.1.1.1")).toEqual({ ok: false, reason: "daily_budget" });
  });
});

describe("RunService: writing and ending", () => {
  it("checkWrite needs the exact write key", async () => {
    const r = tryRig();
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    expect(r.runs.checkWrite(res.runId, res.writeKey)?.id).toBe(res.runId);
    expect(r.runs.checkWrite(res.runId, "x".repeat(43))).toBeNull();
    expect(r.runs.checkWrite(res.runId, undefined)).toBeNull();
    expect(r.runs.checkWrite("nope", res.writeKey)).toBeNull();
  });

  it("say refuses empty, whitespace-only, too long and too many; allows exactly the limits", async () => {
    const r = tryRig({ TRY_MESSAGE_MAX_CHARS: 5, TRY_MESSAGES_PER_RUN: 2 });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    await r.answerMinh(run);
    expect(r.runs.say(run, "")).toEqual({ ok: false, reason: "empty" });
    expect(r.runs.say(run, "   ")).toEqual({ ok: false, reason: "empty" });
    expect(r.runs.say(run, "123456")).toEqual({ ok: false, reason: "too_long" });
    expect(r.runs.say(run, "12345")).toEqual({ ok: true });
    expect(r.runs.say(run, "yes")).toEqual({ ok: true });
    expect(r.runs.say(run, "yes")).toEqual({ ok: false, reason: "too_many" });
  });

  it("the time limit hangs up every lane and ends the run once", async () => {
    const r = tryRig({ TRY_RUN_MAX_MINUTES: 1 });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    await r.answerMinh(r.runsRepo.find(res.runId)!); // the judge is on the phone when the time runs out
    await r.clock.advance(61_000);
    await r.coord.idle();
    await r.clock.advance(1000);
    const run = r.runsRepo.find(res.runId)!;
    expect(run.endReason).toBe("time_limit");
    expect(r.coord.board(run.campaignId).lanes.every((l) => l.endedAt)).toBe(true);
    // Once: a second end does not change the reason, and no new wave was dialed after the end.
    const dialed = r.judgeDialer.dialed.length;
    await r.runs.end(res.runId, "finished");
    await r.clock.advance(120_000);
    expect(r.runsRepo.find(res.runId)!.endReason).toBe("time_limit");
    expect(r.judgeDialer.dialed.length).toBe(dialed);
  });

  // Ruling R23: an early end is Covered stopping the calls, never "Lan took the call-out back".
  const timeline = (r: ReturnType<typeof tryRig>, campaignId: string) => r.coord.board(campaignId).timeline.map((t) => t.text);
  for (const [reason, line] of [
    ["time_limit", "Covered stopped the calls: this Try it run reached its time limit."],
    ["spend_cap", "Covered stopped the calls: this Try it run reached its spending limit."],
    ["dropped", "Covered stopped the calls: the server restarted."],
    ["finished", "Covered stopped the calls: this Try it run was closed."],
  ] as const) {
    it(`an early ${reason} end says why the calls stopped, in the timeline and the receipt, and never that Lan took the call-out back`, async () => {
      const r = tryRig();
      const res = await r.runs.create("1.1.1.1");
      if (!res.ok) throw new Error();
      const run = r.runsRepo.find(res.runId)!;
      await r.answerMinh(run);
      await r.runs.end(res.runId, reason);
      await r.coord.idle();
      const text = timeline(r, run.campaignId);
      expect(text).toContain(line);
      expect(text.join("\n")).not.toContain("took the call-out back");
      expect(r.coord.board(run.campaignId).cancel).toMatchObject({ by: "system" });
      // The shift is not handed back to Lan: it stays open, as the call-out left it.
      expect(r.db.prepare("SELECT status FROM shifts WHERE sandbox_id = ? AND id LIKE '%sh_lan_1'").get(run.sandboxId)).toEqual({ status: "open" });
      const receipt = buildReceipt({ run: r.runsRepo.find(res.runId)!, events: r.events.forCampaign(run.campaignId), turns: [], tz: "America/New_York" });
      expect(receipt.steps.map((x) => x.text)).toContain(line);
      // R27: what Covered says to the judge as it stops is true too: the shift is still open, so never "isn't needed".
      const minh = r.runs.minhAttempt(run)!;
      const turns = r.events.forCampaign(run.campaignId).flatMap((e) => (e.type === "attempt.turn" && e.attemptId === minh ? [e] : []));
      expect(turns.filter((t) => t.speaker === "agent").at(-1)?.text).toBe("I'm sorry, I have to stop here. Thanks for picking up, bye!");
      expect(turns.map((t) => t.text).join("\n")).not.toMatch(/isn't needed|no longer open/);
      expect(receipt.transcript.map((t) => t.text).join("\n")).not.toMatch(/isn't needed|no longer open/);
    });
  }

  it("the time limit, through its own timer, says so in the timeline", async () => {
    const r = tryRig({ TRY_RUN_MAX_MINUTES: 1 });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    await r.answerMinh(run);
    await r.clock.advance(61_000);
    await r.coord.idle();
    expect(timeline(r, run.campaignId)).toContain("Covered stopped the calls: this Try it run reached its time limit.");
    expect(timeline(r, run.campaignId).join("\n")).not.toContain("took the call-out back");
  });

  it("a hang-up that throws does not stop the others: the run still ends, the error is reported, nothing is unhandled", async () => {
    const r = tryRig({ TRY_RUN_MAX_MINUTES: 1 });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    await r.answerMinh(run);
    const lanes = r.coord.board(run.campaignId).lanes.filter((l) => !l.endedAt);
    expect(lanes.length).toBeGreaterThan(1);
    const bad = lanes[0]!.attemptId;
    const real = r.coord.hangUpLane.bind(r.coord);
    const hung: string[] = [];
    vi.spyOn(r.coord, "hangUpLane").mockImplementation(async (id: string) => {
      if (id === bad) throw new Error("hang-up exploded");
      hung.push(id);
      return real(id);
    });
    await r.clock.advance(61_000);
    expect(r.runsRepo.find(res.runId)!.endReason).toBe("time_limit");
    expect(r.onError).toHaveBeenCalledWith(expect.objectContaining({ message: "hang-up exploded" }), "run end hang-up");
    for (const l of lanes.slice(1)) expect(hung).toContain(l.attemptId);
    expect(r.judgeLanes.isOpen(r.runs.minhAttempt(run)!)).toBe(false);
  });

  it("a run past its Claude spend cap ends politely: say refuses with spend_cap", async () => {
    const r = tryRig({ TRY_RUN_LLM_CAP_USD: 0.01 });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    await r.answerMinh(run);
    r.spend.recordLlm({ sandboxId: run.sandboxId, campaignId: run.campaignId, inputTokens: 0, outputTokens: 1000 }); // $0.02
    expect(r.runs.say(run, "yes")).toEqual({ ok: false, reason: "spend_cap" });
    await vi.waitFor(() => expect(r.runsRepo.find(res.runId)!.endReason).toBe("spend_cap"));
  });

  it("the sweep purges expired runs and only those", async () => {
    const r = tryRig();
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    await r.runs.end(res.runId, "finished");
    expect(r.runs.sweep()).toBe(0);
    await r.clock.advance(7 * 86_400_000 + 1000);
    expect(r.runs.sweep()).toBe(1);
    expect(r.runsRepo.find(res.runId)).toBeNull();
    expect(r.repo.sandboxExists("demo")).toBe(true);
  });

  it("the sweep ends a run that is somehow still live before it purges, so no timer or session survives", async () => {
    const r = tryRig({ TRY_RUN_MAX_MINUTES: 1 });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    await r.answerMinh(run);
    const minh = r.runs.minhAttempt(run)!;
    // Expire it without letting its time-limit timer fire first.
    r.db.prepare("UPDATE runs SET expires_at = ? WHERE id = ?").run(r.clock.now().toISOString(), res.runId);
    expect(r.runs.sweep()).toBe(1);
    await r.runs.drain();
    expect(r.runsRepo.find(res.runId)).toBeNull();
    expect(r.judgeLanes.isOpen(minh)).toBe(false);
    await r.clock.advance(10 * 60_000); // the cancelled time-limit timer fires nothing
    expect(r.onError).not.toHaveBeenCalled();
  });

  it("a run whose campaign fills and whose lanes all end is finished, and frees its place", async () => {
    const r = tryRig({ TRY_RUNS_AT_ONCE: 1 }, { steps: [accept, { text: ["You're booked."] }, { text: ["Okay."] }] });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    await r.answerMinh(run);
    expect(r.runs.say(run, "Yes, I can take it")).toEqual({ ok: true });
    await vi.waitFor(() => expect(r.coord.board(run.campaignId).status).toBe("FILLED"));
    // Rosa and Grace's legs end with the fill; Minh's lane stays up until the judge hangs up, and only then is the run over.
    await r.clock.advance(1000);
    expect(r.runsRepo.find(res.runId)!.endedAt).toBeNull();
    await r.judgeLanes.hangUp(r.runs.minhAttempt(run)!);
    await vi.waitFor(async () => { await r.clock.advance(1000); expect(r.runsRepo.find(res.runId)!.endReason).toBe("finished"); }, { timeout: 8000, interval: 100 });
    expect((await r.runs.create("2.2.2.2")).ok).toBe(true);
  }, 15_000);
});

describe("the purge, checked against the schema itself (C10)", () => {
  it("a real run, booked end to end and swept, leaves no row in any table that names its sandbox or its ids", async () => {
    const r = tryRig({}, { judgeSteps: "accept" });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    await r.answerMinh(run);
    expect(r.runs.say(run, "Yes, I can take it")).toEqual({ ok: true });
    await r.settle();
    expect(r.coord.board(run.campaignId).status).toBe("FILLED");
    // The scripted model reports no usage: record some, so the run's spend rows exist too.
    r.spend.recordLlm({ sandboxId: run.sandboxId, campaignId: run.campaignId, inputTokens: 100, outputTokens: 100 });

    type Col = { name: string };
    const tables = (r.db.prepare("SELECT name FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
    const cols = (t: string) => (r.db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all() as Col[]).map((c) => c.name);
    // Only an `id` that is its table's whole primary key is unique across sandboxes (a rule's id is per sandbox).
    const ownId = (t: string) => { const pk = (r.db.prepare(`SELECT name FROM pragma_table_info('${t}') WHERE pk > 0`).all() as Col[]).map((c) => c.name); return pk.length === 1 && pk[0] === "id"; };
    const scoped = tables.filter((t) => cols(t).includes("sandbox_id"));
    expect(scoped.length).toBeGreaterThan(10); // the schema really was read
    // Every text id the run's sandbox owns (campaigns, attempts, calls, shifts, caregivers...), and its call SIDs.
    const ids = new Set<string>([run.sandboxId]);
    for (const t of scoped) {
      if (ownId(t)) for (const x of r.db.prepare(`SELECT id FROM "${t}" WHERE sandbox_id = ?`).all(run.sandboxId) as { id: unknown }[]) if (typeof x.id === "string") ids.add(x.id);
      if (cols(t).includes("call_sid")) for (const x of r.db.prepare(`SELECT call_sid FROM "${t}" WHERE sandbox_id = ? AND call_sid IS NOT NULL`).all(run.sandboxId) as { call_sid: string }[]) ids.add(x.call_sid);
    }
    // Then, to a fixed point, the ids of rows that hang off those (attempts by campaign_id, turns by call_id, ...).
    for (let grew = true; grew;) {
      grew = false;
      for (const t of tables) {
        const cs = cols(t);
        if (!ownId(t)) continue;
        for (const c of cs.filter((c) => c !== "sandbox_id" && (c.endsWith("_id") || c === "call_sid"))) {
          for (const x of r.db.prepare(`SELECT id, "${c}" AS v FROM "${t}" WHERE "${c}" IS NOT NULL`).all() as { id: unknown; v: unknown }[]) {
            if (typeof x.v === "string" && ids.has(x.v) && typeof x.id === "string" && !ids.has(x.id)) { ids.add(x.id); grew = true; }
          }
        }
      }
    }
    for (const want of [run.campaignId, r.runs.minhAttempt(run)!, r.minhCallId(run)]) expect(ids).toContain(want);
    const before = scoped.reduce((n, t) => n + (r.db.prepare(`SELECT COUNT(*) AS n FROM "${t}" WHERE sandbox_id = ?`).get(run.sandboxId) as { n: number }).n, 0);
    expect(before).toBeGreaterThan(50);

    await r.clock.advance(7 * 86_400_000 + 1000);
    expect(r.runs.sweep()).toBe(1);
    await r.runs.drain();

    const left: string[] = [];
    for (const t of tables) {
      const cs = cols(t);
      if (cs.includes("sandbox_id")) {
        const n = (r.db.prepare(`SELECT COUNT(*) AS n FROM "${t}" WHERE sandbox_id = ?`).get(run.sandboxId) as { n: number }).n;
        if (n) left.push(`${t}.sandbox_id: ${n}`);
      }
      // Child tables keyed by the run's ids (campaign_id, attempt_id, call_id, call_sid, ...), whatever they are called.
      for (const c of cs.filter((c) => (c === "id" && ownId(t)) || c.endsWith("_id") || c === "call_sid")) {
        if (c === "sandbox_id") continue;
        const rows = r.db.prepare(`SELECT "${c}" AS v FROM "${t}" WHERE "${c}" IS NOT NULL`).all() as { v: unknown }[];
        const n = rows.filter((x) => typeof x.v === "string" && ids.has(x.v)).length;
        if (n) left.push(`${t}.${c}: ${n}`);
      }
    }
    expect(left).toEqual([]);
    expect(r.runsRepo.find(res.runId)).toBeNull();
    expect(r.repo.sandboxExists("demo")).toBe(true);
  }, 20_000);
});

const CODE = "judge-code-123";
const US_NUMBER = getExampleNumber("US", examples)!.number; // valid by the library's own metadata
const US_OTHER = (n: number) => `${US_NUMBER.slice(0, -1)}${(Number(US_NUMBER.slice(-1)) + n) % 10}`; // same exchange, other line
const phone = (over: Partial<PhoneRequest> = {}): PhoneRequest => ({ accessCode: CODE, number: US_NUMBER, country: "US", consent: true, ...over });
const minhPhone = (db: Db, runId: string) =>
  (db.prepare("SELECT phone FROM caregivers WHERE sandbox_id = ? AND id = ?").get(`run_${runId}`, `${runId.slice(0, 8)}_cg_minh`) as { phone: string }).phone;
const judgeSandboxes = (db: Db) => (db.prepare("SELECT COUNT(*) AS n FROM sandboxes WHERE kind = 'judge'").get() as { n: number }).n;

describe("RunService: phone runs", () => {
  it("creates a phone run: mode phone, a hash of the number, the number on Minh only", async () => {
    const r = tryRig({ TRY_PHONE_ACCESS_CODE: CODE });
    const res = await r.runs.create("1.2.3.4", phone());
    if (!res.ok) throw new Error(res.reason);
    const row = r.runs.find(res.runId)!;
    expect(row.mode).toBe("phone");
    expect(row.phoneHash).not.toContain(US_NUMBER.slice(2));
    expect(minhPhone(r.db, res.runId)).toBe(US_NUMBER);
    expect(r.db.prepare("SELECT COUNT(*) AS n FROM caregivers WHERE phone = ?").get(US_NUMBER)).toEqual({ n: 1 });
  });

  it("phone_off: twilio telephony without a code, and a code with fake telephony; nothing is seeded", async () => {
    const noCode = tryRig();
    expect(await noCode.runs.create("1.2.3.4", phone())).toEqual({ ok: false, reason: "phone_off" });
    expect(judgeSandboxes(noCode.db)).toBe(0);
    const fake = tryRig({ TRY_PHONE_ACCESS_CODE: CODE, TELEPHONY: "fake" });
    expect(await fake.runs.create("1.2.3.4", phone())).toEqual({ ok: false, reason: "phone_off" });
    expect(judgeSandboxes(fake.db)).toBe(0);
  });

  it("the keypad code opens the web form too, beside the access code; on its own it does not turn phone mode on", async () => {
    const r = tryRig({ TRY_PHONE_ACCESS_CODE: CODE, TRY_PHONE_KEYPAD_CODE: "48210937" });
    expect((await r.runs.create("1.2.3.4", phone({ accessCode: "48210937" }))).ok).toBe(true);
    expect(await r.runs.create("1.2.3.5", phone({ accessCode: "48210938" }))).toEqual({ ok: false, reason: "bad_code" });
    const alone = tryRig({ TRY_PHONE_KEYPAD_CODE: "48210937" });
    expect(await alone.runs.create("1.2.3.4", phone({ accessCode: "48210937" }))).toEqual({ ok: false, reason: "phone_off" });
  });

  it("a wrong code is refused and counted; past the per-IP limit even the right code is refused", async () => {
    const r = tryRig({ TRY_PHONE_ACCESS_CODE: CODE });
    for (let i = 0; i < 5; i++) expect(await r.runs.create("9.9.9.9", phone({ accessCode: "wrong-code-xyz" }))).toEqual({ ok: false, reason: "bad_code" });
    expect(await r.runs.create("9.9.9.9", phone())).toEqual({ ok: false, reason: "code_tries" });
    expect((await r.runs.create("8.8.8.8", phone())).ok).toBe(true); // another IP is not affected
    expect(judgeSandboxes(r.db)).toBe(1);
  });

  it("refuses without consent, a bad number, a country off the list; nothing is seeded", async () => {
    const r = tryRig({ TRY_PHONE_ACCESS_CODE: CODE });
    expect(await r.runs.create("1.2.3.4", phone({ consent: false }))).toEqual({ ok: false, reason: "consent" });
    expect(await r.runs.create("1.2.3.4", phone({ number: "12" }))).toEqual({ ok: false, reason: "bad_number" });
    expect(await r.runs.create("1.2.3.4", phone({ number: getExampleNumber("GB", examples)!.number, country: "GB" }))).toEqual({ ok: false, reason: "country" });
    expect(judgeSandboxes(r.db)).toBe(0);
  });

  it("2 phone runs per number per day, then number_limit; past TRY_PHONE_CALLS_PER_DAY, phone_daily_limit", async () => {
    const r = tryRig({ TRY_PHONE_ACCESS_CODE: CODE, TRY_RUNS_PER_IP_PER_DAY: 100, TRY_RUNS_AT_ONCE: 100, TRY_PHONE_CALLS_PER_DAY: 3 });
    // One live run per number at a time (final review M5): each run ends before the next one to the same number.
    const first = await r.runs.create("1.1.1.1", phone());
    if (!first.ok) throw new Error(first.reason);
    await r.runs.end(first.runId, "finished");
    const second = await r.runs.create("1.1.1.2", phone());
    if (!second.ok) throw new Error(second.reason);
    await r.runs.end(second.runId, "finished");
    expect(await r.runs.create("1.1.1.3", phone())).toEqual({ ok: false, reason: "number_limit" });
    expect((await r.runs.create("1.1.1.4", phone({ number: US_OTHER(1) }))).ok).toBe(true);
    expect(await r.runs.create("1.1.1.5", phone({ number: US_OTHER(2) }))).toEqual({ ok: false, reason: "phone_daily_limit" });
  });

  it.each(["finished", "time_limit", "spend_cap", "dropped"] as const)("the number is erased when the run ends (%s), calls rows included", async (reason) => {
    const r = tryRig({ TRY_PHONE_ACCESS_CODE: CODE });
    const res = await r.runs.create("1.2.3.4", phone());
    if (!res.ok) throw new Error(res.reason);
    r.repo.createCall({ sandboxId: `run_${res.runId}`, callSid: "CA_test", role: "candidate", direction: "outbound", personId: null, from: "+15550001111", to: US_NUMBER, now: new Date() });
    await r.runs.end(res.runId, reason);
    expect(minhPhone(r.db, res.runId)).toBe(seedMinhPhone());
    expect(JSON.stringify(r.db.prepare("SELECT * FROM calls WHERE sandbox_id = ?").all(`run_${res.runId}`))).not.toContain(US_NUMBER.slice(2));
  });

  it("a text run is unchanged: create(ip) with no phone part", async () => {
    const r = tryRig({ TRY_PHONE_ACCESS_CODE: CODE });
    const res = await r.runs.create("1.2.3.4");
    if (!res.ok) throw new Error(res.reason);
    expect(r.runs.find(res.runId)).toMatchObject({ mode: "text", phoneHash: null });
  });
  it("checkSpend: a phone run past its cap (spend plus the live-leg estimate) ends spend_cap; under it, nothing happens", async () => {
    const rig = tryRig({ TRY_PHONE_ACCESS_CODE: CODE });
    const r = await rig.runs.create("1.2.3.4", phone());
    if (!r.ok) throw new Error(r.reason);
    const run = rig.runs.find(r.runId)!;
    rig.runs.checkSpend(run.sandboxId);
    expect(rig.runs.find(r.runId)!.endedAt).toBeNull();
    // 0.75 cap: record LLM spend of 0.70 on the campaign; once any time has passed the minute is rounded up, and the estimate (0.084 + 0.0075) tips it over.
    // (Only a second: a whole minute lets the rig's unanswered lanes settle the run "finished" first.)
    rig.spend.recordLlm({ sandboxId: run.sandboxId, campaignId: run.campaignId, inputTokens: 175_000, outputTokens: 0 });
    await rig.clock.advance(1_000);
    rig.runs.checkSpend(run.sandboxId);
    await vi.waitFor(() => expect(rig.runs.find(r.runId)!.endReason).toBe("spend_cap"));
  });

  it("checkSpend is a no-op on a run that has already ended", async () => {
    const rig = tryRig({ TRY_PHONE_ACCESS_CODE: CODE });
    const r = await rig.runs.create("1.2.3.4", phone());
    if (!r.ok) throw new Error(r.reason);
    const run = rig.runs.find(r.runId)!;
    await rig.runs.end(r.runId, "finished");
    rig.spend.recordLlm({ sandboxId: run.sandboxId, campaignId: run.campaignId, inputTokens: 400_000, outputTokens: 0 });
    expect(() => rig.runs.checkSpend(run.sandboxId)).not.toThrow();
    await rig.clock.advance(1_000);
    expect(rig.runs.find(r.runId)!.endReason).toBe("finished");
  });

  it("a second run to a number that is still in a live run is refused busy; nothing is seeded or dialed (final review M5)", async () => {
    const r = tryRig({ TRY_PHONE_ACCESS_CODE: CODE, TRY_RUNS_PER_IP_PER_DAY: 100, TRY_RUNS_AT_ONCE: 100 });
    const first = await r.runs.create("1.1.1.1", phone());
    if (!first.ok) throw new Error(first.reason);
    const before = judgeSandboxes(r.db);
    expect(await r.runs.create("1.1.1.2", phone())).toEqual({ ok: false, reason: "busy" });
    expect(judgeSandboxes(r.db)).toBe(before);
    expect((await r.runs.create("1.1.1.3", phone({ number: US_OTHER(1) }))).ok).toBe(true); // another number is not affected
    await r.runs.end(first.runId, "finished");
    expect((await r.runs.create("1.1.1.4", phone())).ok).toBe(true); // the number's run ended: it may ring again
  });

  it("checkSpend never ends a text run: text runs are checked on each message, as before (final review M3)", async () => {
    const rig = tryRig({ TRY_PHONE_ACCESS_CODE: CODE });
    const r = await rig.runs.create("1.2.3.4");
    if (!r.ok) throw new Error(r.reason);
    const run = rig.runs.find(r.runId)!;
    rig.spend.recordLlm({ sandboxId: run.sandboxId, campaignId: run.campaignId, inputTokens: 400_000, outputTokens: 0 }); // $1.60, over the cap
    rig.runs.checkSpend(run.sandboxId);
    await rig.clock.advance(1_000);
    expect(rig.runs.find(r.runId)!.endedAt).toBeNull();
  });

  it("checkSpend ignores sandboxes without a live run", () => {
    expect(() => tryRig().runs.checkSpend("demo")).not.toThrow();
  });
});
