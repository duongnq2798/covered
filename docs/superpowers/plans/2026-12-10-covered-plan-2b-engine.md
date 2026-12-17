# Covered Plan 2b, Engine Track ("Real calls") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The live server places, holds and follows up real phone calls through Twilio's real APIs, end to end. That covers:
- the call-out in;
- candidate legs out, with AMD;
- booking and the lost-race wrap-up;
- follow-up, family and scheduler calls.

All of it is proven offline against a fake Twilio. One live run is gated behind the owner's approval.

**Architecture:**
- **Dialer.** A `TwilioDialer` implements the existing `Dialer` over a narrow `TwilioRest` seam (`calls.create`, `calls(sid).update`).
- **Webhooks.** Signed webhooks (`/twiml/outbound`, `/twilio/status`, `/twilio/amd`) drive the coordinator through the `DialerHandlers` it already has.
- **Call identity.** The signed outbound-TwiML webhook creates the `calls` row (role, attempt, person) before ConversationRelay connects. Identity never comes from a phone lookup.
- **Roles.** One engine factory serves five roles (callout, candidate, followup, family, scheduler) through role kits.
- **Lanes.** A `RelayLane` is the coordinator's `LaneConversation` on a real call. A `LaneHub` joins the AMD answer and the relay setup in whichever order they arrive.
- **Follow-ups.** A `FollowupDispatcher` consumes `followup.planned` and escalation events exactly once, through a `followups` table.
- **Protection.** A spend governor, a consent gate, a staff-session gate, rate limits and HSTS protect every path before any real call.

**Tech Stack:**
- TypeScript ESM on Node >=22.19.
- Fastify 5.12 with `@fastify/formbody` and `@fastify/websocket`.
- `node:sqlite`, zod 4 and vitest.
- `twilio` 6.4.0, for the REST client and `getExpectedTwilioSignature`.
- `ws`, as the test client.
- `@anthropic-ai/sdk`.

**Spec:** `docs/superpowers/specs/2026-12-10-covered-plan-2b-design.md`.

This track covers:
- §1;
- all of §2;
- the §4 rows for `calls.role`, caregiver consent, `sandboxes.kind` agency, `twilio_events` and `spend.sandbox_id`;
- the §5 engine settings;
- §6, §7 and §9.

Spec v2 (`docs/superpowers/specs/2026-12-09-covered-design-v2.md`) still governs everything the 2b spec does not touch, notably the eight conversation commitments in v2 §4.2.

**Twilio and price sources** were read on 2026-12-10. Every parameter name below was checked against these pages and against the `twilio@6.4.0` typings in `node_modules/twilio/lib/rest/api/v2010/account/call.d.ts`:
- Call resource: create, update, status callbacks. https://www.twilio.com/docs/voice/api/call-resource
- Answering machine detection, including async AMD. https://www.twilio.com/docs/voice/answering-machine-detection
- `<ConversationRelay>` TwiML noun. https://www.twilio.com/docs/voice/twiml/connect/conversationrelay
- US voice pricing. https://www.twilio.com/en-us/voice/pricing/us
- Anthropic pricing. https://platform.claude.com/docs/en/about-claude/pricing

## Global Constraints

- **Runtime.** Node `>=22.19` (package `engines`). TypeScript ESM: relative imports end in `.js`.
- **Dependencies.** No new dependencies: `twilio@6.4.0` and `ws` are already installed. If one becomes unavoidable, pin it exactly (no `^`) and say why in the commit.
- **No network or spend in any test.**
  - Twilio is reached only through the `TwilioRest` seam, which is `FakeTwilioRest` in tests. `twilioRest()` is never constructed in a test.
  - The LLM is reached only through `FakeLlm` or `ScriptLlm`.
  - No test opens a socket except to `127.0.0.1`.
- **Secrets.** Never logged or committed.
  - Phone numbers in logs go through `maskPhone`.
  - Never `git add .env`.
  - `.env.example` lists names with empty values only.
- **Commits.** Every commit message ends with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The commands below pass it as the last `-m`.
- **Staging.** Never `git add .impeccable/`. Never `git add -A` or `git add .`: stage the exact paths listed in each step.
- **Models.** Do not change the `LLM_MODEL` default `claude-opus-5-5` (spec ruling 6). `VOICE_MODEL` defaults to `LLM_MODEL`.
- **Spoken lines.** The web track's UI copy rules do not apply here, but every spoken line follows the eight commitments (spec v2 §4.2):
  1. The first sentence discloses that Covered is an AI.
  2. Never say booked or covered before the booking tool returns `won`.
  3. At most 2 sentences per turn.
  4. Confirm before any action with side effects.
  5. No address or care details before acceptance.
  6. Never tell the family why the caregiver is absent.
  7. The emergency branch wins.
  8. Never more than 2 s of silence while a tool runs.
- **Pronouns.** Never infer pronouns in product copy or spoken lines: repeat the name ("Dana will call", never "she will call").
- **Web files.**
  - No `web/src` UI file changes beyond the minimal compile and runtime fixes forced by shared-type changes, listed exactly in Tasks 3 and 6:
    - one `ESCALATION_WORD` entry;
    - the `ceilingUsd` parse in `use-status.ts`;
    - test literals.
  - The WEB plan owns everything else under `web/`.
- **Spend gate.** No real call, number purchase, deploy or paid API call happens in this plan. Task 20 writes the runbook and stops to ask the owner.
- **Prices.** Every price is a config default with its source and read date (spec ruling 13):
  - Twilio outbound $0.0140/min, plus ConversationRelay $0.07/min, gives $0.084/min;
  - AMD is $0.0075/call;
  - Opus 5.5 is $4 in and $20 out per MTok.
  
  All three were read 2026-12-10 from the two pricing URLs above.

## Review Focus

1. **AMD arrives after the relay `setup`, or never.**
   - Expected: the candidate hears the opening once.
   - The lane attaches exactly once, whatever the order.
   - With no AMD result 35 s after answer (Twilio sent no verdict at all), the leg counts as human.
   - Tests: Task 9 "AMD fallback" and Task 13 "LaneHub joins answer and relay in either order".
2. **Duplicate or out-of-order Twilio callbacks.** Examples: `completed` before `in-progress`, the same `ringing` twice, AMD after `completed`.
   - Expected: nothing is recorded twice, and an ended lane never comes back.
   - Test: Task 10 "out-of-order and duplicate callbacks".
3. **Wrap-up while the LLM is mid-turn.** The shift is filled while Rosa's turn is still streaming.
   - Expected: nothing more of that turn is spoken after the closing line.
   - The call ends within 3 s.
   - Test: Task 12 "closeWith mutes an in-flight turn".
4. **A follow-up to a caregiver who opted out after it was planned** (replacement or hold-released).
   - Expected: they are not dialed, and the row says `skipped`.
   - A callback the caller asked for in this very call still goes out.
   - Test: Task 14 "skips opted-out caregivers".
5. **The process restarts while follow-ups were never placed.**
   - Expected: each is placed exactly once after boot, and those older than 30 min expire.
   - Test: Task 14 "recover places each unconsumed follow-up once".

## Controller rulings on this plan (2026-12-11)

- Ruling: AMD uses `MachineDetection=DetectMessageEnd` with `AsyncAmd=true` and a 30 s detection timeout. Any machine verdict updates the call to the non-identifying voicemail TwiML. The no-verdict fallback is 35 s. Why: async AMD never delays the greeting in either mode, and only `DetectMessageEnd` reports the machine after the beep, so the voicemail is recorded whole (research/TWILIO_API_FACTS_2B.md §2). This overturns the writer's "Enable, 8 s, 10 s fallback". Cost if wrong: a person who stays silent may hear a short pause before the offer, until AMD's silence verdict (`unknown`, treated as human) arrives.
- Ruling: the opening says "AI scheduling line", not the spec's "automated line". Why: commitment 1 needs the word AI in the first sentence. Cost: none.
- Ruling: the fake Twilio and the scripted LLM live in `src/` so the eval rig can use them, and they are never constructed by `main.ts` unless `TELEPHONY=fake`. Cost: test helpers ship in the build.

## File map

| File | Task | Responsibility |
|---|---|---|
| `src/coordination/campaign.ts` | 1, 3, 5, 7 | R2 start wait, R4 hold re-check, `source`, follow-up `toId`, opt-out time, spend gate, `legCap` |
| `src/domain/db.ts` | 2, 4 | `transactionDepth`, generic rebuild, consent backfill, real-call index |
| `src/coordination/events.ts` | 2 | commit guard |
| `src/sim/persona.ts` | 2 | `LlmPersona` timeout |
| `src/eval/contracts.ts` | 2 | R3 `FILLED_CLAIM` |
| `src/rules/time.ts` | 2 | exact `overlapsDailyWindow` |
| `src/shared/events.ts`, `board-reducer.ts`, `api.ts` | 3, 8 | `source`, `spend_ceiling`, `toId`, C10, linear fold, error codes |
| `src/web/campaigns.ts`, `sse.ts`, `approve.ts` | 3, 8, 16 | `source`, transcript gate and masking, SSE caps, `notifying` |
| `db/schema.sql`, `src/domain/repo.ts`, `src/domain/types.ts`, `db/seed.ts` | 4, 5 | spec §4 rows, repo reads |
| `src/domain/facts-loader.ts`, `src/rules/facts.ts`, `src/rules/evaluate.ts`, `src/tools/candidate.ts` | 5 | consent gate, sandbox-scoped reads |
| `src/config.ts`, `src/ops/spend.ts`, `src/web/status.ts` | 6 | settings, governor, metered status |
| `src/llm/*`, `src/conversation/engine.ts`, `src/telephony/dialer.ts`, `src/coordination/lines.ts` | 7, 12 | usage, engine hooks, tool filler, `legCap`, `spendCeiling` line |
| `src/web/staff-auth.ts`, `rate-limit.ts`, `redact.ts`, `protection.ts`, `src/server.ts` | 8 | protection |
| `src/telephony/twilio-dialer.ts` | 9 | TwilioDialer and the `TwilioRest` seam |
| `src/telephony/verify.ts`, `callbacks.ts` | 10 | signed, idempotent callbacks |
| `src/relay/voices.ts`, `src/conversation/lane-lines.ts`, `src/telephony/twiml.ts`, `src/telephony/outbound.ts` | 11 | per-role relay attributes, openings, outbound TwiML |
| `src/relay/session.ts` | 12 | `closeWith`, `SessionControl` |
| `src/llm/prompts/candidate.ts`, `src/relay/relay-lane.ts`, `src/app/lane-hub.ts`, `src/app/role-kits.ts`, `src/app/callout-engine.ts` | 13 | candidate role |
| `src/app/followups.ts`, `src/llm/prompts/followup.ts`, `src/tools/followup.ts` | 14 | follow-up and family calls |
| `src/llm/prompts/scheduler.ts`, `src/tools/scheduler.ts` | 15 | scheduler call |
| `src/app/live.ts`, `src/main.ts` | 16 | wiring |
| `src/telephony/fake-twilio-rest.ts`, `src/llm/script.ts`, `test/support/twilio-driver.ts`, `test/integration/fake-twilio.test.ts` | 9, 10, 13, 17 | offline fakes (in `src/` so the eval rig can use them) and the exit criterion |
| `src/eval/*`, `src/sim/campaign-sim.ts`, `src/sim/sim-lane.ts` | 11, 18 | eval scenarios |
| `README.md`, `.env.example` | 19 | docs |
| `docs/superpowers/notes/2026-12-10-plan-2b-live-runbook.md`, `reports/CONVERSATION_TESTS.md` | 20 | live gate |

**Interface contract with the WEB plan.** That plan executes after this one, and these names must match exactly.

`src/web/staff-auth.ts` exports:
- `StaffSession`;
- `StaffAuth`;
- `noStaffAuth`;
- `canReadTranscripts(kind, session, sandboxId)`, which returns `"full" | "masked" | "denied"`;
- `canApprove(kind, session, sandboxId)`, which returns a `boolean`.

Server behaviour the WEB plan relies on:
- `buildServer` deps gain `staffAuth?: StaffAuth`, which defaults to `noStaffAuth`.
- **Agency sandbox, no session.** Every campaign read, the stream and approve answer **401** `sign_in_required`. The web plan's "signed out (401)" states rely on this.
- **Agency sandbox, session of another sandbox.** The same routes answer **403** `forbidden`.

Shared types:
- `SandboxKind = "demo" | "judge" | "agency"`, exported from `src/domain/types.ts`.
- `StreamSnapshot.source` and `CampaignSummary.source` are `"sim" | "live"`.

Startup:
- `buildLive(config, options)` accepts `serverDeps?: Partial<ServerDeps>`. That way the web track's `main.ts` can pass `staffAuth` and its passkey routes' deps without editing `live.ts`.

---

### Task 1: Coordinator: `start()` waits only for its own dials (R2), and held caregivers are re-checked (R4)

**Files:**
- Modify `src/coordination/campaign.ts`:
  - `CoordinatorDeps`;
  - `start()`;
  - `syncTimers()`;
  - `optOut()`;
  - `transact` and `launch`.
- Test: `test/coordination/start-wait.test.ts` and `test/coordination/hold-recheck.test.ts`

**Interfaces:**
- **Consumes:**
  - `CampaignCoordinator`;
  - `harness()`, `answer()`, `NOW` and `TZ` from `test/coordination/harness.ts`;
  - `Dialer`, `DialerHandlers`, `DialRequest` and `DialResult` from `src/telephony/dialer.ts`.
- **Produces:**
  - `CoordinatorDeps.startWaitMs?: number`, default 3000;
  - `CoordinatorDeps.holdRecheckMs?: number`, default 60 000;
  - `CampaignCoordinator.rulesChanged(sandboxId: string): Promise<void>`.
  - `start()` no longer awaits `idle()`.

- [ ] **Step 1: Write the failing tests**

`test/coordination/start-wait.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { CampaignCoordinator } from "../../src/coordination/campaign.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import type { Dialer, DialerHandlers, DialRequest, DialResult } from "../../src/telephony/dialer.js";
import { harness, NOW, TZ } from "./harness.js";

/** A dialer whose dials never settle: start() must not wait for them past its cap (R2). */
class HangingDialer implements Dialer {
  readonly dialed: string[] = [];
  setHandlers(_h: DialerHandlers): void {}
  dial(r: DialRequest): Promise<DialResult> {
    this.dialed.push(r.attemptId);
    return new Promise(() => {});
  }
  async hangup(): Promise<void> {}
}

describe("start() (R2)", () => {
  it("returns after startWaitMs when its own dials never settle", async () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const dialer = new HangingDialer();
    const coord = new CampaignCoordinator({ db, events: new EventStore(db), dialer, clock: new ManualClock(NOW), tz: TZ, startWaitMs: 50 });
    const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error(r.error);
    const t0 = Date.now();
    const out = await coord.start(r.campaign.id);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(out.calling).toEqual(["Minh", "Grace", "Rosa"]);
    expect(dialer.dialed).toHaveLength(3);
    coord.stop();
  });

  it("still waits for its own dials, so a failed dial is on the board when it returns", async () => {
    const h = harness({ scripts: { cg_minh: { kind: "dial_error" } } });
    const id = h.callout();
    await h.coord.start(id);
    expect(h.coord.board(id).lanes.find((l) => l.firstName === "Minh")?.state).toBe("failed");
  });
});
```

`test/coordination/hold-recheck.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog.js";
import { answer, harness } from "./harness.js";

const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };

async function held() {
  const h = harness({ scripts: { cg_minh: answer() }, rules: [askFirst] });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") })).toMatchObject({ kind: "pending_approval" });
  expect(h.coord.board(id).pending?.firstName).toBe("Minh");
  return { h, id };
}

describe("held caregivers are re-checked (R4)", () => {
  it("releases a held caregiver who became ineligible within one minute, with no other event", async () => {
    const { h, id } = await held();
    h.db.prepare("UPDATE caregivers SET active = 0 WHERE id = 'cg_minh'").run();
    await h.clock.advance(61_000);
    expect(h.coord.board(id).pending).toBeNull();
    expect(h.types(id)).toContain("campaign.hold_released");
  });

  it("rulesChanged re-checks every held campaign of the sandbox at once", async () => {
    const { h, id } = await held();
    h.db.prepare("UPDATE caregivers SET active = 0 WHERE id = 'cg_minh'").run();
    await h.coord.rulesChanged("demo");
    expect(h.coord.board(id).pending).toBeNull();
  });

  it("keeps an eligible hold through the re-check", async () => {
    const { h, id } = await held();
    await h.clock.advance(61_000);
    expect(h.coord.board(id).pending?.firstName).toBe("Minh");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/coordination/start-wait.test.ts test/coordination/hold-recheck.test.ts`

Expected: FAIL.
- The first R2 test times out, because `start()` awaits `idle()`.
- `rulesChanged is not a function`.
- The first R4 test still shows Minh pending.

- [ ] **Step 3: Implement**

In `src/coordination/campaign.ts`, add to `CoordinatorDeps`:
```ts
  /** start() waits at most this long (real time) for its own wave's dials before it returns (R2). Default 3 s. */
  startWaitMs?: number;
  /** While a caregiver is held, re-check them this often (R4): they can opt out or be booked elsewhere. Default 1 min. */
  holdRecheckMs?: number;
```
Add below `logError`:
```ts
/** Resolves when `p` settles or after `ms` of real time, whichever comes first; the timer never keeps the process alive. */
async function waitAtMost(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([p, new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); timer.unref?.(); })]);
  clearTimeout(timer);
}
```
Replace `start()`:
```ts
  /**
   * Ranks and dials the first wave. Idempotent: a started campaign only resumes. Returns who it decided to call.
   * It waits (at most startWaitMs) for the dials this one decision launched, so the caller's tool can read from the board
   * who is really on the phone, and never for effects of other decisions or other campaigns (R2).
   */
  async start(campaignId: string): Promise<{ calling: string[] }> {
    if (!this.board(campaignId).openedAt) {
      await this.transact(campaignId, (tx) => this.open(tx));
    }
    const { result: calling, launched } = await this.transactTracked(campaignId, (tx) => this.decide(tx));
    await waitAtMost(Promise.allSettled(launched), this.d.startWaitMs ?? 3000);
    return { calling };
  }
```
Replace `transact` and `launch`:
```ts
  private async transact<T>(campaignId: string, fn: (tx: Tx) => T): Promise<T> {
    return (await this.transactTracked(campaignId, fn)).result;
  }

  /** `transact`, also returning the effects this one decision launched (start() waits for exactly these). */
  private async transactTracked<T>(campaignId: string, fn: (tx: Tx) => T): Promise<{ result: T; launched: Promise<void>[] }> {
    const effects: (() => void | Promise<void>)[] = [];
    const result = this.d.events.commit((emitRaw) => {
      const row = this.row(campaignId);
      if (!row) throw new Error(`campaign ${campaignId} not found`);
      const now = this.d.clock.now();
      const at = now.toISOString();
      return fn({
        emit: (body) => { emitRaw({ sandboxId: row.sandboxId, campaignId, at, ...body } as NewEvent); },
        effect: (f) => effects.push(f),
        now, row, board: this.board(campaignId),
      });
    });
    const launched = effects.map((f) => this.launch(campaignId, f));
    this.syncTimers(campaignId);
    return { result, launched };
  }

  private launch(campaignId: string, f: () => void | Promise<void>): Promise<void> {
    let set = this.inflight.get(campaignId);
    if (!set) this.inflight.set(campaignId, (set = new Set()));
    const own = set;
    const p: Promise<void> = (async () => { await f(); })()
      .catch((err: unknown) => this.onError(err, "effect"))
      .finally(() => {
        own.delete(p);
        if (own.size === 0 && this.inflight.get(campaignId) === own) this.inflight.delete(campaignId);
      });
    own.add(p);
    return p;
  }
```
In `syncTimers`, insert this just before the `// Ruling (Task 12): only a hold…` block:
```ts
    // R4: a held caregiver can stop being bookable (opted out, deactivated, booked elsewhere) with no event on this
    // campaign; decide() re-checks the hold (heldIneligibility), so re-run it on a short timer while the hold lasts.
    if (!terminal && row.heldFor) {
      at(new Date(this.d.clock.now().getTime() + (this.d.holdRecheckMs ?? 60_000)).toISOString(), () => this.advance(campaignId));
    }
```
After `reject()`, add:
```ts
  /** The sandbox's rules or roster changed (R4): every held campaign there re-checks its held caregiver now. */
  async rulesChanged(sandboxId: string): Promise<void> {
    const ids = this.d.db.prepare(`SELECT id FROM campaigns WHERE sandbox_id = ? AND held_for IS NOT NULL AND status IN ${ACTIVE_SQL}`)
      .all(sandboxId) as { id: string }[];
    for (const { id } of ids) await this.followUp(id);
  }
```
In `optOut`, replace the final `await this.followUp(a.campaignId);` with:
```ts
    await this.followUp(a.campaignId);
    // An opt-out is a rule change: a hold for the same caregiver on another campaign is re-checked too (R4).
    const sandboxId = this.row(a.campaignId)?.sandboxId;
    if (sandboxId) await this.rulesChanged(sandboxId);
```

- [ ] **Step 4: Run the new tests, then the suites that use the coordinator**

Run: `npx vitest run test/coordination test/sim test/app test/eval`

Expected: the new tests PASS.

An older test can fail only for one of two reasons:
- **It relied on `start()` awaiting every effect** (for example a later wave's dial after a failure). Add `await h.coord.idle();` right after its `await h.coord.start(...)`.
- **It asserts an exact `h.clock.pending()` count on a held campaign.** Add 1, for the re-check timer.

To list them, run `npx vitest run test/coordination test/sim test/app test/eval 2>&1 | grep -E "FAIL"`. Re-run until everything passes.

- [ ] **Step 5: Commit**

```bash
git add src/coordination/campaign.ts test/coordination/start-wait.test.ts test/coordination/hold-recheck.test.ts
git add test/coordination test/sim test/app test/eval
git commit -m "fix(coordination): start waits only for its own dials (R2); holds re-checked every minute and on rule changes (R4)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Carried guards: commit inside a transaction, persona timeout, honest `FILLED_CLAIM` (R3), exact window maths

**Files:**
- Modify:
  - `src/domain/db.ts`: export `transactionDepth`.
  - `src/coordination/events.ts`: `commit`.
  - `src/sim/persona.ts`: `LlmPersona`.
  - `src/eval/contracts.ts`: line 50.
  - `src/rules/time.ts`: `overlapsDailyWindow`.
- Test (each one is appended to, except the persona test, which is new):
  - `test/coordination/event-store.test.ts`;
  - `test/sim/persona-timeout.test.ts` (new);
  - `test/eval/contracts.test.ts`;
  - `test/domain/time.test.ts`.

**Interfaces:**
- **Produces:**
  - `transactionDepth(db: Db): number`;
  - `new LlmPersona(firstName, goal, llm, timeoutMs = 20_000)`;
  - `FILLED_CLAIM`, now exported;
  - `instantOfLocal(date: string, minutes: number, tz: string): Date`, exported from `src/rules/time.ts`.

- [ ] **Step 1: Write the failing tests**

Append to `test/coordination/event-store.test.ts`:
```ts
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
```
`test/sim/persona-timeout.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import type { LlmAdapter, LlmEvent } from "../../src/llm/types.js";
import { LlmPersona } from "../../src/sim/persona.js";

const silent: LlmAdapter = {
  // eslint-disable-next-line require-yield
  async *streamTurn(): AsyncIterable<LlmEvent> { await new Promise(() => {}); },
};

describe("LlmPersona timeout", () => {
  it("rejects a reply that never settles instead of hanging the run", async () => {
    const p = new LlmPersona("Minh", { kind: "accept" }, silent, 50);
    await expect(p.reply("Hi Minh, can you take a shift?")).rejects.toThrow(/Minh gave no reply within 50 ms/);
  });
});
```
Append to `test/eval/contracts.test.ts`:
```ts
import { FILLED_CLAIM } from "../../src/eval/contracts.js";

describe("FILLED_CLAIM (R3)", () => {
  it.each(["That shift has just been taken.", "Sorry, it's taken now.", "The shift is covered.", "It's yours!", "That's been filled."])(
    "matches a booking claim: %s", (s) => expect(FILLED_CLAIM.test(s)).toBe(true));
  it.each(["I've taken note of that.", "Hi Minh, this is Covered, the AI scheduling line.", "Sorry, I was mistaken.", "I'll take it."])(
    "does not match: %s", (s) => expect(FILLED_CLAIM.test(s)).toBe(false));
});
```
Append to `test/domain/time.test.ts`:
```ts
import { inWindow, localParts, overlapsDailyWindow } from "../../src/rules/time.js";
import { mulberry32 } from "../support/prng.js";

describe("overlapsDailyWindow (exact)", () => {
  const NY = "America/New_York";
  it("sees a one-minute window between 5-minute marks", () => {
    // 07:05–07:10 EST overlaps 07:07–07:08; the old 5-minute sampler missed it.
    expect(overlapsDailyWindow(new Date("2026-12-10T12:05:00Z"), new Date("2026-12-10T12:10:00Z"), { start: "07:07", end: "07:08" }, NY)).toBe(true);
    expect(overlapsDailyWindow(new Date("2026-12-10T12:05:00Z"), new Date("2026-12-10T12:07:00Z"), { start: "07:07", end: "07:08" }, NY)).toBe(false);
  });
  it("handles a wrapping window and the repeated hour of a DST fall-back day", () => {
    expect(overlapsDailyWindow(new Date("2026-12-11T03:30:00Z"), new Date("2026-12-11T03:40:00Z"), { start: "21:00", end: "06:00" }, NY)).toBe(true);
    // 2026-11-01: 01:40 EST (06:40Z) is the second pass through 01:30–01:45.
    expect(overlapsDailyWindow(new Date("2026-11-01T06:35:00Z"), new Date("2026-11-01T06:45:00Z"), { start: "01:30", end: "01:45" }, NY)).toBe(true);
  });
  it("agrees with a minute-by-minute scan on random minute-aligned inputs (no DST in range)", () => {
    const rnd = mulberry32(7);
    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    for (let i = 0; i < 300; i++) {
      const start = Date.parse("2026-12-08T00:00:00Z") + Math.floor(rnd() * 3 * 1440) * 60_000;
      const end = start + (1 + Math.floor(rnd() * 600)) * 60_000;
      const w = { start: hhmm(Math.floor(rnd() * 1440)), end: hhmm(Math.floor(rnd() * 1440)) };
      let brute = false;
      for (let t = start; t < end && !brute; t += 60_000) brute = inWindow(localParts(new Date(t), NY).minutes, w);
      expect(overlapsDailyWindow(new Date(start), new Date(end), w, NY), JSON.stringify({ start, end, w })).toBe(brute);
    }
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/coordination/event-store.test.ts test/sim/persona-timeout.test.ts test/eval/contracts.test.ts test/domain/time.test.ts`

Expected: FAIL.
- The guard does not throw.
- The persona test times out.
- `FILLED_CLAIM` is not exported.
- The one-minute window returns `false`.

- [ ] **Step 3: Implement**

In `src/domain/db.ts`, below `const depth = new WeakMap<Db, number>();`, add:
```ts
/** How many `inTransaction` levels are open on this connection (0 outside any transaction). */
export function transactionDepth(db: Db): number {
  return depth.get(db) ?? 0;
}
```
In `src/coordination/events.ts`, import `transactionDepth` from `../domain/db.js` (merge it into the existing import), then make these the first lines of `commit`:
```ts
    // A commit inside someone else's transaction would publish events that may still roll back (spec §2.8).
    if (this.depth === 0 && transactionDepth(this.db) > 0) {
      throw new Error("EventStore.commit was called inside a database transaction; it opens its own and publishes after it commits");
    }
```
In `src/sim/persona.ts`, replace the `LlmPersona` class:
```ts
export class LlmPersona implements Persona {
  private readonly history: { agent: string; person: string }[] = [];

  constructor(readonly firstName: string, readonly goal: PersonaGoal, private readonly llm: LlmAdapter, private readonly timeoutMs = 20_000) {}

  /** Rejects (and aborts the model call) when no reply arrives within timeoutMs, so a run ends with an error, never a hang. */
  async reply(agentLine: string): Promise<string> {
    const items = [
      ...this.history.flatMap((h) => [{ kind: "user" as const, text: h.agent }, { kind: "assistant" as const, spoken: h.person, toolCalls: [] }]),
      { kind: "user" as const, text: agentLine },
    ];
    const ctrl = new AbortController();
    const collect = (async () => {
      let text = "";
      for await (const ev of this.llm.streamTurn({ system: personaSystemPrompt({ firstName: this.firstName, goal: this.goal }), tools: [], items, signal: ctrl.signal })) {
        if (ev.type === "text") text += ev.delta;
      }
      return text;
    })();
    collect.catch(() => {}); // after a timeout its rejection is expected and already reported
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        ctrl.abort();
        reject(new Error(`persona ${this.firstName} gave no reply within ${this.timeoutMs} ms`));
      }, this.timeoutMs);
    });
    try {
      const line = (await Promise.race([collect, timeout])).trim();
      this.history.push({ agent: agentLine, person: line });
      return line;
    } finally {
      clearTimeout(timer);
    }
  }
}
```
In `src/eval/contracts.ts`, line 50 becomes an export. Keep the comment above it and add one line to it:
```ts
// R3: "taken" counts only as a claim ("it's taken", "has been taken"), never "I've taken note".
export const FILLED_CLAIM = /(?:\b(?:has|have)|'s) (?:just |already )?been (?:covered|filled|taken)\b|(?:\b(?:is|was)|'s) (?:now |just |already )?(?:covered|taken)\b|\b[Ii]t(?:'s| is) yours\b/;
```
In `src/rules/time.ts`, replace `STEP_MS` and `overlapsDailyWindow` with:
```ts
const fullFormatters = new Map<string, Intl.DateTimeFormat>();
/** tz's wall clock at instant d, read as if it were UTC (epoch ms); minus d, that is tz's offset at d. */
function wallClockMs(d: Date, tz: string): number {
  let f = fullFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    fullFormatters.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(d)) p[part.type] = part.value;
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
}

/** The instant at which tz's wall clock reads `date` (YYYY-MM-DD) plus `minutes`. Inside a DST gap: an instant beside it. */
export function instantOfLocal(date: string, minutes: number, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  const first = wall - (wallClockMs(new Date(wall), tz) - wall);
  return new Date(wall - (wallClockMs(new Date(first), tz) - first));
}

const addDays = (date: string, n: number): string => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * True when any moment of [start, end) is inside the daily window (spec §2.8, exact interval maths): every local day's
 * window becomes a UTC interval, intersected with [start, end). A window whose start equals its end covers the whole day,
 * as inWindow says.
 */
export function overlapsDailyWindow(start: Date, end: Date, w: { start: string; end: string }, tz: string): boolean {
  if (end.getTime() <= start.getTime()) return false;
  const s = parseHHMM(w.start);
  const e = parseHHMM(w.end);
  if (s === e) return true;
  const firstDay = localParts(start, tz).date;
  for (let k = -1; ; k++) {
    const day = addDays(firstDay, k);
    const ws = instantOfLocal(day, s, tz).getTime();
    if (ws >= end.getTime()) return false;
    const we = instantOfLocal(s < e ? day : addDays(day, 1), e, tz).getTime();
    if (we > start.getTime()) return true;
  }
}
```

- [ ] **Step 4: Run the tests and every suite that uses these functions**

Run: `npx vitest run test/coordination test/sim test/eval test/domain test/rules`

Expected: PASS. The eval scenario `near-simultaneous-yes` stays green: Rosa's wrap-up comes after `shift.filled`.

- [ ] **Step 5: Commit**

```bash
git add src/domain/db.ts src/coordination/events.ts src/sim/persona.ts src/eval/contracts.ts src/rules/time.ts
git add test/coordination/event-store.test.ts test/sim/persona-timeout.test.ts test/eval/contracts.test.ts test/domain/time.test.ts
git commit -m "fix: commit guard, persona timeout, FILLED_CLAIM matches booking claims only (R3), exact quiet-window maths" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Shared contract: `source`, `spend_ceiling`, follow-up `toId`, `boardAt` order (C10), linear fold

**Files:**
- Modify:
  - `src/shared/events.ts`: `EscalationReason` and the `campaign.created` and `followup.planned` bodies.
  - `src/shared/board-reducer.ts`: `BoardState`, `initialBoardState`, `ESCALATION_TEXT`, `mapLane`, `reduceBoard`, `foldEvents` and `boardAt`.
  - `src/shared/api.ts`: `CampaignSummary` and `StreamSnapshot`.
  - `src/web/campaigns.ts`: `summarize`.
  - `src/web/sse.ts`: the snapshot.
  - `src/coordination/campaign.ts`: `CoordinatorDeps.source`, `open()`, and the `toId` in `filled()` and `planHoldEnded()`.
- Minimal web compile fixes (this task's whole web footprint):
  - `web/src/board/words.ts`: one `ESCALATION_WORD` entry.
  - `web/test/panels.test.tsx`: `ESCALATION_REASONS`, and the `toMatchObject` list.
  - `source: "sim"` on the `StreamSnapshot` literals in:
    - `web/test/approval.test.tsx:562`;
    - `web/test/board-page.test.tsx:14`;
    - `web/test/error-boundary.test.tsx:57`;
    - `web/test/stream.test.ts:8`;
    - `web/test/titles.test.tsx:24`.
- Test: `test/shared/board-fold.test.ts`

**Interfaces:**
- **Produces, in `src/shared/events.ts`:**
  - `type CampaignSource = "sim" | "live"`, exported;
  - `campaign.created.source?: CampaignSource`;
  - `EscalationReason` gains `"spend_ceiling"`;
  - `followup.planned.toId?: string`: the caregiver id for callback, replacement and hold_released, and the `client_contacts` id for family.
- **Produces, in `src/shared/board-reducer.ts`:** `BoardState.source: CampaignSource`, default `"sim"`.
- **Produces, in `src/shared/api.ts`:** `CampaignSummary.source: CampaignSource` and `StreamSnapshot.source: CampaignSource`.
- **Produces, in `src/coordination/campaign.ts`:** `CoordinatorDeps.source?: CampaignSource`, default `"sim"`.

- [ ] **Step 1: Write the failing test**

`test/shared/board-fold.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { boardAt, foldEvents, initialBoardState, reduceBoard } from "../../src/shared/board-reducer.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { answer, harness } from "../coordination/harness.js";

async function run() {
  const h = harness({ scripts: { cg_minh: answer() } });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  return { h, id, events: h.events.forCampaign(id) };
}

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
};

describe("board fold", () => {
  it("defaults source to sim and carries a live source from campaign.created", async () => {
    const { events } = await run();
    expect(foldEvents(events).source).toBe("sim");
    const live = events.map((e) => (e.type === "campaign.created" ? { ...e, source: "live" as const } : e));
    expect(foldEvents(live).source).toBe("live");
  });

  it("boardAt folds the id-ordered prefix up to the first event after `at` (C10)", async () => {
    const { events } = await run();
    const [a, b, c] = events;
    const skewed: CampaignEvent[] = [a!, { ...b!, at: "2026-12-10T10:09:00.000Z" }, { ...c!, at: "2026-12-10T10:03:00.000Z" }];
    expect(boardAt(skewed, "2026-12-10T10:05:00.000Z").lastEventId).toBe(a!.id);
  });

  it("folds like step-by-step reduceBoard, never mutates its input, and stays linear", async () => {
    const { events, h, id } = await run();
    const minh = h.attemptOf(id, "Minh");
    const last = events.at(-1)!;
    const turns = Array.from({ length: 20_000 }, (_, i) => ({
      id: last.id + 1 + i, sandboxId: "demo", campaignId: id, at: last.at, type: "attempt.turn",
      attemptId: minh, speaker: i % 2 ? "agent" : "person", text: `turn ${i}`, interrupted: false,
    }) as CampaignEvent);
    const all = [...events, ...turns];
    const t0 = Date.now();
    const folded = foldEvents(all, deepFreeze(initialBoardState()));
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(folded).toEqual(all.reduce(reduceBoard, initialBoardState()));
    expect(() => reduceBoard(deepFreeze(foldEvents(events)), turns[0]!)).not.toThrow();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run test/shared/board-fold.test.ts`

Expected: FAIL. `source` is undefined, and `boardAt` returns a later `lastEventId`.

- [ ] **Step 3: Implement**

In `src/shared/events.ts`:
```ts
export type EscalationReason =
  | "timer" | "waves_exhausted" | "no_candidates" | "safety" | "request" | "shift_already_started" | "shift_started" | "approval_pending"
  /** Another wave would pass the day's call budget or the campaign's cap (spec §2.7). */
  | "spend_ceiling";
/** Simulated (fake legs, AI-played caregivers) or real phone calls; the web labels runs by it (spec §3.7). */
export type CampaignSource = "sim" | "live";
```
In the `EventBody` union, replace these two members:
```ts
  | { type: "campaign.created"; shift: ShiftHero; callout: CalloutHero; rulesVersion: number; mode: ApprovalModeName; escalateAt: string; tz: string; source?: CampaignSource }
  | { type: "followup.planned"; kind: FollowupKind; to: string; line: string; /** Who is called: a caregiver id, or a client_contacts id for family. */ toId?: string }
```
In `src/shared/board-reducer.ts`:
- Import `CampaignSource`.
- Add `source: CampaignSource;` to `BoardState`, after `sandboxId`.
- Add `source: "sim",` to `initialBoardState()`.
- Add `spend_ceiling: "The day's call budget is used up; escalated to the scheduler.",` to `ESCALATION_TEXT`.
- In `case "campaign.created"`, add `source: e.source ?? "sim",` to the spread.

Then replace `mapLane`, the opening of `reduceBoard`, `foldEvents` and `boardAt`:
```ts
/** Private to foldEvents: the intermediate states of one fold are never seen outside it, so it may write in place. */
interface FoldScratch { index: Map<string, number> }

function mapLaneWith(s: BoardState, attemptId: string, f: (l: Lane) => Lane, own: FoldScratch | null): Lane[] {
  if (!own) return s.lanes.map((l) => (l.attemptId === attemptId ? f(l) : l));
  let i = own.index.get(attemptId);
  if (i === undefined || s.lanes[i]?.attemptId !== attemptId) {
    i = s.lanes.findIndex((l) => l.attemptId === attemptId);
    if (i < 0) return s.lanes;
    own.index.set(attemptId, i);
  }
  s.lanes[i] = f(s.lanes[i]!);
  return s.lanes;
}

/** Applies one event. Pure: returns a new state and never mutates the input. Duplicate or older event ids are ignored. */
export function reduceBoard(state: BoardState, e: CampaignEvent): BoardState {
  return step(state, e, null);
}

function step(state: BoardState, e: CampaignEvent, own: FoldScratch | null): BoardState {
  if (e.id <= state.lastEventId) return state;
  if (state.campaignId !== null && e.campaignId !== state.campaignId) return state;
  let s: BoardState = { ...state, lastEventId: e.id, asOf: e.at, campaignId: e.campaignId, sandboxId: e.sandboxId };
  if (isTerminal(state.status) && STATUS_EVENTS.includes(e.type)) return s;
  // Inside foldEvents (own !== null) the timeline and lanes arrays belong to this fold: append and replace in place (O(1)).
  const line = (text: string) => {
    const entry = { eventId: e.id, at: e.at, text };
    if (own) s.timeline.push(entry);
    else s = { ...s, timeline: [...s.timeline, entry] };
  };
  const mapLane = (st: BoardState, attemptId: string, f: (l: Lane) => Lane) => mapLaneWith(st, attemptId, f, own);
  const name = (attemptId: string | null) => laneOf(s, attemptId)?.firstName ?? "The caregiver";
```
The old body continues unchanged, from `switch (e.type) {` through `return s;`. Its `mapLane(s, …)` calls now resolve to the closure. Then:
```ts
export function foldEvents(events: readonly CampaignEvent[], from: BoardState = initialBoardState()): BoardState {
  const own: FoldScratch = { index: new Map() };
  let s: BoardState = { ...from, timeline: [...from.timeline], lanes: [...from.lanes] };
  for (const e of [...events].sort((a, b) => a.id - b.id)) s = step(s, e, own);
  return s;
}

/** The Board as it looked at `at` (replay): the id-ordered events up to the first one after `at` (C10). */
export function boardAt(events: readonly CampaignEvent[], at: string): BoardState {
  const t = Date.parse(at);
  const sorted = [...events].sort((a, b) => a.id - b.id);
  const cut = sorted.findIndex((e) => Date.parse(e.at) > t);
  return foldEvents(cut < 0 ? sorted : sorted.slice(0, cut));
}
```
In `src/shared/api.ts`, import `CampaignSource` and add the same field to both `CampaignSummary` and `StreamSnapshot`:
```ts
  /** "live" for real phone calls; the web labels the run by it (spec §3.7). */
  source: CampaignSource;
```
In `src/web/campaigns.ts`, add `source: b.source,` to `summarize`.

In `src/web/sse.ts`, the snapshot becomes:
```ts
      const snapshot: StreamSnapshot = { board, serverNow: now().toISOString(), canApprove: deps.canApprove(), source: board.source };
```
In `src/coordination/campaign.ts`:
- Import `CampaignSource`.
- Add to `CoordinatorDeps`: `/** "live" on real Twilio calls. Default "sim". */ source?: CampaignSource;`.
- In `open()`'s `campaign.created` emit, add `source: this.d.source ?? "sim",`.
- In `filled()`, add `toId` to the three emits:
  - replacement: `toId: i.caregiverId`;
  - family: `toId: policies.family.contactId`;
  - callback: `toId: tx.row.calloutCaregiverId`.
- In `planHoldEnded()`: `toId: caregiverId`.

Web compile fixes:
- `web/src/board/words.ts`: add `spend_ceiling: "Today's call budget is used up",` after the `approval_pending` entry.
- `web/test/panels.test.tsx`: add `spend_ceiling: true,` to `ESCALATION_REASONS`, and `spend_ceiling: "Today's call budget is used up",` to the `toMatchObject` list.
- Add `source: "sim"` to each of the five `StreamSnapshot` literals listed under Files. For example, `web/test/stream.test.ts:8` becomes:

```ts
const snap = (n: number, serverNow = "2026-12-10T10:02:05.000Z"): StreamSnapshot => ({ board: foldEvents(events.slice(0, n)), serverNow, canApprove: false, source: "sim" });
```

- [ ] **Step 4: Run the tests and the typecheck**

Run: `npx vitest run test/shared test/web test/coordination && npm run typecheck && npx vitest run --root web`

Expected: PASS. If `npm run typecheck` names any other literal that lacks `source`, add `source: "sim"` to exactly that literal and to nothing else.

- [ ] **Step 5: Commit**

```bash
git add src/shared/events.ts src/shared/board-reducer.ts src/shared/api.ts src/web/campaigns.ts src/web/sse.ts src/coordination/campaign.ts test/shared/board-fold.test.ts
git add web/src/board/words.ts web/test/panels.test.tsx web/test/approval.test.tsx web/test/board-page.test.tsx web/test/error-boundary.test.tsx web/test/stream.test.ts web/test/titles.test.tsx
git commit -m "feat(shared): source sim|live, spend_ceiling, follow-up toId, boardAt prefix fold (C10), linear fold" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Schema: role and kind rebuilds, consent columns, `twilio_events`, `followups`, per-sandbox spend, indexed `lastRealCallAt`

**Files:**
- Modify `db/schema.sql`:
  - tables `sandboxes`, `caregivers`, `calls`, `spend`;
  - new tables `twilio_events`, `campaign_spend`, `followups`.
- Modify `src/domain/db.ts`:
  - generic `rebuildIfOld`;
  - `addColumns` returns the added names;
  - migrate order;
  - consent backfill;
  - `REAL_SID_GLOB` index.
- Modify `src/domain/types.ts`: `Role`, `SandboxKind` and `CallRecord`.
- Modify `src/domain/repo.ts`:
  - `createCall`, `getCall`, `endCall`;
  - `lastRealCallAt`;
  - `addSpend`, `spendForDay`;
  - new `sandboxKind`, `campaignSpend`, `recordTwilioEvent`.
- Modify `db/seed.ts`: record consent for seeded caregivers.
- Modify `test/web/status.test.ts` and `test/domain/repo.test.ts`: callers of the new `addSpend` signature.
- Test: `test/domain/schema-2b.test.ts`

**Interfaces:**
- Produces:
  - `type SandboxKind = "demo" | "judge" | "agency"`;
  - `Role = "callout" | "candidate" | "scheduler" | "family" | "followup"`;
  - `CallRecord` gains `attemptId: string | null` and `followupId: number | null`;
  - `repo.createCall(c: Omit<CallRecord, "id" | "attemptId" | "followupId"> & { attemptId?: string | null; followupId?: number | null; now: Date }): string`;
  - `repo.endCall(id, reason, now): boolean` (true when this call ended it);
  - `repo.sandboxKind(id): SandboxKind | null`;
  - `repo.addSpend(i: { sandboxId: string; day: string; twilioUsd: number; llmUsd: number; campaignId?: string | null }): void`;
  - `repo.spendForDay(day: string, sandboxId?: string)`;
  - `repo.campaignSpend(campaignId): number`;
  - `repo.recordTwilioEvent(callSid: string, event: string, at: Date): boolean` (true when new);
  - `REAL_SID_GLOB` exported from `src/domain/db.ts`.

- [ ] **Step 1: Write the failing test**

`test/domain/schema-2b.test.ts`:
```ts
import { mkdtempSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb, REAL_SID_GLOB } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const realSid = (n: number) => `CA${n.toString(16).padStart(32, "0")}`;

describe("Plan 2b schema", () => {
  it("allows the new call roles, the agency sandbox kind and per-sandbox spend", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const repo = new Repo(db);
    for (const role of ["family", "followup"] as const) {
      const id = repo.createCall({ sandboxId: "demo", callSid: `CA-${role}`, role, direction: "outbound", personId: null, from: null, to: null, now: NOW });
      expect(repo.getCall(id)).toMatchObject({ role, attemptId: null, followupId: null });
    }
    db.prepare("INSERT INTO sandboxes (id, kind, created_at) VALUES ('ag1', 'agency', ?)").run(NOW.toISOString());
    expect(repo.sandboxKind("ag1")).toBe("agency");
    expect(repo.sandboxKind("demo")).toBe("demo");
    repo.addSpend({ sandboxId: "demo", day: "2026-12-10", twilioUsd: 0.5, llmUsd: 0.1, campaignId: "camp_x" });
    repo.addSpend({ sandboxId: "ag1", day: "2026-12-10", twilioUsd: 0.25, llmUsd: 0 });
    expect(repo.spendForDay("2026-12-10")).toEqual({ twilioUsd: 0.75, llmUsd: 0.1 });
    expect(repo.spendForDay("2026-12-10", "ag1")).toEqual({ twilioUsd: 0.25, llmUsd: 0 });
    expect(repo.campaignSpend("camp_x")).toBeCloseTo(0.6);
  });

  it("records consent for seeded caregivers", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    expect(db.prepare("SELECT consent_at, consent_source FROM caregivers WHERE id = 'cg_minh'").get()).toEqual({ consent_at: NOW.toISOString(), consent_source: "seed" });
  });

  it("stores each Twilio callback once and ends a call once", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const repo = new Repo(db);
    expect(repo.recordTwilioEvent(realSid(1), "status:ringing", NOW)).toBe(true);
    expect(repo.recordTwilioEvent(realSid(1), "status:ringing", NOW)).toBe(false);
    const id = repo.createCall({ sandboxId: "demo", callSid: realSid(2), role: "candidate", direction: "outbound", personId: "cg_minh", from: null, to: null, attemptId: "att_1", now: NOW });
    expect(repo.getCall(id)?.attemptId).toBe("att_1");
    expect(repo.endCall(id, "completed", NOW)).toBe(true);
    expect(repo.endCall(id, "again", NOW)).toBe(false);
  });

  it("reads lastRealCallAt from one indexed row", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const repo = new Repo(db);
    repo.createCall({ sandboxId: "demo", callSid: "CA1", role: "callout", direction: "inbound", personId: null, from: null, to: null, now: new Date("2026-12-10T11:00:00Z") });
    repo.createCall({ sandboxId: "demo", callSid: realSid(3), role: "callout", direction: "inbound", personId: null, from: null, to: null, now: new Date("2026-12-10T10:30:00Z") });
    expect(repo.lastRealCallAt()?.toISOString()).toBe("2026-12-10T10:30:00.000Z");
    const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT started_at FROM calls WHERE call_sid GLOB '${REAL_SID_GLOB}' ORDER BY started_at DESC LIMIT 1`).all() as { detail: string }[];
    expect(plan.map((p) => p.detail).join(" ")).toContain("calls_real_started");
  });

  it("upgrades a Plan 2a database, keeping its rows", () => {
    const path = join(mkdtempSync(join(tmpdir(), "covered-schema-")), "old.db");
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE sandboxes (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('demo','judge')), created_at TEXT NOT NULL, expires_at TEXT);
      CREATE TABLE calls (id TEXT PRIMARY KEY, sandbox_id TEXT NOT NULL REFERENCES sandboxes(id), call_sid TEXT UNIQUE,
        role TEXT NOT NULL CHECK (role IN ('callout','candidate','scheduler')), direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
        person_id TEXT, from_number TEXT, to_number TEXT, started_at TEXT NOT NULL, ended_at TEXT, end_reason TEXT);
      CREATE TABLE spend (day TEXT PRIMARY KEY, twilio_est REAL NOT NULL DEFAULT 0, llm_est REAL NOT NULL DEFAULT 0);
      INSERT INTO sandboxes VALUES ('demo', 'demo', '2026-12-01T00:00:00Z', NULL);
      INSERT INTO calls (id, sandbox_id, call_sid, role, direction, started_at) VALUES ('call_old', 'demo', 'CA9', 'callout', 'inbound', '2026-12-01T00:00:00Z');
      INSERT INTO spend VALUES ('2026-12-01', 1.5, 0.5);`);
    old.close();
    const db = openDb(path);
    const repo = new Repo(db);
    expect(repo.getCall("call_old")).toMatchObject({ role: "callout", callSid: "CA9", attemptId: null });
    expect(repo.spendForDay("2026-12-01")).toEqual({ twilioUsd: 1.5, llmUsd: 0.5 });
    expect(repo.spendForDay("2026-12-01", "_unattributed")).toEqual({ twilioUsd: 1.5, llmUsd: 0.5 });
    db.prepare("UPDATE sandboxes SET kind = 'agency' WHERE id = 'demo'").run();
    repo.createCall({ sandboxId: "demo", callSid: "CA10", role: "family", direction: "outbound", personId: null, from: null, to: null, now: NOW });
    db.close();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run test/domain/schema-2b.test.ts`

Expected: FAIL. `REAL_SID_GLOB` is not exported, and `CHECK constraint failed: role IN ...`.

- [ ] **Step 3: Implement the schema**

`db/schema.sql`:
- Replace the four table definitions as shown below (keep their positions).
- Add the new tables at the end of the file.
```sql
CREATE TABLE IF NOT EXISTS sandboxes (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('demo','judge','agency')),
  created_at TEXT NOT NULL,
  expires_at TEXT
);
```
In `caregivers`, the last line `allergies TEXT NOT NULL DEFAULT '[]'` becomes these four lines (the table's closing `);` stays):
```sql
  allergies TEXT NOT NULL DEFAULT '[]',
  consent_at TEXT,
  consent_source TEXT,
  opted_out_at TEXT
```
```sql
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  call_sid TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('callout','candidate','scheduler','family','followup')),
  direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
  person_id TEXT,
  from_number TEXT,
  to_number TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  end_reason TEXT,
  attempt_id TEXT,
  followup_id INTEGER
);
CREATE TABLE IF NOT EXISTS spend (
  sandbox_id TEXT NOT NULL DEFAULT '_unattributed',
  day TEXT NOT NULL,
  twilio_est REAL NOT NULL DEFAULT 0,
  llm_est REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (sandbox_id, day)
);
-- One row per (CallSid, callback event): replays of a Twilio webhook change nothing (spec §2.4).
CREATE TABLE IF NOT EXISTS twilio_events (
  call_sid TEXT NOT NULL,
  event TEXT NOT NULL,
  at TEXT NOT NULL,
  UNIQUE (call_sid, event)
);
-- Estimated spend per campaign, for the per-campaign cap (spec §2.7).
CREATE TABLE IF NOT EXISTS campaign_spend (
  campaign_id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  twilio_est REAL NOT NULL DEFAULT 0,
  llm_est REAL NOT NULL DEFAULT 0
);
-- Calls owed after a decision, keyed by the event that planned them: consumed exactly once (spec §2.6).
CREATE TABLE IF NOT EXISTS followups (
  event_id INTEGER PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('family','callback','replacement','hold_released','scheduler')),
  to_id TEXT,
  to_name TEXT NOT NULL,
  line TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('planned','dialing','done','no_answer','skipped','expired','failed')),
  call_sid TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- At most one scheduler call per campaign, whichever escalation or partial offer planned it first.
CREATE UNIQUE INDEX IF NOT EXISTS followups_one_scheduler_call ON followups(campaign_id) WHERE kind = 'scheduler';
```

- [ ] **Step 4: Implement migration, types and repo**

In `src/domain/db.ts`:
- `addColumns` returns `string[]`: push each added name and return the list.
- Replace `rebuildCampaignsIfOld` with a generic rebuild plus a thin campaigns wrapper, and extend `migrate`:
```ts
/** "CA" + 32 lowercase hex: a real Twilio Call SID. SIM, test and fake SIDs never match (status page). */
export const REAL_SID_GLOB = `CA${"[0-9a-f]".repeat(32)}`;

/**
 * SQLite cannot alter a CHECK constraint or a primary key, so a table whose stored DDL lacks `marker` is rebuilt from the
 * DDL in schema.sql, keeping every row (shared columns copied; new columns take their defaults). Foreign keys are off during
 * the swap, as SQLite's table-rebuild procedure requires; references resolve to the new table by name.
 */
function rebuildIfOld(db: Db, table: string, marker: string): void {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { sql: string } | undefined;
  if (!row || row.sql.includes(marker)) return;
  const ddl = new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]*?\\n\\);`).exec(SCHEMA)?.[0];
  if (!ddl) throw new Error(`${table} DDL not found in schema.sql`);
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    inTransaction(db, () => {
      db.exec(ddl.replace(`CREATE TABLE IF NOT EXISTS ${table}`, `CREATE TABLE ${table}_v2`));
      const newCols = columns(db, `${table}_v2`);
      const shared = columns(db, table).filter((c) => newCols.includes(c)).join(", ");
      db.exec(`INSERT INTO ${table}_v2 (${shared}) SELECT ${shared} FROM ${table}`);
      db.exec(`DROP TABLE ${table}`);
      db.exec(`ALTER TABLE ${table}_v2 RENAME TO ${table}`);
    });
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

function rebuildCampaignsIfOld(db: Db): void {
  rebuildIfOld(db, "campaigns", "PENDING_APPROVAL");
  db.exec("DROP INDEX IF EXISTS campaigns_one_active_per_shift");
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS campaigns_one_open_per_shift ON campaigns(shift_id) WHERE status IN ${ACTIVE_STATUSES_SQL}`);
}
```
In `migrate`, add (and keep everything already there):
```ts
  const consentAdded = addColumns(db, "caregivers", { consent_at: "TEXT", consent_source: "TEXT", opted_out_at: "TEXT" });
  rebuildIfOld(db, "sandboxes", "'agency'");
  rebuildIfOld(db, "calls", "'family'");
  rebuildIfOld(db, "spend", "sandbox_id");
  rebuildCampaignsIfOld(db);
  // Seeded demo and judge rosters are fictional people: when the consent columns first appear, their consent is the seed's.
  // Agency rosters never get a backfilled consent (spec §2.7, §8 TCPA).
  if (consentAdded.includes("consent_at")) {
    db.exec(`UPDATE caregivers SET consent_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), consent_source = 'seed'
      WHERE consent_at IS NULL AND sandbox_id IN (SELECT id FROM sandboxes WHERE kind IN ('demo','judge'))`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS calls_real_started ON calls(started_at) WHERE call_sid GLOB '${REAL_SID_GLOB}'`);
```
(Remove the old standalone `rebuildCampaignsIfOld(db);` call so it runs once, in this order.)

In `src/domain/types.ts`:
```ts
export type Role = "callout" | "candidate" | "scheduler" | "family" | "followup";
export type SandboxKind = "demo" | "judge" | "agency";
```
`CallRecord` gains `attemptId: string | null;` and `followupId: number | null;`.

In `src/domain/repo.ts` (import `REAL_SID_GLOB` and `SandboxKind`):
```ts
  sandboxKind(id: string): SandboxKind | null {
    const r = this.db.prepare("SELECT kind FROM sandboxes WHERE id = ?").get(id) as { kind: SandboxKind } | undefined;
    return r?.kind ?? null;
  }

  createCall(c: Omit<CallRecord, "id" | "attemptId" | "followupId"> & { attemptId?: string | null; followupId?: number | null; now: Date }): string {
    const id = `call_${randomUUID()}`;
    this.db.prepare(`INSERT INTO calls (id, sandbox_id, call_sid, role, direction, person_id, from_number, to_number, started_at, attempt_id, followup_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, c.sandboxId, c.callSid, c.role, c.direction, c.personId, c.from, c.to, c.now.toISOString(),
      c.attemptId ?? null, c.followupId ?? null);
    return id;
  }
```
In `getCall`, add these to the returned object:
```ts
      attemptId: (r.attempt_id as string | null) ?? null,
      followupId: r.followup_id == null ? null : Number(r.followup_id),
```
Replace `endCall`, `lastRealCallAt`, `addSpend` and `spendForDay`, and add `campaignSpend` and `recordTwilioEvent`:
```ts
  /** First reason wins; returns true only for the call that ended it. */
  endCall(id: string, reason: string, now: Date): boolean {
    const r = this.db.prepare("UPDATE calls SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL").run(now.toISOString(), reason, id);
    return Number(r.changes) === 1;
  }

  /** Newest real Twilio call: one row from the calls_real_started partial index (spec §2.8 "Status"). */
  lastRealCallAt(): Date | null {
    const r = this.db.prepare(`SELECT started_at FROM calls WHERE call_sid GLOB '${REAL_SID_GLOB}' ORDER BY started_at DESC LIMIT 1`).get() as Row | undefined;
    return r ? new Date(String(r.started_at)) : null;
  }

  addSpend(i: { sandboxId: string; day: string; twilioUsd: number; llmUsd: number; campaignId?: string | null }): void {
    this.db.prepare(`INSERT INTO spend (sandbox_id, day, twilio_est, llm_est) VALUES (?, ?, ?, ?)
      ON CONFLICT(sandbox_id, day) DO UPDATE SET twilio_est = twilio_est + excluded.twilio_est, llm_est = llm_est + excluded.llm_est`)
      .run(i.sandboxId, i.day, i.twilioUsd, i.llmUsd);
    if (i.campaignId) {
      this.db.prepare(`INSERT INTO campaign_spend (campaign_id, sandbox_id, twilio_est, llm_est) VALUES (?, ?, ?, ?)
        ON CONFLICT(campaign_id) DO UPDATE SET twilio_est = twilio_est + excluded.twilio_est, llm_est = llm_est + excluded.llm_est`)
        .run(i.campaignId, i.sandboxId, i.twilioUsd, i.llmUsd);
    }
  }

  /** One sandbox's spend for a UTC day, or every sandbox's when sandboxId is omitted (the daily ceiling is global). */
  spendForDay(day: string, sandboxId?: string): { twilioUsd: number; llmUsd: number } {
    const r = (sandboxId === undefined
      ? this.db.prepare("SELECT SUM(twilio_est) t, SUM(llm_est) l FROM spend WHERE day = ?").get(day)
      : this.db.prepare("SELECT SUM(twilio_est) t, SUM(llm_est) l FROM spend WHERE day = ? AND sandbox_id = ?").get(day, sandboxId)) as Row | undefined;
    return { twilioUsd: Number(r?.t ?? 0), llmUsd: Number(r?.l ?? 0) };
  }

  campaignSpend(campaignId: string): number {
    const r = this.db.prepare("SELECT twilio_est + llm_est AS usd FROM campaign_spend WHERE campaign_id = ?").get(campaignId) as Row | undefined;
    return Number(r?.usd ?? 0);
  }

  /** Stores one Twilio callback; false when this (CallSid, event) was seen before (a replay). */
  recordTwilioEvent(callSid: string, event: string, at: Date): boolean {
    const r = this.db.prepare("INSERT OR IGNORE INTO twilio_events (call_sid, event, at) VALUES (?, ?, ?)").run(callSid, event, at.toISOString());
    return Number(r.changes) === 1;
  }
```
`realLatencyRows` keeps its JS filter but also uses the GLOB, replacing the `REAL_CALL_SID.test` filter: `WHERE ... AND c.call_sid GLOB '${REAL_SID_GLOB}'`. Delete the now-unused `REAL_CALL_SID` constant.

In `db/seed.ts` `seedSandbox`, after the caregiver insert loop, add:
```ts
    // Fictional demo people: consent is the seed's (spec §2.7). A real roster records consent at onboarding (Plan 3).
    db.prepare("UPDATE caregivers SET consent_at = ?, consent_source = 'seed' WHERE sandbox_id = ? AND kind = 'caregiver'").run(iso(opts.now), sb);
```
Callers of the old `addSpend(day, add)`: run `grep -rn "addSpend(" src test scripts`. Rewrite each one as `addSpend({ sandboxId: "demo", day, twilioUsd, llmUsd })`, keeping its numbers. For example, in `test/web/status.test.ts`: `repo.addSpend({ sandboxId: "demo", day: "2026-12-10", twilioUsd: 0.5, llmUsd: 0.15 })`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run test/domain test/web test/app test/server.test.ts && npm run typecheck`

Expected: PASS. A test that compares `getCall(...)` with `toEqual` now needs `attemptId: null, followupId: null`. Add exactly those two fields where the compiler or test names them.

- [ ] **Step 6: Commit**

```bash
git add db/schema.sql db/seed.ts src/domain/db.ts src/domain/types.ts src/domain/repo.ts test/domain/schema-2b.test.ts test/web/status.test.ts test/domain/repo.test.ts
git commit -m "feat(db): family/followup roles, agency kind, consent, twilio_events, followups, per-sandbox spend, indexed lastRealCallAt" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Consent gate and sandbox-scoped attempt reads

**Files:**
- Modify:
  - `src/rules/facts.ts`: `CaregiverFacts.callConsent?`
  - `src/domain/facts-loader.ts`: read `consent_at`
  - `src/rules/evaluate.ts`: line 60
  - `src/coordination/campaign.ts`: `optOut` sets `opted_out_at`
  - `src/domain/repo.ts`: `attemptOwner`, `attemptCampaign`, `bookingDetails` take `sandboxId`; new `attemptForCall`
  - `src/tools/candidate.ts`: `ownAttempt` and the two other callers
- Test: `test/domain/consent.test.ts`, `test/domain/sandbox-scope.test.ts`, `test/tools/candidate.test.ts` (callers updated)

**Interfaces:**
- Produces:
  - `CaregiverFacts.callConsent?: boolean`. `false` blocks dialing; `undefined` is treated as recorded, which keeps hand-built test facts valid.
  - `repo.attemptOwner(sandboxId: string, attemptId: string): string | null`
  - `repo.attemptCampaign(sandboxId: string, attemptId: string): string | null`
  - `repo.bookingDetails(sandboxId: string, attemptId: string)`
  - `repo.attemptForCall(sandboxId: string, attemptId: string): { attemptId: string; campaignId: string; caregiverId: string; firstName: string; status: string; rankReasons: string[] } | null`

- [ ] **Step 1: Write the failing tests**

`test/domain/consent.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { answer, harness } from "../coordination/harness.js";

describe("consent gate (spec §2.7)", () => {
  it("never dials a caregiver without recorded consent, and says why", async () => {
    const h = harness();
    h.db.prepare("UPDATE caregivers SET consent_at = NULL WHERE id = 'cg_minh'").run();
    const id = h.callout();
    await h.coord.start(id);
    const b = h.coord.board(id);
    expect(b.lanes.map((l) => l.firstName)).not.toContain("Minh");
    expect(b.excluded.find((x) => x.firstName === "Minh")?.reason).toBe("no recorded consent to AI calls");
  });

  it("records the opt-out time and stops calls at once", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4000);
    await h.coord.optOut({ attemptId: h.attemptOf(id, "Minh") });
    const row = h.db.prepare("SELECT calls_opt_in, opted_out_at FROM caregivers WHERE id = 'cg_minh'").get() as { calls_opt_in: number; opted_out_at: string };
    expect(row).toEqual({ calls_opt_in: 0, opted_out_at: h.clock.now().toISOString() });
  });
});
```
`test/domain/sandbox-scope.test.ts`:
```ts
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
    // Not id reads from a caller: status-page aggregates over real calls, and per-call turn bookkeeping keyed by a server-minted call id.
    const EXEMPT = new Set(["lastTurn", "latencyRows", "realLatencyRows", "recordTurn"]);
    const proto = Repo.prototype as unknown as Record<string, unknown>;
    const offenders = Object.getOwnPropertyNames(Repo.prototype)
      .filter((n) => n !== "constructor" && !EXEMPT.has(n))
      .filter((n) => { const src = String(proto[n]); return CHILD.test(src) && !/sandbox_id\s*=\s*\?/.test(src); });
    expect(offenders).toEqual([]);
  });
});
```
(The clock is not advanced, so Minh's attempt is still `dialing`.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/domain/consent.test.ts test/domain/sandbox-scope.test.ts`

Expected: FAIL.
- Minh is dialed.
- `opted_out_at` is null.
- `attemptOwner("other", …)` returns `cg_minh`.
- `attemptForCall` is not a function.

- [ ] **Step 3: Implement**

`src/rules/facts.ts`, in `CaregiverFacts` after `callsOptIn`:
```ts
  /** A recorded consent to AI calls (spec §2.7, TCPA). false blocks dialing; undefined (hand-built facts) counts as recorded. */
  callConsent?: boolean;
```
In `src/domain/facts-loader.ts`, where `callsOptIn` is mapped from `calls_opt_in`, add `callConsent: r.consent_at != null,`. Use the row variable name used there, and add `consent_at` to that SELECT's column list if it selects columns explicitly.

`src/rules/evaluate.ts` line 60 becomes:
```ts
    fixed("no_calls_opt_in", purpose !== "dial" ? null : !cg.callsOptIn ? "not opted in to calls" : cg.callConsent === false ? "no recorded consent to AI calls" : null),
```
`src/coordination/campaign.ts` `optOut`: replace the UPDATE with:
```ts
      this.d.db.prepare("UPDATE caregivers SET calls_opt_in = 0, opted_out_at = ? WHERE id = ?").run(tx.now.toISOString(), a.caregiverId);
```
In `src/domain/repo.ts`, replace the three reads and add `attemptForCall`:
```ts
  /** Who an offer call is for, or null if the attempt does not exist in this sandbox. */
  attemptOwner(sandboxId: string, attemptId: string): string | null {
    const r = this.db.prepare("SELECT a.caregiver_id FROM attempts a JOIN campaigns k ON k.id = a.campaign_id WHERE a.id = ? AND k.sandbox_id = ?")
      .get(attemptId, sandboxId) as { caregiver_id: string } | undefined;
    return r?.caregiver_id ?? null;
  }

  attemptCampaign(sandboxId: string, attemptId: string): string | null {
    const r = this.db.prepare("SELECT a.campaign_id FROM attempts a JOIN campaigns k ON k.id = a.campaign_id WHERE a.id = ? AND k.sandbox_id = ?")
      .get(attemptId, sandboxId) as { campaign_id: string } | undefined;
    return r?.campaign_id ?? null;
  }

  /** What the outbound-TwiML route and the candidate engine need about an offer call (spec §2.3), sandbox-scoped. */
  attemptForCall(sandboxId: string, attemptId: string): { attemptId: string; campaignId: string; caregiverId: string; firstName: string; status: string; rankReasons: string[] } | null {
    const r = this.db.prepare(`SELECT a.id, a.campaign_id, a.caregiver_id, a.status, a.rank_reasons, g.first_name
      FROM attempts a JOIN campaigns k ON k.id = a.campaign_id JOIN caregivers g ON g.id = a.caregiver_id
      WHERE a.id = ? AND k.sandbox_id = ?`).get(attemptId, sandboxId) as Row | undefined;
    if (!r) return null;
    return {
      attemptId: String(r.id), campaignId: String(r.campaign_id), caregiverId: String(r.caregiver_id), firstName: String(r.first_name),
      status: String(r.status), rankReasons: JSON.parse(String(r.rank_reasons)) as string[],
    };
  }
```
`bookingDetails(sandboxId: string, attemptId: string)` keeps its SQL, adds `AND k.sandbox_id = ?` to the WHERE clause, and runs with `.get(attemptId, sandboxId)`.

In `src/tools/candidate.ts`:
- `ownAttempt` uses `ctx.repo.attemptOwner(ctx.sandboxId, ctx.attemptId)`.
- `accept_shift` uses `ctx.repo.bookingDetails(ctx.sandboxId, own.attemptId)`.
- `note_availability` uses `ctx.repo.attemptCampaign(ctx.sandboxId, own.attemptId)`.
- `test/tools/candidate.test.ts` lines 65–74 become `repo.bookingDetails("demo", …)`.

Run `grep -rn "attemptOwner(\|attemptCampaign(\|bookingDetails(" src test scripts`. Every hit gets the sandbox argument first.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run test/domain test/tools test/rules test/coordination test/sim && npm run typecheck`

Expected: PASS. If the enumeration test names a method, add `AND k.sandbox_id = ?`, or `AND sandbox_id = ?` with a `sandboxId` parameter, to that method's SQL, and update its callers.

- [ ] **Step 5: Commit**

```bash
git add src/rules/facts.ts src/domain/facts-loader.ts src/rules/evaluate.ts src/coordination/campaign.ts src/domain/repo.ts src/tools/candidate.ts
git add test/domain/consent.test.ts test/domain/sandbox-scope.test.ts test/tools/candidate.test.ts
git commit -m "feat(domain): dial only with recorded consent, record opt-out time, sandbox-scope attempt reads" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Config, SpendGovernor and metered `/status`

**Files:**
- Modify: `src/config.ts` (engine settings of spec §5, derived `telephony` and `voiceModel`, `liveConfigProblems`)
- Create: `src/ops/spend.ts`
- Modify:
  - `src/shared/api.ts`: `StatusReport.spendToday.ceilingUsd: number | null`
  - `src/web/status.ts`: `buildStatus(repo, now, version, metered?)`
  - `src/server.ts`: the `/api/status` call
- Minimal web runtime fix: `web/src/status/use-status.ts` line 22 (`ceilingUsd` may be a number now).
- Test: `test/config.test.ts` (append), `test/ops/spend.test.ts`, `test/web/status.test.ts` (append), `web/test/status-parse.test.ts`

**Interfaces:**
- Produces:
  - `Config` gains these settings:
    - `TELEPHONY?`, `VOICE_MODEL?`, `MAX_LIVE_LEGS`;
    - `DAILY_SPEND_CEILING_USD`, `CAMPAIGN_SPEND_CAP_USD`;
    - `TWILIO_PRICE_PER_MIN_USD`, `TWILIO_AMD_PRICE_USD`;
    - `LLM_PRICE_IN_PER_MTOK`, `LLM_PRICE_OUT_PER_MTOK`;
    - `SESSION_SECRET?`.
  - `Config` also gains the derived `telephony: "twilio" | "fake"` and `voiceModel: string`.
  - `liveConfigProblems(config: Config): string[]`.
  - `SpendGovernor`, exported from `src/ops/spend.ts`.
  - `SpendPrices` and `pricesFrom(config)`, from the same file.
  - `type Admission = { ok: true } | { ok: false; reason: "daily_ceiling" | "campaign_cap" }`.
  - `buildStatus(repo, now, version, metered?: { ceilingUsd: number })`.

- [ ] **Step 1: Write the failing tests**

Append to `test/config.test.ts`:
```ts
import { liveConfigProblems } from "../src/config.js";

describe("Plan 2b settings", () => {
  it("defaults to fake telephony without a Twilio account, twilio with one, and keeps LLM_MODEL", () => {
    expect(loadConfig({}).telephony).toBe("fake");
    expect(loadConfig({ TWILIO_ACCOUNT_SID: "ACx" }).telephony).toBe("twilio");
    expect(loadConfig({ TWILIO_ACCOUNT_SID: "ACx", TELEPHONY: "fake" }).telephony).toBe("fake");
    expect(loadConfig({}).LLM_MODEL).toBe("claude-opus-5-5");
    expect(loadConfig({}).voiceModel).toBe("claude-opus-5-5");
    expect(loadConfig({ VOICE_MODEL: "claude-haiku-5-5" }).voiceModel).toBe("claude-haiku-5-5");
  });
  it("carries dated price defaults and spend limits", () => {
    const c = loadConfig({});
    expect([c.TWILIO_PRICE_PER_MIN_USD, c.TWILIO_AMD_PRICE_USD, c.LLM_PRICE_IN_PER_MTOK, c.LLM_PRICE_OUT_PER_MTOK]).toEqual([0.084, 0.0075, 4, 20]);
    expect([c.MAX_LIVE_LEGS, c.DAILY_SPEND_CEILING_USD, c.CAMPAIGN_SPEND_CAP_USD]).toEqual([6, 5, 1]);
  });
  it("names what is missing for real calls, without echoing secret values", () => {
    const problems = liveConfigProblems(loadConfig({ TWILIO_ACCOUNT_SID: "ACx", TWILIO_AUTH_TOKEN: "secret-token-value" }));
    expect(problems.join(" ")).toMatch(/PUBLIC_BASE_URL must be https/);
    expect(problems.join(" ")).toMatch(/TWILIO_PHONE_NUMBER/);
    expect(problems.join(" ")).not.toContain("secret-token-value");
    expect(liveConfigProblems(loadConfig({ TWILIO_ACCOUNT_SID: "ACx", TWILIO_AUTH_TOKEN: "t", TWILIO_PHONE_NUMBER: "+15550001111", PUBLIC_BASE_URL: "https://covered.example" }))).toEqual([]);
  });
});
```
`test/ops/spend.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { SpendGovernor } from "../../src/ops/spend.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const prices = { twilioPerMinUsd: 0.084, amdPerCallUsd: 0.0075, llmInPerMTokUsd: 4, llmOutPerMTokUsd: 20 };

function gov(ceiling = 5, cap = 1) {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  const repo = new Repo(db);
  return { repo, g: new SpendGovernor({ repo, clock: new ManualClock(NOW), prices, dailyCeilingUsd: ceiling, campaignCapUsd: cap }) };
}

describe("SpendGovernor", () => {
  it("bills Twilio per started minute plus AMD on answered calls, and tokens per million", () => {
    const { g } = gov();
    expect(g.recordCall({ sandboxId: "demo", campaignId: "c1", durationSec: 61, answered: true })).toBeCloseTo(2 * 0.084 + 0.0075);
    expect(g.recordCall({ sandboxId: "demo", campaignId: "c1", durationSec: 0, answered: false })).toBe(0);
    expect(g.recordLlm({ sandboxId: "demo", campaignId: "c1", inputTokens: 10_000, outputTokens: 1_000 })).toBeCloseTo(0.04 + 0.02);
    expect(g.today()).toMatchObject({ day: "2026-12-10", ceilingUsd: 5 });
    expect(g.today().totalUsd).toBeCloseTo(0.1755 + 0.06);
  });
  it("refuses a wave that would pass the daily ceiling or the campaign cap", () => {
    const { g } = gov(0.5, 0.3);
    expect(g.admitWave({ campaignId: "c1", legs: 3 })).toEqual({ ok: true }); // 3 × 0.0915 = 0.2745
    g.recordCall({ sandboxId: "demo", campaignId: "c1", durationSec: 60, answered: true }); // 0.0915
    expect(g.admitWave({ campaignId: "c1", legs: 3 })).toEqual({ ok: false, reason: "campaign_cap" });
    g.recordCall({ sandboxId: "demo", campaignId: "c2", durationSec: 240, answered: true }); // 0.3435
    expect(g.admitWave({ campaignId: "c3", legs: 1 })).toEqual({ ok: false, reason: "daily_ceiling" });
  });
});
```
Append to `test/web/status.test.ts` (it already imports `buildStatus`, `Repo` and the seeded `repo`):
```ts
it("reports metered spend with its ceiling when a governor runs", () => {
  repo.addSpend({ sandboxId: "demo", day: "2026-12-10", twilioUsd: 0.5, llmUsd: 0.15 });
  const s = buildStatus(repo, new Date("2026-12-10T12:00:00Z"), "x", { ceilingUsd: 5 });
  expect(s.spendMetered).toBe(true);
  expect(s.spendToday).toEqual({ day: "2026-12-10", twilioUsd: 0.5, llmUsd: 0.15, totalUsd: 0.65, ceilingUsd: 5 });
});
```
`web/test/status-parse.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { parseStatus } from "../src/status/use-status";

const body = (ceilingUsd: unknown) => ({
  version: "1", lastRealCallAt: null, lastSelfCheck: null, latencyP50Ms24h: null, latencyTurns24h: 0, spendMetered: true,
  spendToday: { day: "2026-12-10", twilioUsd: 0, llmUsd: 0, totalUsd: 0, ceilingUsd },
});

describe("parseStatus ceiling", () => {
  it("accepts a numeric ceiling or null, and rejects anything else", () => {
    expect(parseStatus(body(5))?.spendToday.ceilingUsd).toBe(5);
    expect(parseStatus(body(null))?.spendToday.ceilingUsd).toBeNull();
    expect(parseStatus(body("5"))).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/config.test.ts test/ops/spend.test.ts test/web/status.test.ts web/test/status-parse.test.ts`

Expected: FAIL. `telephony` is undefined, `src/ops/spend.ts` is not found, `spendMetered` is false, and the numeric ceiling is rejected.

- [ ] **Step 3: Implement config**

In `src/config.ts`, add to `Env`:
```ts
  /** twilio: real calls through TwilioDialer; fake: FakeDialer + AI-played caregivers. Default: twilio when TWILIO_ACCOUNT_SID is set. */
  TELEPHONY: z.enum(["twilio", "fake"]).optional(),
  /** Model for live voice turns (spec §2.9); unset means LLM_MODEL. Changing it is the owner's call. */
  VOICE_MODEL: z.string().min(1).optional(),
  MAX_LIVE_LEGS: z.coerce.number().int().min(1).max(50).default(6),
  DAILY_SPEND_CEILING_USD: z.coerce.number().min(0).default(5),
  CAMPAIGN_SPEND_CAP_USD: z.coerce.number().min(0).default(1),
  // Prices (spec ruling 13), read 2026-12-10. Twilio, https://www.twilio.com/en-us/voice/pricing/us: outbound $0.0140/min
  // + ConversationRelay $0.07/min = $0.084/min (inbound $0.0085 + $0.07 is lower; the outbound figure is used for both);
  // AMD $0.0075 per call. Anthropic, https://platform.claude.com/docs/en/about-claude/pricing: Opus 5.5 $4 in / $20 out per MTok.
  TWILIO_PRICE_PER_MIN_USD: z.coerce.number().min(0).default(0.084),
  TWILIO_AMD_PRICE_USD: z.coerce.number().min(0).default(0.0075),
  LLM_PRICE_IN_PER_MTOK: z.coerce.number().min(0).default(4),
  LLM_PRICE_OUT_PER_MTOK: z.coerce.number().min(0).default(20),
  /** Signs staff session cookies (web track). Secret: only in .env / Fly secrets. */
  SESSION_SECRET: z.string().min(32).optional(),
```
The `Config` type becomes `z.infer<typeof Env> & { wsUrl: string; baseUrl: string; telephony: "twilio" | "fake"; voiceModel: string }`. `loadConfig` returns `{ ...parsed, baseUrl, wsUrl, telephony: parsed.TELEPHONY ?? (parsed.TWILIO_ACCOUNT_SID ? "twilio" : "fake"), voiceModel: parsed.VOICE_MODEL ?? parsed.LLM_MODEL }`. Then add:
```ts
/** What stops real calls from working; empty when TELEPHONY=twilio can start. Names settings, never their values. */
export function liveConfigProblems(config: Config): string[] {
  const out: string[] = [];
  if (!config.baseUrl.startsWith("https://")) out.push("PUBLIC_BASE_URL must be https for real calls: Twilio fetches TwiML and opens the relay WebSocket (wss) from it.");
  if (!config.TWILIO_ACCOUNT_SID) out.push("TWILIO_ACCOUNT_SID is empty.");
  if (!config.TWILIO_AUTH_TOKEN) out.push("TWILIO_AUTH_TOKEN is empty: every Twilio webhook would be rejected.");
  if (!/^\+[1-9]\d{6,14}$/.test(config.TWILIO_PHONE_NUMBER)) out.push("TWILIO_PHONE_NUMBER must be the Twilio number in E.164, e.g. +15550001111.");
  if (!config.VALIDATE_TWILIO_SIGNATURE) out.push("VALIDATE_TWILIO_SIGNATURE must stay true for real calls.");
  return out;
}
```

- [ ] **Step 4: Implement the governor and status**

`src/ops/spend.ts`:
```ts
import type { Config } from "../config.js";
import type { Repo } from "../domain/repo.js";
import type { Clock } from "../shared/clock.js";

export interface SpendPrices { twilioPerMinUsd: number; amdPerCallUsd: number; llmInPerMTokUsd: number; llmOutPerMTokUsd: number }
export type Admission = { ok: true } | { ok: false; reason: "daily_ceiling" | "campaign_cap" };

export function pricesFrom(c: Config): SpendPrices {
  return { twilioPerMinUsd: c.TWILIO_PRICE_PER_MIN_USD, amdPerCallUsd: c.TWILIO_AMD_PRICE_USD, llmInPerMTokUsd: c.LLM_PRICE_IN_PER_MTOK, llmOutPerMTokUsd: c.LLM_PRICE_OUT_PER_MTOK };
}

/**
 * Estimates and records what real calls cost, per sandbox, day (UTC) and campaign, and refuses new waves past the daily
 * ceiling (global across sandboxes) or the per-campaign cap (spec §2.7). Calls already in flight always finish.
 * Estimates from config prices with a dated source, never invented (ruling 13); /status says "estimate".
 */
export class SpendGovernor {
  constructor(private readonly o: { repo: Repo; clock: Clock; prices: SpendPrices; dailyCeilingUsd: number; campaignCapUsd: number }) {}

  get ceilingUsd(): number { return this.o.dailyCeilingUsd; }

  private day(): string { return this.o.clock.now().toISOString().slice(0, 10); }

  today(): { day: string; twilioUsd: number; llmUsd: number; totalUsd: number; ceilingUsd: number } {
    const day = this.day();
    const s = this.o.repo.spendForDay(day);
    return { day, twilioUsd: s.twilioUsd, llmUsd: s.llmUsd, totalUsd: s.twilioUsd + s.llmUsd, ceilingUsd: this.o.dailyCeilingUsd };
  }

  /** A finished leg: voice is billed per started minute; AMD once per answered call. Returns the estimate in USD. */
  recordCall(i: { sandboxId: string; campaignId: string | null; durationSec: number; answered: boolean }): number {
    const usd = Math.ceil(Math.max(0, i.durationSec) / 60) * this.o.prices.twilioPerMinUsd + (i.answered ? this.o.prices.amdPerCallUsd : 0);
    if (usd > 0) this.o.repo.addSpend({ sandboxId: i.sandboxId, day: this.day(), twilioUsd: usd, llmUsd: 0, campaignId: i.campaignId });
    return usd;
  }

  recordLlm(i: { sandboxId: string; campaignId: string | null; inputTokens: number; outputTokens: number }): number {
    const usd = (i.inputTokens * this.o.prices.llmInPerMTokUsd + i.outputTokens * this.o.prices.llmOutPerMTokUsd) / 1_000_000;
    if (usd > 0) this.o.repo.addSpend({ sandboxId: i.sandboxId, day: this.day(), twilioUsd: 0, llmUsd: usd, campaignId: i.campaignId });
    return usd;
  }

  /** A new wave of `legs` calls, priced at one answered minute each, must fit under both limits. */
  admitWave(i: { campaignId: string; legs: number }): Admission {
    const next = i.legs * (this.o.prices.twilioPerMinUsd + this.o.prices.amdPerCallUsd);
    if (this.today().totalUsd + next > this.o.dailyCeilingUsd) return { ok: false, reason: "daily_ceiling" };
    if (this.o.repo.campaignSpend(i.campaignId) + next > this.o.campaignCapUsd) return { ok: false, reason: "campaign_cap" };
    return { ok: true };
  }
}
```
In `src/shared/api.ts`, the `StatusReport` `spendToday` field becomes `ceilingUsd: number | null`. In `src/web/status.ts`:
```ts
export function buildStatus(repo: Repo, now: Date, version: string, metered?: { ceilingUsd: number }): StatusReport {
```
Its body sets `ceilingUsd: metered?.ceilingUsd ?? null` and `spendMetered: metered !== undefined`. Replace the Plan-2a comment with `// Metered once a SpendGovernor records spend (Plan 2b); without one the zeros above were never measured.`.

`src/server.ts`:
- `buildServer` deps gain `spend?: SpendGovernor`.
- The route becomes `app.get("/api/status", async () => buildStatus(repo, deps.now?.() ?? new Date(), version, deps.spend ? { ceilingUsd: deps.spend.ceilingUsd } : undefined));`.

In `web/src/status/use-status.ts` line 22, replace `sp.ceilingUsd === null` with `(sp.ceilingUsd === null || isNum(sp.ceilingUsd))`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run test/config.test.ts test/ops test/web web/test/status-parse.test.ts && npm run typecheck`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/config.ts src/ops/spend.ts src/shared/api.ts src/web/status.ts src/server.ts web/src/status/use-status.ts
git add test/config.test.ts test/ops/spend.test.ts test/web/status.test.ts web/test/status-parse.test.ts
git commit -m "feat(ops): Plan 2b settings, SpendGovernor with dated prices, metered /status" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Metering hooks and the spend gate in the coordinator

**Files:**
- Modify:
  - `src/llm/types.ts` (`done.usage?`)
  - `src/llm/anthropic.ts` (`usageOf` + yield usage)
  - `src/llm/fake.ts` (`FakeStep.usage?`)
  - `src/conversation/engine.ts` (`EngineOptions.onUsage`)
  - `src/telephony/dialer.ts` (`DialRequest.legCap?`)
  - `src/coordination/lines.ts` (`spendCeiling`)
  - `src/coordination/campaign.ts` (`CoordinatorDeps.spendGate`, gate in `decide`, `legCap`)
- Test: `test/llm/anthropic-mapping.test.ts` (append), `test/conversation/engine-usage.test.ts`, `test/coordination/spend-gate.test.ts`

**Interfaces:**
- Consumes: `SpendGovernor.admitWave` (Task 6).
- Produces:
  - `LlmEvent` `done` gains `usage?: { inputTokens: number; outputTokens: number }`
  - `usageOf(u): { inputTokens; outputTokens } | undefined`
  - `EngineOptions.onUsage?: (u: { inputTokens: number; outputTokens: number }) => void`
  - `DialRequest.legCap?: number`
  - `CoordinatorDeps.spendGate?: (i: { campaignId: string; sandboxId: string; legs: number }) => { ok: true } | { ok: false; reason: string }`
  - `lines.spendCeiling(scheduler: string): string`

- [ ] **Step 1: Write the failing tests**

Append to `test/llm/anthropic-mapping.test.ts`:
```ts
import { usageOf } from "../../src/llm/anthropic.js";

describe("usageOf", () => {
  it("counts cache writes and reads as input tokens", () => {
    expect(usageOf({ input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 50, cache_read_input_tokens: 400 })).toEqual({ inputTokens: 550, outputTokens: 20 });
    expect(usageOf(undefined)).toBeUndefined();
  });
});
```
`test/conversation/engine-usage.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry } from "../../src/tools/registry.js";

describe("engine usage hook", () => {
  it("reports each round's token usage", async () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    const usage: { inputTokens: number; outputTokens: number }[] = [];
    const engine = new ConversationEngine({
      llm: new FakeLlm([{ text: ["Hi."], usage: { inputTokens: 12, outputTokens: 3 } }]), system: "s", tools: new ToolRegistry(calloutTools()),
      speaker: { say: () => {} }, onUsage: (u) => usage.push(u),
      toolContext: { sandboxId: "demo", callId: "c", role: "callout", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd: () => {} },
    });
    await engine.handleUtterance("hello");
    expect(usage).toEqual([{ inputTokens: 12, outputTokens: 3 }]);
  });
});
```
`test/coordination/spend-gate.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { CampaignCoordinator } from "../../src/coordination/campaign.js";
import { harness, TZ } from "./harness.js";

describe("spend gate (spec §2.7)", () => {
  it("escalates instead of dialing a wave the budget refuses, and tells the caller plainly", async () => {
    const h = harness();
    const coord = new CampaignCoordinator({ db: h.db, events: h.events, dialer: h.dialer, clock: h.clock, tz: TZ, spendGate: () => ({ ok: false, reason: "daily_ceiling" }) });
    const id = h.callout();
    expect(await coord.start(id)).toEqual({ calling: [] });
    const b = coord.board(id);
    expect(b.escalation?.reason).toBe("spend_ceiling");
    expect(b.lanes).toEqual([]);
    expect(b.callerHears?.text).toBe("I can't place any more calls today, so I've passed this to Dana.");
    expect(h.dialer.dialed).toEqual([]);
    coord.stop();
  });

  it("passes the wave size to the dialer as the per-campaign leg cap", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    expect(h.dialer.dialed.map((r) => r.legCap)).toEqual([3, 3, 3]);
  });
});
```
(`FakeDialer.dialed` is the list of `DialRequest`s it received, `src/telephony/fake-dialer.ts:21`.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/llm/anthropic-mapping.test.ts test/conversation/engine-usage.test.ts test/coordination/spend-gate.test.ts`

Expected: FAIL. `usageOf` is not exported, `onUsage` is never called, the board shows three lanes, and `legCap` is undefined.

- [ ] **Step 3: Implement**

In `src/llm/types.ts`:
```ts
export interface LlmUsage { inputTokens: number; outputTokens: number }
export type LlmEvent =
  | { type: "text"; delta: string }
  | { type: "done"; assistant: AssistantItem; stopReason: string; usage?: LlmUsage };
```
In `src/llm/anthropic.ts`, export:
```ts
/** Tokens billed for one response: cache writes and reads are input tokens too (priced conservatively at the input rate). */
export function usageOf(u: { input_tokens?: number | null; output_tokens?: number | null; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null } | undefined): LlmUsage | undefined {
  if (!u) return undefined;
  return { inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), outputTokens: u.output_tokens ?? 0 };
}
```
The final yield becomes `yield { type: "done", assistant, stopReason: String(message.stop_reason ?? "end_turn"), usage: usageOf(message.usage) };`.

In `src/llm/fake.ts`, `FakeStep` gains `usage?: LlmUsage;` and its `done` yield adds `usage: step.usage`.

In `src/conversation/engine.ts`, `EngineOptions` gains:
```ts
  /** Tokens of each model response (the spend governor meters them). */
  onUsage?: (u: LlmUsage) => void;
```
In `runTurn`, right after `if (!done) throw new Error("LLM stream ended without a final message");`, add `if (done.usage) this.o.onUsage?.(done.usage);`. Widen the local `done` type to `{ assistant: AssistantItem; stopReason: string; usage?: LlmUsage } | null`.

In `src/telephony/dialer.ts`, `DialRequest` gains:
```ts
  /** Most concurrent legs this campaign may hold (its wave size); the dialer refuses more with error "cap" (spec §2.2). */
  legCap?: number;
```
In `src/coordination/lines.ts`, add to `lines`:
```ts
  spendCeiling: (scheduler: string) => `I can't place any more calls today, so I've passed this to ${scheduler}.`,
```
In `src/coordination/campaign.ts`, add to `CoordinatorDeps`:
```ts
  /** Asked before each wave; a refusal escalates with reason spend_ceiling and dials nobody (spec §2.7). Default: always admit. */
  spendGate?: (i: { campaignId: string; sandboxId: string; legs: number }) => { ok: true } | { ok: false; reason: string };
```
In `decide()`, right after `if (picked.length === 0) return this.exhausted(...)`, add:
```ts
    const admitted = this.d.spendGate?.({ campaignId: row.id, sandboxId: row.sandboxId, legs: picked.length }) ?? { ok: true as const };
    if (!admitted.ok) {
      if (!board.escalation) this.escalate(tx, "spend_ceiling", lines.spendCeiling(this.repo.schedulerName(row.sandboxId)));
      return [];
    }
```
In the dial effect, add `legCap: policies.wave.waveSize` to the request object.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run test/llm test/conversation test/coordination test/sim && npm run typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/llm/types.ts src/llm/anthropic.ts src/llm/fake.ts src/conversation/engine.ts src/telephony/dialer.ts src/coordination/lines.ts src/coordination/campaign.ts
git add test/llm/anthropic-mapping.test.ts test/conversation/engine-usage.test.ts test/coordination/spend-gate.test.ts
git commit -m "feat: token usage metering hook, spend gate escalates before a refused wave, per-campaign leg cap" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Protection: staff-auth contract, transcript gate and masking, rate limits, SSE caps, HSTS

**Files:**
- Create:
  - `src/web/staff-auth.ts`
  - `src/web/redact.ts`
  - `src/web/rate-limit.ts`
  - `src/web/protection.ts`
- Modify:
  - `src/shared/api.ts` (`ApiErrorCode` + `sign_in_required`, `rate_limited`)
  - `src/web/campaigns.ts` (`readerFor` gate on list, detail and events)
  - `src/web/sse.ts` (`readerFor`, `canApprove(req)`, stream caps, extra headers)
  - `src/web/approve.ts` (`gate`, `notifying`)
  - `src/server.ts` (`staffAuth`, `trustProxy`, protection wiring)
- Test: `test/web/protection.test.ts`

**Interfaces:**
- Produces, in `src/web/staff-auth.ts` (exact contract with the WEB plan):
  ```ts
  export interface StaffSession { staffId: string; sandboxId: string; name: string; role: "owner" | "scheduler" }
  export interface StaffAuth { sessionFor(req: FastifyRequest): StaffSession | null }
  export const noStaffAuth: StaffAuth
  export function canReadTranscripts(kind: SandboxKind, session: StaffSession | null, sandboxId: string): "full" | "masked" | "denied"
  export function canApprove(kind: SandboxKind, session: StaffSession | null, sandboxId: string): boolean
  ```
- Produces, elsewhere:
  - `maskPhonesInText(s: string): string` and `maskEvent(e: CampaignEvent): CampaignEvent`, from `src/web/redact.ts`
  - `TokenBuckets` and `ConcurrencyCap`, from `src/web/rate-limit.ts`
  - `registerProtection(app, { baseUrl, limits? }): { streams: ConcurrencyCap; approvals: TokenBuckets }`
  - `ProtectionLimits { postsPerMinute: number; approvalsPerMinute: number; streamsPerIp: number; streamsTotal: number }`, with defaults 30 / 6 / 4 / 64
  - `buildServer` deps gain `staffAuth?: StaffAuth` (default `noStaffAuth`), `limits?: Partial<ProtectionLimits>` and `notifying?: (campaignId: string) => boolean`
  - `StreamDeps.canApprove` becomes `(req: FastifyRequest) => boolean`
  - `ServerDeps`, now exported from `src/server.ts` (the full deps type)

- [ ] **Step 1: Write the failing test**

`test/web/protection.test.ts`:
```ts
import type { AddressInfo } from "node:net";
import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { buildServer } from "../../src/server.js";
import { canApprove, canReadTranscripts, type StaffAuth, type StaffSession } from "../../src/web/staff-auth.js";
import { answer, harness } from "../coordination/harness.js";
import { openStream } from "./sse-client.js";

const dana: StaffSession = { staffId: "st_1", sandboxId: "demo", name: "Dana", role: "scheduler" };
const authAs = (s: StaffSession | null): StaffAuth => ({ sessionFor: (_req: FastifyRequest) => s });

async function world(o: { kind?: "demo" | "agency"; session?: StaffSession | null; https?: boolean; limits?: Record<string, number> } = {}) {
  const h = harness({ scripts: { cg_minh: answer() } });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  await h.coord.laneTurn(h.attemptOf(id, "Minh"), { speaker: "person", text: "call me at +1 555 010 0002 instead" });
  if (o.kind === "agency") h.db.prepare("UPDATE sandboxes SET kind = 'agency' WHERE id = 'demo'").run();
  const app = await buildServer({
    config: loadConfig({ PUBLIC_BASE_URL: o.https ? "https://h.example" : "http://localhost:8080" }),
    repo: new Repo(h.db), llm: new FakeLlm([]), log: createLogger("silent"), events: h.events, webRoot: null,
    staffAuth: authAs(o.session ?? null), limits: o.limits,
    approve: async () => ({ kind: "hold_changed" }) as never,
  });
  return { h, id, app };
}

describe("staff gates (pure)", () => {
  it("agency needs a session of that sandbox; demo is masked and approvable", () => {
    expect(canReadTranscripts("agency", null, "demo")).toBe("denied");
    expect(canReadTranscripts("agency", { ...dana, sandboxId: "other" }, "demo")).toBe("denied");
    expect(canReadTranscripts("agency", dana, "demo")).toBe("full");
    expect(canReadTranscripts("demo", null, "demo")).toBe("masked");
    expect(canApprove("agency", null, "demo")).toBe(false);
    expect(canApprove("agency", dana, "demo")).toBe(true);
    expect(canApprove("demo", null, "demo")).toBe(true);
  });
});

describe("transcript exposure", () => {
  it("demo: events keep names and mask phone numbers", async () => {
    const { app, id } = await world();
    const res = await app.inject(`/api/campaigns/${id}/events`);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Minh");
    expect(res.body).toContain("call me at ***02 instead");
    expect(res.body).not.toContain("010 0002");
  });

  it("agency: 401 sign_in_required without a session, 403 for another sandbox's staff, full text for its own", async () => {
    for (const [session, status] of [[null, 401], [{ ...dana, sandboxId: "other" }, 403], [dana, 200]] as const) {
      const { app, id } = await world({ kind: "agency", session });
      for (const url of [`/api/campaigns/${id}/events`, `/api/campaigns/${id}`, `/api/campaigns/${id}/stream`, "/api/campaigns"]) {
        if (status === 200 && url.endsWith("/stream")) continue; // a granted stream never ends; covered by the cap test below
        const res = await app.inject(url);
        expect(res.statusCode, `${url} with ${JSON.stringify(session)}`).toBe(status);
        if (status === 401) expect(res.json()).toMatchObject({ error: "sign_in_required" });
      }
      if (status === 200) expect((await app.inject(`/api/campaigns/${id}/events`)).body).toContain("+1 555 010 0002");
      const approve = await app.inject({ method: "POST", url: `/api/campaigns/${id}/approve`, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, payload: { attemptId: "x" } });
      expect(approve.statusCode).toBe(status);
    }
  });
});

describe("rate limits, stream caps and HSTS", () => {
  it("answers 429 rate_limited past the demo approval budget", async () => {
    const { app, id } = await world({ limits: { approvalsPerMinute: 2 } });
    const post = () => app.inject({ method: "POST", url: `/api/campaigns/${id}/approve`, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, payload: { attemptId: "x" } });
    expect((await post()).statusCode).toBe(200);
    expect((await post()).statusCode).toBe(200);
    const third = await post();
    expect(third.statusCode).toBe(429);
    expect(third.json()).toMatchObject({ error: "rate_limited" });
  });

  it("caps concurrent streams per IP with 429", async () => {
    const { app, id } = await world({ limits: { streamsPerIp: 1 } });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/campaigns/${id}/stream`;
    const first = await openStream(url);
    const second = await fetch(url, { headers: { accept: "text/event-stream" } });
    expect(second.status).toBe(429);
    first.close();
    await app.close();
  });

  it("sends HSTS on every response when the public URL is https", async () => {
    const secure = (await world({ https: true })).app;
    expect((await secure.inject("/healthz")).headers["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");
    const plain = (await world()).app;
    expect((await plain.inject("/healthz")).headers["strict-transport-security"]).toBeUndefined();
  });
});
```
(`openStream` comes from the existing `test/web/sse-client.ts`; its handle's `close()` aborts the request.)

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run test/web/protection.test.ts`

Expected: FAIL. `staff-auth.js` is not found.

- [ ] **Step 3: Implement the pure modules**

`src/web/staff-auth.ts`:
```ts
import type { FastifyRequest } from "fastify";
import type { SandboxKind } from "../domain/types.js";

/** A signed-in staff member (the web track's passkey sessions produce these). */
export interface StaffSession { staffId: string; sandboxId: string; name: string; role: "owner" | "scheduler" }
export interface StaffAuth { sessionFor(req: FastifyRequest): StaffSession | null }
/** No sign-in at all: agency sandboxes stay closed, demo stays open (masked). */
export const noStaffAuth: StaffAuth = { sessionFor: () => null };

/**
 * Spec §2.7: an agency sandbox's transcripts need a session of that sandbox. The demo (and judge) sandbox shows them
 * to anyone with names kept and phone numbers masked; its own staff see them in full.
 */
export function canReadTranscripts(kind: SandboxKind, session: StaffSession | null, sandboxId: string): "full" | "masked" | "denied" {
  if (session?.sandboxId === sandboxId) return "full";
  return kind === "agency" ? "denied" : "masked";
}

/** Spec §2.7: approving needs a session of that sandbox for an agency; the demo stays open (and rate-limited, ruling 8). */
export function canApprove(kind: SandboxKind, session: StaffSession | null, sandboxId: string): boolean {
  if (session?.sandboxId === sandboxId) return true;
  return kind !== "agency";
}
```
`src/web/redact.ts`:
```ts
import type { CampaignEvent } from "../shared/events.js";

/** Seven or more digits, with the separators people say or type: masked to "***" + the last two digits. */
const PHONE = /\+?\d[\d\s().-]{5,}\d/g;

export function maskPhonesInText(s: string): string {
  return s.replace(PHONE, (m) => {
    const digits = m.replace(/\D/g, "");
    return digits.length < 7 ? m : `***${digits.slice(-2)}`;
  });
}

/** The demo view of an event: names stay, phone numbers in spoken or summarised text are masked (spec §2.7). */
export function maskEvent(e: CampaignEvent): CampaignEvent {
  switch (e.type) {
    case "attempt.turn": return { ...e, text: maskPhonesInText(e.text) };
    case "attempt.tool": return { ...e, summary: maskPhonesInText(e.summary) };
    case "callout.update": return { ...e, text: maskPhonesInText(e.text) };
    case "followup.planned": return { ...e, line: maskPhonesInText(e.line) };
    default: return e;
  }
}
```
`src/web/rate-limit.ts`:
```ts
import type { ApiError } from "../shared/api.js";

/** In-process token buckets per key (one Fly machine, spec ruling 12). */
export class TokenBuckets {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  constructor(private readonly o: { capacity: number; refillPerSec: number; now?: () => number; maxKeys?: number }) {}

  take(key: string): boolean {
    const now = (this.o.now ?? Date.now)();
    const b = this.buckets.get(key) ?? { tokens: this.o.capacity, at: now };
    b.tokens = Math.min(this.o.capacity, b.tokens + ((now - b.at) / 1000) * this.o.refillPerSec);
    b.at = now;
    const ok = b.tokens >= 1;
    if (ok) b.tokens -= 1;
    this.buckets.set(key, b);
    if (this.buckets.size > (this.o.maxKeys ?? 10_000)) {
      for (const [k, v] of this.buckets) if (v.tokens + ((now - v.at) / 1000) * this.o.refillPerSec >= this.o.capacity) this.buckets.delete(k);
    }
    return ok;
  }
}

/** Concurrent holders per key and in total; acquire returns a release function, or null when full. */
export class ConcurrencyCap {
  private readonly perKey = new Map<string, number>();
  private total = 0;
  constructor(private readonly o: { perKey: number; total: number }) {}

  acquire(key: string): (() => void) | null {
    const n = this.perKey.get(key) ?? 0;
    if (n >= this.o.perKey || this.total >= this.o.total) return null;
    this.perKey.set(key, n + 1);
    this.total++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.total--;
      const m = (this.perKey.get(key) ?? 1) - 1;
      if (m <= 0) this.perKey.delete(key); else this.perKey.set(key, m);
    };
  }
}

export const RATE_LIMITED: ApiError = { error: "rate_limited", message: "Too many requests. Wait a moment and try again." };
```
`src/web/protection.ts`:
```ts
import type { FastifyInstance } from "fastify";
import { ConcurrencyCap, RATE_LIMITED, TokenBuckets } from "./rate-limit.js";

export interface ProtectionLimits { postsPerMinute: number; approvalsPerMinute: number; streamsPerIp: number; streamsTotal: number }
export const DEFAULT_LIMITS: ProtectionLimits = { postsPerMinute: 30, approvalsPerMinute: 6, streamsPerIp: 4, streamsTotal: 64 };

/** Spec §2.7: per-IP budget on every /api POST, HSTS on every response over https. Returns the caps the routes apply. */
export function registerProtection(app: FastifyInstance, o: { baseUrl: string; limits?: Partial<ProtectionLimits> }) {
  const l = { ...DEFAULT_LIMITS, ...o.limits };
  const posts = new TokenBuckets({ capacity: l.postsPerMinute, refillPerSec: l.postsPerMinute / 60 });
  const approvals = new TokenBuckets({ capacity: l.approvalsPerMinute, refillPerSec: l.approvalsPerMinute / 60 });
  const streams = new ConcurrencyCap({ perKey: l.streamsPerIp, total: l.streamsTotal });
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "POST" && req.url.startsWith("/api/") && !posts.take(req.ip)) return reply.code(429).send(RATE_LIMITED);
  });
  if (o.baseUrl.startsWith("https://")) {
    app.addHook("onSend", async (_req, reply, payload) => {
      reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
      return payload;
    });
  }
  return { streams, approvals, hsts: o.baseUrl.startsWith("https://") };
}
```

- [ ] **Step 4: Gate the routes**

In `src/shared/api.ts`: `export type ApiErrorCode = "not_found" | "bad_request" | "approval_unavailable" | "forbidden" | "payload_too_large" | "internal_error" | "sign_in_required" | "rate_limited";`.

In `src/web/campaigns.ts`, add shared helpers and gate every route:
```ts
export type Reader = "full" | "masked" | "denied";
export interface ReadGate { reader(req: FastifyRequest): Reader; signedIn(req: FastifyRequest): boolean }
export const SIGN_IN: ApiError = { error: "sign_in_required", message: "Sign in to see this agency's calls." };
export const NOT_YOURS: ApiError = { error: "forbidden", message: "This account cannot see this agency's calls." };
/** 401 when nobody is signed in, 403 when someone of another sandbox is; null when the read may go ahead. */
export function denial(gate: ReadGate | undefined, req: FastifyRequest): { code: 401 | 403; body: ApiError } | null {
  if (!gate || gate.reader(req) !== "denied") return null;
  return gate.signedIn(req) ? { code: 403, body: NOT_YOURS } : { code: 401, body: SIGN_IN };
}
```
`registerCampaignRoutes` deps gain `gate?: ReadGate`. The list, detail and events handlers each start with `const d = denial(deps.gate, req); if (d) return reply.code(d.code).send(d.body);`.

The events handler returns `{ campaignId: id as string, events: deps.gate?.reader(req) === "masked" ? events.map(maskEvent) : events }`.

In `src/web/sse.ts`, `StreamDeps` gains:
```ts
  gate?: ReadGate;
  streams?: ConcurrencyCap;
  /** Headers every stream response carries (HSTS over https: hijacked replies skip onSend hooks). */
  extraHeaders?: Record<string, string>;
```
`canApprove` becomes `(req: FastifyRequest) => boolean`.

In the handler, right after the 404 check:
```ts
    const d = denial(deps.gate, req);
    if (d) return reply.code(d.code).send(d.body);
    const release = deps.streams ? deps.streams.acquire(req.ip) : () => {};
    if (!release) return reply.code(429).send(RATE_LIMITED);
    const view = deps.gate?.reader(req) === "masked" ? maskEvent : (e: CampaignEvent) => e;
```
Spread `...deps.extraHeaders` into `res.writeHead(200, {...})`. Call `res.once("close", release);` right after `open.add(res)`. Wrap every event that is written in `view(...)`, both for the snapshot fold (`foldEvents(backlog.map(view))`) and for each delta. The snapshot is `{ board, serverNow, canApprove: deps.canApprove(req), source: board.source }`.

In `src/web/approve.ts`, deps gain:
```ts
  gate?: (req: FastifyRequest) => { code: 401 | 403; body: ApiError } | null;
  approvals?: TokenBuckets;
  /** True when the booked caregiver will get a call (a replacement follow-up is planned and live). */
  notifying?: (campaignId: string) => boolean;
```
In the handler, right after the 404 check:
```ts
    const denied = deps.gate?.(req);
    if (denied) return reply.code(denied.code).send(denied.body);
    if (deps.approvals && !deps.approvals.take(req.ip)) return reply.code(429).send(RATE_LIMITED);
```
The final response becomes `{ result, notifying: result.kind === "won" && (deps.notifying?.(id) ?? false), bookedAt: filled?.at ?? null }`.

In `src/server.ts`:
- Export `ServerDeps = { config: Config; repo: Repo; llm: LlmAdapter; log: Logger; version?: string } & WebDeps`.
- `WebDeps` gains `staffAuth?: StaffAuth`, `limits?: Partial<ProtectionLimits>`, `notifying?: (campaignId: string) => boolean` and `spend?: SpendGovernor`. Move `spend` here from Task 6 if it was put on the inline type.
- In `Fastify({...})`, add `trustProxy: config.NODE_ENV === "production" ? 1 : false,` (one proxy hop on Fly, so `req.ip` is the client).
- After `app.register(websocket)`:
```ts
  const protection = registerProtection(app, { baseUrl: config.baseUrl, limits: deps.limits });
  const staffAuth = deps.staffAuth ?? noStaffAuth;
  const sandboxId = config.DEMO_SANDBOX_ID;
  const kind = () => repo.sandboxKind(sandboxId) ?? "demo";
  const gate: ReadGate = {
    reader: (req) => canReadTranscripts(kind(), staffAuth.sessionFor(req), sandboxId),
    signedIn: (req) => staffAuth.sessionFor(req) !== null,
  };
```
- Inside `if (deps.events)`, the three registrations pass, respectively:
  - `gate`;
  - `{ gate, streams: protection.streams, extraHeaders: protection.hsts ? { "strict-transport-security": "max-age=31536000; includeSubDomains" } : undefined, canApprove: (req) => deps.approve !== undefined && canApprove(kind(), staffAuth.sessionFor(req), sandboxId) }`;
  - `{ gate: (req) => (canApprove(kind(), staffAuth.sessionFor(req), sandboxId) ? null : denial({ ...gate, reader: () => "denied" }, req)), approvals: kind() === "agency" ? undefined : protection.approvals, notifying: deps.notifying }`.

  (`kind()` is read per request because a sandbox's kind can change while the server runs.)

- [ ] **Step 5: Run the tests**

Run: `npx vitest run test/web test/server.test.ts && npm run typecheck && npx vitest run web/test`

Expected: PASS. In the existing SSE and approve tests, every `canApprove: () => …` stub becomes `canApprove: () => …` with an ignored parameter, which still type-checks. Fix only the compile errors the checker names.

- [ ] **Step 6: Commit**

```bash
git add src/web/staff-auth.ts src/web/redact.ts src/web/rate-limit.ts src/web/protection.ts src/web/campaigns.ts src/web/sse.ts src/web/approve.ts src/shared/api.ts src/server.ts test/web/protection.test.ts
git commit -m "feat(web): staff-auth contract, agency transcript gate (401/403), demo phone masking, rate limits, SSE caps, HSTS" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: TwilioDialer over a narrow `TwilioRest` seam

**Files:**
- Create: `src/telephony/twilio-dialer.ts`, `src/telephony/fake-twilio-rest.ts`
- Test: `test/telephony/twilio-dialer.test.ts`

**Interfaces:**
- Consumes:
  - `Dialer`, `DialerHandlers`, `DialRequest` (with `legCap`, Task 7), `DialResult`, `DialEndResult`
- Produces:
  ```ts
  export interface CreateCallParams {
    to: string; from: string; url: string; method: "POST"; timeout: number; timeLimit: number;
    statusCallback: string; statusCallbackMethod: "POST"; statusCallbackEvent: string[];
    machineDetection: "DetectMessageEnd"; machineDetectionTimeout: number; asyncAmd: "true";
    asyncAmdStatusCallback: string; asyncAmdStatusCallbackMethod: "POST";
  }
  export type CallUpdate = { status: "canceled" | "completed" } | { twiml: string };
  export interface TwilioRest { createCall(p: CreateCallParams): Promise<{ sid: string }>; updateCall(sid: string, u: CallUpdate): Promise<void> }
  export function twilioRest(accountSid: string, authToken: string): TwilioRest
  export const followupKey: (followupId: number) => string   // "fu:<id>"
  export interface FollowupLegHandlers { answered(followupId: number, by: "human" | "machine"): void | Promise<void>; ended(followupId: number, result: DialEndResult, durationSec: number): void | Promise<void> }
  export type StatusOutcome = { known: false } | { known: true; ended: null | { answered: boolean; durationSec: number; sandboxId: string; campaignId: string | null } }
  export class TwilioDialer implements Dialer {
    constructor(o: { rest: TwilioRest; from: string; baseUrl: string; maxLegs: number; timeLimitSec?: number /* 300 */; amdTimeoutSec?: number /* 30 */; amdFallbackMs?: number /* 35_000 */; log: MiniLog })
    setHandlers(h: DialerHandlers): void
    setFollowupHandlers(h: FollowupLegHandlers): void
    dial(r: DialRequest): Promise<DialResult>
    placeFollowup(i: { followupId: number; sandboxId: string; campaignId: string; to: string }): Promise<DialResult>
    hangup(attemptId: string): Promise<void>
    hangupKey(key: string): Promise<void>
    leaveMessage(key: string, twiml: string): Promise<void>
    onStatus(key: string, p: { callSid: string; status: string; durationSec: number }): Promise<StatusOutcome>
    onAmd(key: string, p: { callSid: string; answeredBy: string }): Promise<boolean>
    liveLegs(): number
  }
  ```
  - `src/telephony/fake-twilio-rest.ts` exports `fakeSid(n)` and `FakeTwilioRest`.

Twilio facts this task relies on. All are from https://www.twilio.com/docs/voice/api/call-resource and https://www.twilio.com/docs/voice/answering-machine-detection, checked against `call.d.ts`:
- **Call parameters.**
  - `Timeout` is the ring time in seconds.
  - `TimeLimit` is the longest a call may last.
  - `StatusCallbackEvent` takes `initiated ringing answered completed`.
  - The `answered` event arrives with `CallStatus=in-progress`.
  - Terminal statuses are `completed`, `busy`, `no-answer`, `failed` and `canceled`.
- **Async AMD.**
  - `MachineDetection=DetectMessageEnd` with `AsyncAmd=true` connects the call at once (the TwiML runs immediately; AMD never delays the greeting). A human verdict arrives in seconds; a machine verdict (`machine_end_*`) arrives after the beep, which is exactly when the voicemail should start.
  - `AnsweredBy` is posted to `AsyncAmdStatusCallback`. Its values are:
    - `human`;
    - `unknown`;
    - `machine_start`;
    - `machine_end_beep`, `machine_end_silence` and `machine_end_other`;
    - `fax`.
- **Ending a call.** Updating a call with `Status=canceled` ends a queued or ringing call. `Status=completed` ends an in-progress one. Updating with `Twiml` replaces what the call is doing.

- [ ] **Step 1: Write the fake and the failing test**

`src/telephony/fake-twilio-rest.ts`:
```ts
import type { CallUpdate, CreateCallParams, TwilioRest } from "./twilio-dialer.js";

/** A real-looking Call SID ("CA" + 32 hex), so status-page and index code treat fake calls like real ones in tests. */
export const fakeSid = (n: number): string => `CA${n.toString(16).padStart(32, "0")}`;

/** Twilio's REST API, in memory: records every create and update; never touches the network. */
export class FakeTwilioRest implements TwilioRest {
  readonly created: (CreateCallParams & { sid: string })[] = [];
  readonly updates: { sid: string; update: CallUpdate }[] = [];
  /** The next createCall rejects with this error (Twilio's errors carry a numeric `code`). */
  failNext: (Error & { code?: number }) | null = null;
  /** While set, createCall waits for it: lets a test hang up while the create request is still in flight. */
  gate: Promise<void> | null = null;
  updateFails = false;
  private n = 0;

  async createCall(p: CreateCallParams): Promise<{ sid: string }> {
    if (this.gate) await this.gate;
    if (this.failNext) { const e = this.failNext; this.failNext = null; throw e; }
    const sid = fakeSid(++this.n);
    this.created.push({ ...p, sid });
    return { sid };
  }

  async updateCall(sid: string, update: CallUpdate): Promise<void> {
    this.updates.push({ sid, update });
    if (this.updateFails) throw Object.assign(new Error("Call is not in-progress. Cannot redirect."), { code: 21220 });
  }

  /** The SID of the call created for an attempt (or "fu:<id>" follow-up), from its TwiML URL. */
  sidFor(key: string): string {
    const q = key.startsWith("fu:") ? `followup=${key.slice(3)}` : `attempt=${encodeURIComponent(key)}`;
    const c = this.created.find((x) => x.url.endsWith(q));
    if (!c) throw new Error(`no call created for ${key}`);
    return c.sid;
  }
}
```
`test/telephony/twilio-dialer.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import type { DialRequest } from "../../src/telephony/dialer.js";
import { followupKey, TwilioDialer } from "../../src/telephony/twilio-dialer.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const req = (attemptId: string, campaignId = "camp_1", legCap = 3): DialRequest => ({
  attemptId, campaignId, sandboxId: "demo", caregiverId: "cg_x", to: "+15550100002", ringTimeoutSeconds: 25, playedByAi: false, legCap,
});

function rig(o: { maxLegs?: number; amdFallbackMs?: number } = {}) {
  const rest = new FakeTwilioRest();
  const seen: string[] = [];
  const dialer = new TwilioDialer({ rest, from: "+15550001111", baseUrl: "https://h.example", maxLegs: o.maxLegs ?? 6, amdFallbackMs: o.amdFallbackMs ?? 35_000, log });
  dialer.setHandlers({
    ringing: (id) => { seen.push(`ringing ${id}`); },
    answered: (id, by) => { seen.push(`answered ${id} ${by}`); },
    ended: (id, r) => { seen.push(`ended ${id} ${r}`); },
  });
  dialer.setFollowupHandlers({
    answered: (id, by) => { seen.push(`fu answered ${id} ${by}`); },
    ended: (id, r) => { seen.push(`fu ended ${id} ${r}`); },
  });
  return { rest, dialer, seen };
}

describe("TwilioDialer", () => {
  it("creates the call with signed-webhook URLs, the ring timeout, a time limit and async AMD", async () => {
    const { rest, dialer } = rig();
    const r = await dialer.dial(req("att_1"));
    expect(r).toEqual({ ok: true, callSid: rest.created[0]!.sid });
    expect(rest.created[0]).toMatchObject({
      to: "+15550100002", from: "+15550001111", method: "POST", timeout: 25, timeLimit: 300,
      url: "https://h.example/twiml/outbound?attempt=att_1",
      statusCallback: "https://h.example/twilio/status?attempt=att_1", statusCallbackMethod: "POST",
      statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
      machineDetection: "DetectMessageEnd", machineDetectionTimeout: 30, asyncAmd: "true",
      asyncAmdStatusCallback: "https://h.example/twilio/amd?attempt=att_1", asyncAmdStatusCallbackMethod: "POST",
    });
  });

  it("refuses legs past the process cap and the campaign's wave size, and frees the slot when a leg ends", async () => {
    const { rest, dialer } = rig({ maxLegs: 2 });
    expect((await dialer.dial(req("a", "c1", 1))).ok).toBe(true);
    expect(await dialer.dial(req("b", "c1", 1))).toEqual({ ok: false, error: "cap" });
    expect((await dialer.dial(req("c", "c2"))).ok).toBe(true);
    expect(await dialer.dial(req("d", "c3"))).toEqual({ ok: false, error: "cap" });
    await dialer.onStatus("a", { callSid: rest.sidFor("a"), status: "no-answer", durationSec: 0 });
    expect((await dialer.dial(req("d", "c3"))).ok).toBe(true);
    expect(dialer.liveLegs()).toBe(2);
  });

  it("maps statuses and AMD once each, ignoring duplicates, a foreign CallSid and anything after the end", async () => {
    const { rest, dialer, seen } = rig();
    await dialer.dial(req("att_1"));
    const sid = rest.sidFor("att_1");
    expect(await dialer.onStatus("att_1", { callSid: "CAother", status: "ringing", durationSec: 0 })).toEqual({ known: false });
    await dialer.onStatus("att_1", { callSid: sid, status: "ringing", durationSec: 0 });
    await dialer.onStatus("att_1", { callSid: sid, status: "ringing", durationSec: 0 });
    await dialer.onStatus("att_1", { callSid: sid, status: "in-progress", durationSec: 0 });
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "machine_end_beep" })).toBe(true);
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "human" })).toBe(false);
    expect(await dialer.onStatus("att_1", { callSid: sid, status: "completed", durationSec: 61 }))
      .toEqual({ known: true, ended: { answered: true, durationSec: 61, sandboxId: "demo", campaignId: "camp_1" } });
    expect(await dialer.onStatus("att_1", { callSid: sid, status: "completed", durationSec: 61 })).toEqual({ known: false });
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "human" })).toBe(false);
    expect(seen).toEqual(["ringing att_1", "answered att_1 machine", "ended att_1 completed"]);
  });

  it("maps Twilio's words: no-answer, busy, failed, canceled", async () => {
    const { rest, dialer, seen } = rig();
    for (const [id, status] of [["a", "no-answer"], ["b", "busy"], ["c", "failed"], ["d", "canceled"]] as const) {
      await dialer.dial(req(id, `c_${id}`));
      await dialer.onStatus(id, { callSid: rest.sidFor(id), status, durationSec: 0 });
    }
    expect(seen).toEqual(["ended a no_answer", "ended b busy", "ended c failed", "ended d cancelled"]);
  });

  it("counts an answered leg as human when no AMD result arrives in time, exactly once", async () => {
    const { rest, dialer, seen } = rig({ amdFallbackMs: 20 });
    await dialer.dial(req("att_1"));
    const sid = rest.sidFor("att_1");
    await dialer.onStatus("att_1", { callSid: sid, status: "in-progress", durationSec: 0 });
    await new Promise((r) => setTimeout(r, 40));
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "machine_start" })).toBe(false);
    expect(seen).toEqual(["answered att_1 human"]);
  });

  it("hangs up by state: cancel while ringing, complete while talking, cancel after an in-flight create, never throws", async () => {
    const { rest, dialer } = rig();
    await dialer.dial(req("ring"));
    await dialer.onStatus("ring", { callSid: rest.sidFor("ring"), status: "ringing", durationSec: 0 });
    await dialer.hangup("ring");
    await dialer.dial(req("talk", "c2"));
    await dialer.onStatus("talk", { callSid: rest.sidFor("talk"), status: "in-progress", durationSec: 0 });
    await dialer.hangup("talk");
    let open!: () => void;
    rest.gate = new Promise((r) => { open = r; });
    const pending = dialer.dial(req("slow", "c3"));
    await dialer.hangup("slow");
    rest.gate = null;
    open();
    await pending;
    rest.updateFails = true;
    await expect(dialer.hangup("talk")).resolves.toBeUndefined();
    await expect(dialer.hangup("nobody")).resolves.toBeUndefined();
    expect(rest.updates.slice(0, 3)).toEqual([
      { sid: rest.sidFor("ring"), update: { status: "canceled" } },
      { sid: rest.sidFor("talk"), update: { status: "completed" } },
      { sid: rest.sidFor("slow"), update: { status: "canceled" } },
    ]);
  });

  it("reports a failed create by Twilio error code only, and frees the slot", async () => {
    const { rest, dialer } = rig({ maxLegs: 1 });
    rest.failNext = Object.assign(new Error("The 'To' number +15550100002 is not a valid phone number."), { code: 21211 });
    const r = await dialer.dial(req("att_1"));
    expect(r).toEqual({ ok: false, error: "twilio_21211" });
    expect(JSON.stringify(r)).not.toContain("555");
    expect((await dialer.dial(req("att_2"))).ok).toBe(true);
  });

  it("places follow-up legs with their own URLs and handlers", async () => {
    const { rest, dialer, seen } = rig();
    const r = await dialer.placeFollowup({ followupId: 7, sandboxId: "demo", campaignId: "camp_1", to: "+15550100040" });
    expect(r.ok).toBe(true);
    expect(rest.created[0]!.url).toBe("https://h.example/twiml/outbound?followup=7");
    const sid = rest.sidFor(followupKey(7));
    await dialer.onStatus(followupKey(7), { callSid: sid, status: "in-progress", durationSec: 0 });
    await dialer.onAmd(followupKey(7), { callSid: sid, answeredBy: "human" });
    await dialer.leaveMessage(followupKey(7), "<Response><Hangup/></Response>");
    await dialer.onStatus(followupKey(7), { callSid: sid, status: "completed", durationSec: 20 });
    expect(seen).toEqual(["fu answered 7 human", "fu ended 7 completed"]);
    expect(rest.updates).toEqual([{ sid, update: { twiml: "<Response><Hangup/></Response>" } }]);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run test/telephony/twilio-dialer.test.ts`

Expected: FAIL, because `src/telephony/twilio-dialer.ts` is not found.

- [ ] **Step 3: Implement**

`src/telephony/twilio-dialer.ts`:
```ts
import twilio from "twilio";
import type { MiniLog } from "../relay/session.js";
import type { Dialer, DialEndResult, DialerHandlers, DialRequest, DialResult } from "./dialer.js";

export interface CreateCallParams {
  to: string; from: string; url: string; method: "POST"; timeout: number; timeLimit: number;
  statusCallback: string; statusCallbackMethod: "POST"; statusCallbackEvent: string[];
  machineDetection: "DetectMessageEnd"; machineDetectionTimeout: number; asyncAmd: "true";
  asyncAmdStatusCallback: string; asyncAmdStatusCallbackMethod: "POST";
}
export type CallUpdate = { status: "canceled" | "completed" } | { twiml: string };

/** The two Twilio REST calls Covered makes (https://www.twilio.com/docs/voice/api/call-resource). Tests use FakeTwilioRest. */
export interface TwilioRest {
  createCall(p: CreateCallParams): Promise<{ sid: string }>;
  updateCall(sid: string, u: CallUpdate): Promise<void>;
}

export function twilioRest(accountSid: string, authToken: string): TwilioRest {
  const client = twilio(accountSid, authToken);
  return {
    async createCall(p) { const c = await client.calls.create(p); return { sid: c.sid }; },
    async updateCall(sid, u) { await client.calls(sid).update(u); },
  };
}

export const followupKey = (followupId: number): string => `fu:${followupId}`;

export interface FollowupLegHandlers {
  answered(followupId: number, by: "human" | "machine"): void | Promise<void>;
  ended(followupId: number, result: DialEndResult, durationSec: number): void | Promise<void>;
}

export type StatusOutcome =
  | { known: false }
  | { known: true; ended: null | { answered: boolean; durationSec: number; sandboxId: string; campaignId: string | null } };

interface Leg {
  key: string;
  sandboxId: string;
  campaignId: string | null;
  callSid: string | null;
  state: "creating" | "queued" | "ringing" | "in-progress";
  cancelRequested: boolean;
  answered: boolean;
  amdSeen: boolean;
  amdTimer: NodeJS.Timeout | null;
}

const END: Record<string, DialEndResult> = { completed: "completed", busy: "busy", "no-answer": "no_answer", failed: "failed", canceled: "cancelled" };

/**
 * Real phone legs through Twilio (spec §2.2). Each leg is keyed by its attempt id, or "fu:<id>" for a follow-up call.
 * A slot is reserved before the create request is awaited, so two waves can never exceed the caps together.
 * Callbacks may be late, duplicated, out of order or missing: a leg ends once, answers once, and is forgotten when it ends.
 */
export class TwilioDialer implements Dialer {
  private handlers: DialerHandlers | null = null;
  private followupHandlers: FollowupLegHandlers | null = null;
  private readonly legs = new Map<string, Leg>();

  constructor(private readonly o: {
    rest: TwilioRest; from: string; baseUrl: string; maxLegs: number;
    /** Twilio TimeLimit, seconds. Default 300, the coordinator's maxTalk. */
    timeLimitSec?: number;
    /** MachineDetectionTimeout, seconds. Default 8. */
    amdTimeoutSec?: number;
    /** No AnsweredBy this long after in-progress: the leg counts as human (ruling: AMD fallback). Default 35 s, longer than the 30 s AMD timeout, because a machine verdict under DetectMessageEnd arrives only after the beep. */
    amdFallbackMs?: number;
    log: MiniLog;
  }) {}

  setHandlers(h: DialerHandlers): void { this.handlers = h; }
  setFollowupHandlers(h: FollowupLegHandlers): void { this.followupHandlers = h; }
  liveLegs(): number { return this.legs.size; }

  dial(r: DialRequest): Promise<DialResult> {
    if (this.legs.has(r.attemptId)) return Promise.resolve({ ok: false, error: "duplicate" });
    const ofCampaign = [...this.legs.values()].filter((l) => l.campaignId === r.campaignId).length;
    if (r.legCap !== undefined && ofCampaign >= r.legCap) return Promise.resolve({ ok: false, error: "cap" });
    return this.place(r.attemptId, { sandboxId: r.sandboxId, campaignId: r.campaignId, to: r.to, ringSec: r.ringTimeoutSeconds, query: `attempt=${encodeURIComponent(r.attemptId)}` });
  }

  placeFollowup(i: { followupId: number; sandboxId: string; campaignId: string; to: string }): Promise<DialResult> {
    return this.place(followupKey(i.followupId), { sandboxId: i.sandboxId, campaignId: i.campaignId, to: i.to, ringSec: 25, query: `followup=${i.followupId}` });
  }

  private async place(key: string, i: { sandboxId: string; campaignId: string | null; to: string; ringSec: number; query: string }): Promise<DialResult> {
    if (this.legs.has(key)) return { ok: false, error: "duplicate" };
    if (this.legs.size >= this.o.maxLegs) return { ok: false, error: "cap" };
    const leg: Leg = { key, sandboxId: i.sandboxId, campaignId: i.campaignId, callSid: null, state: "creating", cancelRequested: false, answered: false, amdSeen: false, amdTimer: null };
    this.legs.set(key, leg);
    const base = this.o.baseUrl;
    try {
      const { sid } = await this.o.rest.createCall({
        to: i.to, from: this.o.from, url: `${base}/twiml/outbound?${i.query}`, method: "POST",
        timeout: i.ringSec, timeLimit: this.o.timeLimitSec ?? 300,
        statusCallback: `${base}/twilio/status?${i.query}`, statusCallbackMethod: "POST",
        statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
        machineDetection: "DetectMessageEnd", machineDetectionTimeout: this.o.amdTimeoutSec ?? 30, asyncAmd: "true",
        asyncAmdStatusCallback: `${base}/twilio/amd?${i.query}`, asyncAmdStatusCallbackMethod: "POST",
      });
      leg.callSid = sid;
      if (leg.state === "creating") leg.state = "queued";
      if (leg.cancelRequested) await this.update(leg, { status: "canceled" });
      return { ok: true, callSid: sid };
    } catch (err) {
      this.legs.delete(key);
      // Twilio's message can quote the phone number: only the numeric code leaves this function.
      const code = (err as { code?: unknown }).code;
      this.o.log.warn({ key, code: typeof code === "number" ? code : null }, "twilio call create failed");
      return { ok: false, error: typeof code === "number" ? `twilio_${code}` : "twilio_error" };
    }
  }

  hangup(attemptId: string): Promise<void> { return this.hangupKey(attemptId); }

  async hangupKey(key: string): Promise<void> {
    const leg = this.legs.get(key);
    if (!leg) return;
    if (!leg.callSid) { leg.cancelRequested = true; return; }
    await this.update(leg, leg.state === "in-progress" ? { status: "completed" } : { status: "canceled" });
  }

  async leaveMessage(key: string, twiml: string): Promise<void> {
    const leg = this.legs.get(key);
    if (leg?.callSid) await this.update(leg, { twiml });
  }

  private async update(leg: Leg, u: CallUpdate): Promise<void> {
    try {
      await this.o.rest.updateCall(leg.callSid!, u);
    } catch (err) {
      // Usually the call already ended or changed state; its status callback still arrives and ends the leg.
      const code = (err as { code?: unknown }).code;
      this.o.log.warn({ key: leg.key, code: typeof code === "number" ? code : null, update: "twiml" in u ? "twiml" : u.status }, "twilio call update failed");
    }
  }

  async onStatus(key: string, p: { callSid: string; status: string; durationSec: number }): Promise<StatusOutcome> {
    const leg = this.legs.get(key);
    if (!leg || (leg.callSid !== null && leg.callSid !== p.callSid)) return { known: false };
    if (p.status === "ringing") {
      if (leg.state === "creating" || leg.state === "queued") {
        leg.state = "ringing";
        if (!key.startsWith("fu:")) await this.handlers?.ringing(key);
      }
      return { known: true, ended: null };
    }
    if (p.status === "in-progress") {
      if (leg.state !== "in-progress") {
        leg.state = "in-progress";
        leg.answered = true;
        leg.amdTimer = setTimeout(() => { void this.answer(leg, "human"); }, this.o.amdFallbackMs ?? 35_000);
        leg.amdTimer.unref?.();
      }
      return { known: true, ended: null };
    }
    const result = END[p.status];
    if (!result) return { known: true, ended: null }; // queued, initiated
    if (leg.amdTimer) clearTimeout(leg.amdTimer);
    this.legs.delete(key);
    const answered = leg.answered || p.status === "completed";
    if (key.startsWith("fu:")) await this.followupHandlers?.ended(Number(key.slice(3)), result, p.durationSec);
    else await this.handlers?.ended(key, result);
    return { known: true, ended: { answered, durationSec: p.durationSec, sandboxId: leg.sandboxId, campaignId: leg.campaignId } };
  }

  async onAmd(key: string, p: { callSid: string; answeredBy: string }): Promise<boolean> {
    const leg = this.legs.get(key);
    if (!leg || leg.callSid !== p.callSid || leg.amdSeen) return false;
    // AnsweredBy: human | unknown | machine_start | machine_end_beep | machine_end_silence | machine_end_other | fax.
    return this.answer(leg, /^(machine|fax)/.test(p.answeredBy) ? "machine" : "human");
  }

  private async answer(leg: Leg, by: "human" | "machine"): Promise<boolean> {
    if (leg.amdSeen || !this.legs.has(leg.key)) return false;
    leg.amdSeen = true;
    leg.answered = true;
    if (leg.amdTimer) clearTimeout(leg.amdTimer);
    if (leg.key.startsWith("fu:")) await this.followupHandlers?.answered(Number(leg.key.slice(3)), by);
    else await this.handlers?.answered(leg.key, by);
    return true;
  }
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run test/telephony/twilio-dialer.test.ts && npm run typecheck`

Expected: PASS.

If `client.calls.create(p)` does not type-check against `CallListInstanceCreateOptions`, the mismatch is in one of these fields: `statusCallbackEvent` (`Array<string>`), `asyncAmd` (`string`) or `machineDetection` (`string`). These are the names in `node_modules/twilio/lib/rest/api/v2010/account/call.d.ts`. Fix the field's type in `CreateCallParams`, never its name.

- [ ] **Step 5: Commit**

```bash
git add src/telephony/twilio-dialer.ts src/telephony/fake-twilio-rest.ts test/telephony/twilio-dialer.test.ts
git commit -m "feat(telephony): TwilioDialer with leg caps, async AMD and a human fallback, state-aware hangup" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Signed, idempotent status and AMD callbacks

**Files:**
- Create: `src/telephony/verify.ts`, `src/telephony/callbacks.ts`, `test/support/twilio-driver.ts`
- Modify: `src/server.ts` (use `twilioRequestOk`; register callbacks when `deps.twilio` is set; meter inbound minutes at relay close), `src/domain/repo.ts` (`callStartedAt`)
- Test: `test/telephony/callbacks.test.ts`

**Interfaces:**
- Consumes:
  - `TwilioDialer.onStatus` and `onAmd` (Task 9)
  - `repo.recordTwilioEvent`, `findCallBySid` and `endCall` (Task 4)
  - `SpendGovernor.recordCall` (Task 6)
- Produces:
  - `twilioRequestOk(config: Config, req: FastifyRequest): boolean`
  - `registerTwilioCallbacks(app, deps: { config: Config; repo: Repo; dialer: TwilioDialer; spend?: SpendGovernor; now?: () => Date }): void`
  - `legKeyOf(query: unknown): string | null`
  - `WebDeps.twilio?: { dialer: TwilioDialer }`
  - Test support, for Tasks 11, 13, 14 and 17, from `test/support/twilio-driver.ts`:
    - `TOKEN`;
    - `BASE`;
    - `liveTestConfig(extra?)`;
    - `signedPost(app, path, params)`;
    - `class TwilioDriver { status(key, sid, status, extra?); amd(key, sid, answeredBy); outbound(key, sid, to) }`.

- [ ] **Step 1: Write the driver and the failing test**

`test/support/twilio-driver.ts`:
```ts
import type { FastifyInstance } from "fastify";
import twilio from "twilio";
import { loadConfig, type Config } from "../../src/config.js";

export const TOKEN = "test-auth-token";
export const BASE = "https://h.example";

/** A config for offline "real call" tests: https base URL, signature checks on, a fake account; nothing reaches Twilio. */
export function liveTestConfig(extra: Record<string, string> = {}): Config {
  return loadConfig({
    PUBLIC_BASE_URL: BASE, TWILIO_ACCOUNT_SID: "ACtest", TWILIO_AUTH_TOKEN: TOKEN, TWILIO_PHONE_NUMBER: "+15550001111",
    TELEPHONY: "twilio", ...extra,
  });
}

/** POSTs a form exactly as Twilio would: signed with the auth token over the full public URL (query included) and params. */
export function signedPost(app: FastifyInstance, path: string, params: Record<string, string>) {
  const signature = twilio.getExpectedTwilioSignature(TOKEN, `${BASE}${path}`, params);
  return app.inject({
    method: "POST", url: path, payload: new URLSearchParams(params).toString(),
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature },
  });
}

const q = (key: string) => (key.startsWith("fu:") ? `followup=${key.slice(3)}` : `attempt=${encodeURIComponent(key)}`);

/** Plays Twilio's side of an outbound leg against the server: TwiML fetch, status callbacks, async AMD. */
export class TwilioDriver {
  constructor(private readonly app: FastifyInstance) {}
  outbound(key: string, sid: string, to: string) {
    return signedPost(this.app, `/twiml/outbound?${q(key)}`, { CallSid: sid, AccountSid: "ACtest", From: "+15550001111", To: to, CallStatus: "in-progress", Direction: "outbound-api" });
  }
  status(key: string, sid: string, status: string, extra: Record<string, string> = {}) {
    return signedPost(this.app, `/twilio/status?${q(key)}`, { CallSid: sid, AccountSid: "ACtest", CallStatus: status, ...extra });
  }
  amd(key: string, sid: string, answeredBy: string) {
    return signedPost(this.app, `/twilio/amd?${q(key)}`, { CallSid: sid, AccountSid: "ACtest", AnsweredBy: answeredBy });
  }
}
```
`test/telephony/callbacks.test.ts`:
```ts
import formbody from "@fastify/formbody";
import Fastify from "fastify";
import twilio from "twilio";
import { describe, expect, it, vi } from "vitest";
import { CampaignCoordinator } from "../../src/coordination/campaign.js";
import { Repo } from "../../src/domain/repo.js";
import { SpendGovernor } from "../../src/ops/spend.js";
import { registerTwilioCallbacks } from "../../src/telephony/callbacks.js";
import { TwilioDialer } from "../../src/telephony/twilio-dialer.js";
import { harness, TZ } from "../coordination/harness.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { BASE, liveTestConfig, signedPost, TOKEN, TwilioDriver } from "../support/twilio-driver.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

async function rig() {
  const h = harness();
  const rest = new FakeTwilioRest();
  const config = liveTestConfig();
  const dialer = new TwilioDialer({ rest, from: config.TWILIO_PHONE_NUMBER, baseUrl: config.baseUrl, maxLegs: 6, log });
  const coord = new CampaignCoordinator({ db: h.db, events: h.events, dialer, clock: h.clock, tz: TZ });
  const repo = new Repo(h.db);
  const spend = new SpendGovernor({ repo, clock: h.clock, prices: { twilioPerMinUsd: 0.084, amdPerCallUsd: 0.0075, llmInPerMTokUsd: 4, llmOutPerMTokUsd: 20 }, dailyCeilingUsd: 5, campaignCapUsd: 1 });
  const app = Fastify();
  await app.register(formbody);
  registerTwilioCallbacks(app, { config, repo, dialer, spend, now: () => h.clock.now() });
  const id = h.callout();
  await coord.start(id);
  const minh = h.attemptOf(id, "Minh");
  return { h, rest, coord, app, id, minh, sid: rest.sidFor(minh), tw: new TwilioDriver(app), repo, spend };
}

describe("Twilio callbacks", () => {
  it("rejects an unsigned or wrongly signed callback with 403 and changes nothing", async () => {
    const { app, minh, sid, coord, id } = await rig();
    const res = await app.inject({ method: "POST", url: `/twilio/status?attempt=${minh}`, payload: `CallSid=${sid}&CallStatus=ringing`, headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "bad" } });
    expect(res.statusCode).toBe(403);
    expect(coord.board(id).lanes.find((l) => l.attemptId === minh)?.state).toBe("dialing");
  });

  it("answers 404 for an unknown leg or a CallSid that is not the leg's", async () => {
    const { tw, minh } = await rig();
    expect((await tw.status("att_nope", "CA1", "ringing")).statusCode).toBe(404);
    expect((await tw.status(minh, "CAnot-this-leg", "in-progress")).statusCode).toBe(404);
  });

  it("out-of-order and duplicate callbacks record each fact once; an ended lane never comes back", async () => {
    const { tw, minh, sid, coord, id, h, spend } = await rig();
    expect((await tw.status(minh, sid, "ringing")).statusCode).toBe(204);
    expect((await tw.status(minh, sid, "ringing")).statusCode).toBe(204);
    expect((await tw.status(minh, sid, "completed", { CallDuration: "0" })).statusCode).toBe(204);
    await tw.status(minh, sid, "in-progress");
    await tw.amd(minh, sid, "human");
    await tw.status(minh, sid, "completed", { CallDuration: "0" });
    await coord.idle();
    const types = h.types(id).filter((t) => t.startsWith("attempt.") && t !== "attempt.dialing");
    expect(types.filter((t) => t === "attempt.ringing")).toHaveLength(1);
    expect(types.filter((t) => t === "attempt.ended")).toHaveLength(1);
    expect(types).not.toContain("attempt.answered");
    expect(coord.board(id).lanes.find((l) => l.attemptId === minh)?.endedAt).not.toBeNull();
    expect(h.db.prepare("SELECT COUNT(*) n FROM twilio_events WHERE call_sid = ?").get(sid)).toEqual({ n: 4 }); // ringing, completed, in-progress, amd: replays not stored
    expect(spend.today().totalUsd).toBeCloseTo(0.0075); // "completed" means answered by Twilio: AMD billed, 0 minutes
  });

  it("meters a finished answered leg once, by started minute", async () => {
    const { tw, minh, sid, spend, repo, id } = await rig();
    await tw.status(minh, sid, "in-progress");
    await tw.amd(minh, sid, "human");
    await tw.status(minh, sid, "completed", { CallDuration: "75" });
    await tw.status(minh, sid, "completed", { CallDuration: "75" });
    expect(spend.today().twilioUsd).toBeCloseTo(2 * 0.084 + 0.0075);
    expect(repo.campaignSpend(id)).toBeCloseTo(2 * 0.084 + 0.0075);
  });

  it("verifies the signature over the full URL, query string included", async () => {
    const { app, minh, sid } = await rig();
    // Signed for another attempt's URL, sent to this one: refused.
    const res = await signedPost(app, `/twilio/status?attempt=${minh}x`, { CallSid: sid, CallStatus: "ringing" });
    expect(res.statusCode).toBe(404); // a valid signature for that URL, but no such leg
    const forged = await app.inject({ method: "POST", url: `/twilio/status?attempt=${minh}`, payload: `CallSid=${sid}&CallStatus=ringing`,
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilio.getExpectedTwilioSignature(TOKEN, `${BASE}/twilio/status?attempt=${minh}x`, { CallSid: sid, CallStatus: "ringing" }) } });
    expect(forged.statusCode).toBe(403);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run test/telephony/callbacks.test.ts`

Expected: FAIL, because `callbacks.js` is not found.

- [ ] **Step 3: Implement**

`src/telephony/verify.ts`:
```ts
import type { FastifyRequest } from "fastify";
import type { Config } from "../config.js";
import { isValidTwilioRequest } from "./signature.js";

/** X-Twilio-Signature over the public URL Twilio called (query string included) and the posted form. */
export function twilioRequestOk(config: Config, req: FastifyRequest): boolean {
  if (!config.VALIDATE_TWILIO_SIGNATURE) return true;
  const sig = req.headers["x-twilio-signature"];
  return isValidTwilioRequest(config.TWILIO_AUTH_TOKEN, typeof sig === "string" ? sig : undefined, `${config.baseUrl}${req.url}`, (req.body ?? {}) as Record<string, string>);
}
```
`src/telephony/callbacks.ts`:
```ts
import type { FastifyInstance } from "fastify";
import type { Config } from "../config.js";
import type { Repo } from "../domain/repo.js";
import type { SpendGovernor } from "../ops/spend.js";
import { followupKey, type TwilioDialer } from "./twilio-dialer.js";
import { twilioRequestOk } from "./verify.js";

/** ?attempt=<id> or ?followup=<n>: which leg a callback is about (the dialer put it in the URL it gave Twilio). */
export function legKeyOf(query: unknown): string | null {
  const q = (query ?? {}) as Record<string, string | undefined>;
  if (q.attempt && /^[\w-]{1,80}$/.test(q.attempt)) return q.attempt;
  if (q.followup && /^\d{1,12}$/.test(q.followup)) return followupKey(Number(q.followup));
  return null;
}

/**
 * Status and async-AMD callbacks (spec §2.4). Signed, idempotent per (CallSid, event) through twilio_events, and 204 on success.
 * A replay changes nothing. An unknown leg, or a CallSid that is not the leg's, answers 404.
 */
export function registerTwilioCallbacks(app: FastifyInstance, deps: { config: Config; repo: Repo; dialer: TwilioDialer; spend?: SpendGovernor; now?: () => Date }): void {
  const now = deps.now ?? (() => new Date());

  app.post("/twilio/status", async (req, reply) => {
    if (!twilioRequestOk(deps.config, req)) return reply.code(403).send("invalid signature");
    const key = legKeyOf(req.query);
    const p = (req.body ?? {}) as Record<string, string>;
    if (!key || !p.CallSid || !p.CallStatus) return reply.code(400).send("missing leg or fields");
    if (!deps.repo.recordTwilioEvent(p.CallSid, `status:${p.CallStatus}`, now())) return reply.code(204).send();
    const out = await deps.dialer.onStatus(key, { callSid: p.CallSid, status: p.CallStatus, durationSec: Number(p.CallDuration ?? 0) || 0 });
    if (!out.known) return reply.code(404).send("unknown leg");
    if (out.ended) {
      deps.spend?.recordCall({ sandboxId: out.ended.sandboxId, campaignId: out.ended.campaignId, durationSec: out.ended.durationSec, answered: out.ended.answered });
      const call = deps.repo.findCallBySid(p.CallSid);
      if (call) deps.repo.endCall(call.id, p.CallStatus, now());
    }
    return reply.code(204).send();
  });

  app.post("/twilio/amd", async (req, reply) => {
    if (!twilioRequestOk(deps.config, req)) return reply.code(403).send("invalid signature");
    const key = legKeyOf(req.query);
    const p = (req.body ?? {}) as Record<string, string>;
    if (!key || !p.CallSid || !p.AnsweredBy) return reply.code(400).send("missing leg or fields");
    if (!deps.repo.recordTwilioEvent(p.CallSid, "amd", now())) return reply.code(204).send();
    await deps.dialer.onAmd(key, { callSid: p.CallSid, answeredBy: p.AnsweredBy });
    return reply.code(204).send();
  });
}
```
Note: `onAmd` returning `false` (a duplicate, or the leg already ended) still answers 204, because that is a valid late callback.

In `src/server.ts`:
- Delete the local `twilioOk`. Replace its two uses with `twilioRequestOk(config, req)`.
- Add `twilio?: { dialer: TwilioDialer }` to `WebDeps`.
- After the `/relay/ended` route, add `if (deps.twilio) registerTwilioCallbacks(app, { config, repo, dialer: deps.twilio.dialer, spend: deps.spend, now: deps.now });`.
- Inbound call-outs have no dialer leg and no status callback, so their minutes are metered when the relay closes. The `RelaySession` `onClosed` becomes:

  ```ts
      onClosed: (reason, callId) => {
        if (!callId) return;
        // endCall is idempotent (first reason wins); only the call that ends it is metered, once.
        if (repo.endCall(callId, reason, new Date()) && deps.spend) {
          const call = repo.getCall(callId);
          const startedAt = repo.callStartedAt(callId);
          if (call?.role === "callout" && call.direction === "inbound" && startedAt) {
            deps.spend.recordCall({ sandboxId: call.sandboxId, campaignId: null, durationSec: (Date.now() - startedAt.getTime()) / 1000, answered: false });
          }
        }
      },
  ```

  Add to `src/domain/repo.ts`: `callStartedAt(id: string): Date | null { const r = this.db.prepare("SELECT started_at FROM calls WHERE id = ?").get(id) as Row | undefined; return r ? new Date(String(r.started_at)) : null; }`. Inbound minutes are priced at the outbound rate (ruling: a slight overestimate). The `/relay/ended` route's `endCall` stays as it is: when Twilio's action callback arrives first, the call is already ended and the socket close meters nothing. That small gap is accepted, because the socket closes before the action callback in practice.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run test/telephony test/server.test.ts && npm run typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/telephony/verify.ts src/telephony/callbacks.ts src/server.ts src/domain/repo.ts test/support/twilio-driver.ts test/telephony/callbacks.test.ts
git commit -m "feat(telephony): signed, idempotent status and AMD callbacks with spend metering" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Per-role relay voices, lane lines and the outbound TwiML route

**Files:**
- Create:
  - `src/relay/voices.ts`
  - `src/conversation/lane-lines.ts`
  - `src/telephony/outbound.ts`
- Modify:
  - `src/telephony/twiml.ts` (`buildRelayTwiml` takes a `RelayVoice`; `sayTwiml`)
  - `src/server.ts` (inbound uses `voiceFor("callout")`)
  - `src/sim/sim-lane.ts` (`wrapUp` and `leaveVoicemail` use `lane-lines`)
- Test:
  - `test/relay/voices.test.ts`
  - `test/telephony/outbound.test.ts`
  - `test/telephony/twiml.test.ts` (callers updated)

**Interfaces:**
- Produces, in `src/relay/voices.ts`:
  ```ts
  export type RelayRole = "callout" | "candidate" | "followup" | "family" | "scheduler";
  export interface RelayVoice { ttsProvider: string; voice?: string; language: string; speechTimeout: number; interruptible: "any" | "speech" | "dtmf" | "none"; welcomeGreetingInterruptible: "any" | "speech" | "dtmf" | "none"; dtmfDetection: boolean }
  export function voiceFor(role: RelayRole, config: Config): RelayVoice
  ```
- Produces, in `src/conversation/lane-lines.ts`:
  - `candidateGreeting(i: { firstName: string; agency: string; client: string; when: string; reasons: string[] }): string`
  - `voicemailLine(agency: string): string`
  - `wrapUpLine(i: { firstName: string; agency: string; spoke: boolean; reason: "filled" | "held" | "closed" }): string`
- Produces, elsewhere:
  - `buildRelayTwiml(o: { wsUrl; actionUrl; greeting; parameters; voice: RelayVoice })`
  - `sayTwiml(line: string, voice: RelayVoice): string`
  - `registerOutboundTwiml(app, deps: OutboundDeps)`, where:
  ```ts
  export interface FollowupCallInfo { sandboxId: string; role: "followup" | "family" | "scheduler"; personId: string | null; greeting: string }
  export interface OutboundDeps {
    config: Config; repo: Repo; now?: () => Date;
    /** Board facts for a candidate opening; null when the campaign is unknown. */
    shiftOf(campaignId: string): { clientName: string; startAt: string } | null;
    /** The follow-up this leg is for, still owed; null hangs up. */
    followupCall?(followupId: number): FollowupCallInfo | null;
  }
  ```

Spoken lines follow commitments 1 and 5:
- **AI disclosure.** The first sentence says "AI".
- **Address.** No address before acceptance.

`speechTimeout` is ConversationRelay's documented wait after speech ends: `auto` or 600–5000 ms (https://www.twilio.com/docs/voice/twiml/connect/conversationrelay). `welcomeGreetingInterruptible`, `interruptible` (none|dtmf|speech|any) and `dtmfDetection` (boolean) are documented on the same page.

- [ ] **Step 1: Write the failing tests**

`test/relay/voices.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { candidateGreeting, voicemailLine, wrapUpLine } from "../../src/conversation/lane-lines.js";
import { voiceFor } from "../../src/relay/voices.js";
import { buildRelayTwiml, sayTwiml } from "../../src/telephony/twiml.js";

const config = loadConfig({});

describe("relay voices", () => {
  it("lets inbound callers barge in on the greeting; outbound greetings (the AI disclosure) play whole", () => {
    expect(voiceFor("callout", config)).toMatchObject({ welcomeGreetingInterruptible: "any", interruptible: "any", speechTimeout: 1500 });
    expect(voiceFor("candidate", config)).toMatchObject({ welcomeGreetingInterruptible: "none", interruptible: "any", speechTimeout: 900, dtmfDetection: true });
    for (const role of ["followup", "family", "scheduler"] as const) expect(voiceFor(role, config).welcomeGreetingInterruptible).toBe("none");
  });

  it("writes the attributes into the TwiML", () => {
    const xml = buildRelayTwiml({ wsUrl: "wss://h.example/relay", actionUrl: "https://h.example/relay/ended?callId=c", greeting: "Hi", parameters: { callId: "c" }, voice: voiceFor("candidate", config) });
    expect(xml).toContain('welcomeGreetingInterruptible="none"');
    expect(xml).toContain('speechTimeout="900"');
    expect(xml).toContain('dtmfDetection="true"');
    expect(sayTwiml("Hi & bye", voiceFor("candidate", config))).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Say language="en-US">Hi &amp; bye</Say><Hangup/></Response>');
  });
});

describe("lane lines", () => {
  const base = { firstName: "Minh", agency: "Northfield Home Care", client: "Mrs. Alvarez", when: "today at 8 a.m." };
  it("opens with the AI disclosure, the reason, and one question, no address", () => {
    expect(candidateGreeting({ ...base, reasons: ["worked with Mrs. Alvarez 3×", "12 min away"] })).toBe(
      "Hi Minh, this is Covered, the AI scheduling line for Northfield Home Care. You've worked with Mrs. Alvarez before: can you take a shift there today at 8 a.m.?");
    expect(candidateGreeting({ ...base, reasons: ["12 min away"] })).toBe(
      "Hi Minh, this is Covered, the AI scheduling line for Northfield Home Care. You're close by: can you take a shift with Mrs. Alvarez today at 8 a.m.?");
    expect(candidateGreeting({ ...base, reasons: [] })).toBe(
      "Hi Minh, this is Covered, the AI scheduling line for Northfield Home Care. Can you take a shift with Mrs. Alvarez today at 8 a.m.?");
  });
  it("leaves a voicemail with no client, time or address", () => {
    expect(voicemailLine("Northfield Home Care")).toBe("Hi, this is Covered, the AI scheduling line for Northfield Home Care, with a question about a shift. Please call us back.");
  });
  it("wraps up without claiming a held shift is covered", () => {
    expect(wrapUpLine({ firstName: "Rosa", agency: "A", spoke: true, reason: "held" })).not.toMatch(/covered|taken/);
    expect(wrapUpLine({ firstName: "Rosa", agency: "A", spoke: false, reason: "filled" })).toMatch(/^Hi Rosa, this is Covered, an AI assistant for A/);
  });
});
```
`test/telephony/outbound.test.ts`:
```ts
import formbody from "@fastify/formbody";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { Repo } from "../../src/domain/repo.js";
import { registerOutboundTwiml } from "../../src/telephony/outbound.js";
import { harness } from "../coordination/harness.js";
import { fakeSid } from "../../src/telephony/fake-twilio-rest.js";
import { liveTestConfig, TwilioDriver } from "../support/twilio-driver.js";

async function rig() {
  const h = harness();
  const id = h.callout();
  await h.coord.start(id);
  const repo = new Repo(h.db);
  const app = Fastify();
  await app.register(formbody);
  registerOutboundTwiml(app, {
    config: liveTestConfig(), repo, now: () => h.clock.now(),
    shiftOf: (cid) => { const s = h.coord.board(cid).shift; return s ? { clientName: s.clientName, startAt: s.startAt } : null; },
    followupCall: (fid) => (fid === 7 ? { sandboxId: "demo", role: "family", personId: null, greeting: "Hi Sofia, this is Covered, the AI scheduling line for Northfield Home Care." } : null),
  });
  return { h, id, repo, app, twilio: new TwilioDriver(app), minh: h.attemptOf(id, "Minh") };
}

describe("POST /twiml/outbound", () => {
  it("creates the candidate call row before answering, and carries callId and attemptId to the relay", async () => {
    const { twilio, minh, repo } = await rig();
    const res = await twilio.outbound(minh, fakeSid(1), "+15550100002");
    expect(res.statusCode).toBe(200);
    const call = repo.findCallBySid(fakeSid(1))!;
    expect(call).toMatchObject({ role: "candidate", direction: "outbound", personId: "cg_minh", attemptId: minh });
    expect(res.body).toContain(`<Parameter name="callId" value="${call.id}"/>`);
    expect(res.body).toContain(`<Parameter name="attemptId" value="${minh}"/>`);
    expect(res.body).toContain("Hi Minh, this is Covered, the AI scheduling line for Northfield Home Care.");
    expect(res.body).not.toMatch(/Street|Ave|Rd\b/);
  });

  it("reuses the row on a replay, and hangs up on a decided attempt or a follow-up no longer owed", async () => {
    const { twilio, minh, repo, h } = await rig();
    await twilio.outbound(minh, fakeSid(1), "+15550100002");
    await twilio.outbound(minh, fakeSid(1), "+15550100002");
    expect(h.db.prepare("SELECT COUNT(*) n FROM calls WHERE call_sid = ?").get(fakeSid(1))).toEqual({ n: 1 });
    h.db.prepare("UPDATE attempts SET status = 'declined' WHERE id = ?").run(minh);
    expect((await twilio.outbound(minh, fakeSid(2), "+15550100002")).body).toContain("<Hangup/>");
    expect((await twilio.outbound("fu:8", fakeSid(3), "+15550100040")).body).toContain("<Hangup/>");
    expect(repo.findCallBySid(fakeSid(3))).toBeNull();
  });

  it("serves a family follow-up with role family and its followup id", async () => {
    const { twilio, repo } = await rig();
    const res = await twilio.outbound("fu:7", fakeSid(4), "+15550100040");
    expect(res.body).toContain("Hi Sofia, this is Covered");
    expect(repo.findCallBySid(fakeSid(4))).toMatchObject({ role: "family", followupId: 7, attemptId: null });
  });

  it("refuses an unsigned request", async () => {
    const { app, minh } = await rig();
    expect((await app.inject({ method: "POST", url: `/twiml/outbound?attempt=${minh}`, payload: "CallSid=CA1" })).statusCode).toBe(403);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/relay/voices.test.ts test/telephony/outbound.test.ts`

Expected: FAIL, because the modules are not found.

- [ ] **Step 3: Implement voices, lines and TwiML**

`src/relay/voices.ts`:
```ts
import type { Config } from "../config.js";

export type RelayRole = "callout" | "candidate" | "followup" | "family" | "scheduler";
type Interrupt = "any" | "speech" | "dtmf" | "none";
export interface RelayVoice { ttsProvider: string; voice?: string; language: string; speechTimeout: number; interruptible: Interrupt; welcomeGreetingInterruptible: Interrupt; dtmfDetection: boolean }

/**
 * <ConversationRelay> attributes per role (spec §2.3; https://www.twilio.com/docs/voice/twiml/connect/conversationrelay).
 * speechTimeout (600–5000 ms after speech ends): a caller explaining an absence pauses longer than a yes/no candidate.
 * Outbound greetings carry the AI disclosure (commitment 1), so they are never cut off; inbound callers may barge in.
 */
const ROLE: Record<RelayRole, Pick<RelayVoice, "speechTimeout" | "welcomeGreetingInterruptible" | "dtmfDetection">> = {
  callout: { speechTimeout: 1500, welcomeGreetingInterruptible: "any", dtmfDetection: true },
  candidate: { speechTimeout: 900, welcomeGreetingInterruptible: "none", dtmfDetection: true },
  scheduler: { speechTimeout: 1200, welcomeGreetingInterruptible: "none", dtmfDetection: true },
  followup: { speechTimeout: 1000, welcomeGreetingInterruptible: "none", dtmfDetection: true },
  family: { speechTimeout: 1000, welcomeGreetingInterruptible: "none", dtmfDetection: true },
};

export function voiceFor(role: RelayRole, config: Config): RelayVoice {
  return { ttsProvider: config.TTS_PROVIDER, voice: config.TTS_VOICE, language: "en-US", interruptible: "any", ...ROLE[role] };
}
```
`src/conversation/lane-lines.ts`:
```ts
/**
 * What Covered says on outbound candidate legs (spec §2.3). The first sentence discloses AI (commitment 1); the question
 * names client and time but never the address (commitment 5); two sentences (commitment 3).
 */
export function candidateGreeting(i: { firstName: string; agency: string; client: string; when: string; reasons: string[] }): string {
  const hello = `Hi ${i.firstName}, this is Covered, the AI scheduling line for ${i.agency}.`;
  if (i.reasons.some((r) => r.startsWith("worked with"))) return `${hello} You've worked with ${i.client} before: can you take a shift there ${i.when}?`;
  if (i.reasons.some((r) => r.endsWith("min away"))) return `${hello} You're close by: can you take a shift with ${i.client} ${i.when}?`;
  return `${hello} Can you take a shift with ${i.client} ${i.when}?`;
}

/** A voicemail names no client, time or address (spec §4.4) and still says it is an AI. */
export function voicemailLine(agency: string): string {
  return `Hi, this is Covered, the AI scheduling line for ${agency}, with a question about a shift. Please call us back.`;
}

/** The closing line when the coordinator ends a live lane. Never "covered" or "taken" while only held (commitment 2). */
export function wrapUpLine(i: { firstName: string; agency: string; spoke: boolean; reason: "filled" | "held" | "closed" }): string {
  if (!i.spoke) return `Hi ${i.firstName}, this is Covered, an AI assistant for ${i.agency}, and the shift I was calling about is no longer open. Sorry to bother you, bye!`;
  if (i.reason === "closed") return "Good news: this shift isn't needed anymore. Thanks for picking up, bye!";
  if (i.reason === "held") return "Someone else just said yes to this shift, so I don't need you for it right now. Thanks for picking up, bye!";
  return "The shift has just been covered, so you're all set. Thanks for picking up, bye!";
}
```
In `src/sim/sim-lane.ts`:
- `wrapUp` computes `const line = wrapUpLine({ firstName: this.d.lane.firstName, agency: this.d.agencyName, spoke: this.spoke, reason });`.
- `leaveVoicemail` speaks `voicemailLine(i.agencyName)`.
- Import both from `../conversation/lane-lines.js`.

In `src/telephony/twiml.ts`, replace the voice fields of `buildRelayTwiml` with a `voice: RelayVoice` argument, and add `sayTwiml`:
```ts
export function buildRelayTwiml(o: { wsUrl: string; actionUrl: string; greeting: string; parameters: Record<string, string>; voice: RelayVoice }): string {
  const v = o.voice;
  const attrs: [string, string][] = [
    ["url", o.wsUrl],
    ["welcomeGreeting", o.greeting],
    ["welcomeGreetingInterruptible", v.welcomeGreetingInterruptible],
    ["interruptible", v.interruptible],
    ["dtmfDetection", String(v.dtmfDetection)],
    ["speechTimeout", String(v.speechTimeout)],
    ["language", v.language],
    ["ttsProvider", v.ttsProvider],
    ...(v.voice ? ([["voice", v.voice]] as [string, string][]) : []),
    ["transcriptionProvider", "Deepgram"],
  ];
  const attrText = attrs.map(([k, val]) => `${k}="${xmlEscape(val)}"`).join(" ");
  const params = Object.entries(o.parameters)
    .map(([name, value]) => `<Parameter name="${xmlEscape(name)}" value="${xmlEscape(value)}"/>`)
    .join("");
  return `${XML_HEADER}<Response><Connect action="${xmlEscape(o.actionUrl)}"><ConversationRelay ${attrText}>${params}</ConversationRelay></Connect></Response>`;
}

/** Speak one line and hang up (voicemail): replaces the live call's TwiML through a Calls update. */
export function sayTwiml(line: string, voice: RelayVoice): string {
  return `${XML_HEADER}<Response><Say language="${xmlEscape(voice.language)}">${xmlEscape(line)}</Say><Hangup/></Response>`;
}
```
In `src/server.ts` `/twiml/inbound`, pass `voice: voiceFor("callout", config)` in place of `ttsProvider`, `voice` and `language`. In `test/telephony/twiml.test.ts`, every `buildRelayTwiml({... ttsProvider, voice, language })` call becomes `buildRelayTwiml({... voice: voiceFor("callout", loadConfig({})) })`. Keep each test's assertions except the ones on the old fixed `welcomeGreetingInterruptible="any"` and `dtmfDetection`; those values are still `"any"` and `"true"` for `callout`.

- [ ] **Step 4: Implement the outbound route**

`src/telephony/outbound.ts`:
```ts
import type { FastifyInstance } from "fastify";
import type { Config } from "../config.js";
import { candidateGreeting } from "../conversation/lane-lines.js";
import { dayWord, spokenTime } from "../coordination/lines.js";
import type { Repo } from "../domain/repo.js";
import { maskPhone } from "../observability/log.js";
import { voiceFor } from "../relay/voices.js";
import { legKeyOf } from "./callbacks.js";
import { buildRelayTwiml, hangupTwiml } from "./twiml.js";
import { twilioRequestOk } from "./verify.js";

export interface FollowupCallInfo { sandboxId: string; role: "followup" | "family" | "scheduler"; personId: string | null; greeting: string }
export interface OutboundDeps {
  config: Config; repo: Repo; now?: () => Date;
  shiftOf(campaignId: string): { clientName: string; startAt: string } | null;
  followupCall?(followupId: number): FollowupCallInfo | null;
}

/** Attempts whose call may still go ahead: dialing (AMD pending) or already answered. */
const CALLABLE = new Set(["dialing", "talking"]);

/**
 * The URL Twilio fetches when an outbound leg connects (spec §2.3). Identity comes from the signed URL Covered gave Twilio,
 * never from a phone lookup. The calls row (role, attempt or follow-up, person) is written before the TwiML is returned,
 * so the relay's setup finds it. A replay of the same CallSid reuses the row.
 */
export function registerOutboundTwiml(app: FastifyInstance, deps: OutboundDeps): void {
  const { config, repo } = deps;
  const now = deps.now ?? (() => new Date());
  const sandboxId = config.DEMO_SANDBOX_ID;

  app.post("/twiml/outbound", async (req, reply) => {
    if (!twilioRequestOk(config, req)) return reply.code(403).send("invalid signature");
    const key = legKeyOf(req.query);
    const p = (req.body ?? {}) as Record<string, string>;
    const xml = (s: string) => reply.type("text/xml").send(s);
    if (!key || !p.CallSid) return xml(hangupTwiml());
    const existing = repo.findCallBySid(p.CallSid);

    if (key.startsWith("fu:")) {
      const followupId = Number(key.slice(3));
      const info = deps.followupCall?.(followupId) ?? null;
      if (!info) return xml(hangupTwiml());
      const callId = existing?.id ?? repo.createCall({
        sandboxId: info.sandboxId, callSid: p.CallSid, role: info.role, direction: "outbound", personId: info.personId,
        from: p.From ?? null, to: p.To ?? null, followupId, now: now(),
      });
      req.log.info({ callId, role: info.role, to: maskPhone(p.To) }, "outbound follow-up connected");
      return xml(buildRelayTwiml({
        wsUrl: config.wsUrl, actionUrl: `${config.baseUrl}/relay/ended?callId=${encodeURIComponent(callId)}`,
        greeting: info.greeting, parameters: { callId, role: info.role, followupId: String(followupId) }, voice: voiceFor(info.role, config),
      }));
    }

    const a = repo.attemptForCall(sandboxId, key);
    const shift = a ? deps.shiftOf(a.campaignId) : null;
    if (!a || !shift || !CALLABLE.has(a.status)) return xml(hangupTwiml());
    const callId = existing?.id ?? repo.createCall({
      sandboxId, callSid: p.CallSid, role: "candidate", direction: "outbound", personId: a.caregiverId,
      from: p.From ?? null, to: p.To ?? null, attemptId: a.attemptId, now: now(),
    });
    const when = `${dayWord(shift.startAt, now(), config.AGENCY_TZ)} at ${spokenTime(shift.startAt, config.AGENCY_TZ)}`;
    const greeting = candidateGreeting({ firstName: a.firstName, agency: config.AGENCY_NAME, client: shift.clientName, when, reasons: a.rankReasons });
    req.log.info({ callId, attemptId: a.attemptId, to: maskPhone(p.To) }, "outbound candidate leg connected");
    return xml(buildRelayTwiml({
      wsUrl: config.wsUrl, actionUrl: `${config.baseUrl}/relay/ended?callId=${encodeURIComponent(callId)}`,
      greeting, parameters: { callId, role: "candidate", attemptId: a.attemptId }, voice: voiceFor("candidate", config),
    }));
  });
}
```


- [ ] **Step 5: Run the tests**

Run: `npx vitest run test/relay test/telephony test/sim test/eval test/server.test.ts && npm run typecheck`

Expected: PASS. The SIM eval scenarios still pass with the moved lines. The voicemail wording changed, so a SIM snapshot or golden test that quotes the old voicemail sentence is updated to `voicemailLine(...)`'s text, and nothing else.

- [ ] **Step 6: Commit**

```bash
git add src/relay/voices.ts src/conversation/lane-lines.ts src/telephony/twiml.ts src/telephony/outbound.ts src/server.ts src/sim/sim-lane.ts
git add test/relay/voices.test.ts test/telephony/outbound.test.ts test/telephony/twiml.test.ts test/sim test/eval
git commit -m "feat(telephony): per-role relay attributes, candidate opening and voicemail lines, signed outbound TwiML route" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Relay plumbing: `closeWith`, `SessionControl`, engine hooks and the tool filler

**Files:**
- Modify:
  - `src/relay/session.ts` (`closeWith`, `muted`, `maxCloseMs`, the 4th factory argument)
  - `src/conversation/engine.ts` (`onTurnStart`, `onToolResult`, `fillerLine`, `fillerAfterMs`)
  - `src/server.ts` (`relayTiming?` dep passed to `RelaySession`)
- Test:
  - `test/relay/close-with.test.ts`
  - `test/conversation/engine-hooks.test.ts`

**Interfaces:**
- Produces, in `src/relay/session.ts`:
  - `export interface SessionControl { closeWith(line: string, reason: string): void; readonly callSid: string }`
  - `EngineFactory = (setup, speaker, requestEnd, control: SessionControl) => Promise<ConversationEngine | null>`
  - `SessionTiming.maxCloseMs`, default 3000
- Produces, in `src/conversation/engine.ts` (`EngineOptions`):
  - `onTurnStart?(text: string, synthetic: boolean): void`
  - `onToolResult?(t: { name: string; ok: boolean; ms: number; summary: string }): void`
  - `fillerLine?: string` (default `"One moment."`)
  - `fillerAfterMs?: number` (default 1500)
- Produces, in `src/server.ts`: `WebDeps.relayTiming?: Partial<SessionTiming>`

- [ ] **Step 1: Write the failing tests**

`test/relay/close-with.test.ts`:
```ts
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { RelaySession, type SessionControl } from "../../src/relay/session.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry } from "../../src/tools/registry.js";

class FakeSocket extends EventEmitter {
  sent: Record<string, unknown>[] = [];
  send(d: string) { this.sent.push(JSON.parse(d) as Record<string, unknown>); }
  close() { this.emit("close"); }
  frame(o: unknown) { this.emit("message", Buffer.from(JSON.stringify(o))); }
}
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
afterEach(() => vi.useRealTimers());

describe("closeWith (Review Focus 3)", () => {
  it("mutes an in-flight turn, speaks the closing line, and ends within 3 s", async () => {
    vi.useFakeTimers();
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: new Date() });
    const socket = new FakeSocket();
    let control!: SessionControl;
    new RelaySession({
      socket, log,
      createEngine: async (_setup, speaker, requestEnd, c) => {
        control = c;
        return new ConversationEngine({
          llm: new FakeLlm([{ text: ["Sure, ", "let me ", "check ", "that ", "for ", "you."], delayMs: 200 }]), system: "s",
          tools: new ToolRegistry(calloutTools()), speaker,
          toolContext: { sandboxId: "demo", callId: "c", role: "candidate", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd },
        });
      },
    });
    socket.frame({ type: "setup", sessionId: "VX1", callSid: "CA1", customParameters: { callId: "c" } });
    await vi.advanceTimersByTimeAsync(1);
    expect(control.callSid).toBe("CA1");
    socket.frame({ type: "prompt", voicePrompt: "yes I can", last: true });
    await vi.advanceTimersByTimeAsync(450); // two tokens out
    const closing = "The shift has just been covered, so you're all set. Thanks for picking up, bye!";
    control.closeWith(closing, "lost_race");
    await vi.advanceTimersByTimeAsync(3000);
    const after = socket.sent.slice(socket.sent.findIndex((m) => typeof m.token === "string" && (m.token as string).includes("covered")) + 1);
    expect(after.filter((m) => m.type === "text")).toEqual([]);
    expect(after.at(-1)).toMatchObject({ type: "end" });
    expect(JSON.parse(String((after.at(-1) as { handoffData: string }).handoffData))).toMatchObject({ reason: "lost_race" });
  });
});
```

`test/conversation/engine-hooks.test.ts`:
```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { defineTool, ToolRegistry } from "../../src/tools/registry.js";

afterEach(() => vi.useRealTimers());

function rig(toolMs: number) {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date() });
  const said: string[] = [];
  const starts: string[] = [];
  const tools: { name: string; ok: boolean }[] = [];
  const slow = defineTool({ name: "slow", description: "d", roles: ["candidate"], timeoutMs: 5000, input: z.strictObject({}),
    run: () => new Promise((r) => setTimeout(() => r({ ok: true, data: { result: "won" } }), toolMs)) });
  const engine = new ConversationEngine({
    llm: new FakeLlm([{ toolCalls: [{ id: "t1", name: "slow", input: {} }] }, { text: ["Done."] }]), system: "s",
    tools: new ToolRegistry([slow]), speaker: { say: (t) => { if (t) said.push(t); } },
    toolContext: { sandboxId: "demo", callId: "c", role: "candidate", personId: null, now: () => new Date(), repo: new Repo(db), requestEnd: () => {} },
    onTurnStart: (text) => starts.push(text), onToolResult: (t) => tools.push({ name: t.name, ok: t.ok }),
  });
  return { engine, said, starts, tools };
}

describe("engine hooks", () => {
  it("speaks a filler when a tool runs past 1.5 s (commitment 8), and reports start and tool results", async () => {
    vi.useFakeTimers();
    const { engine, said, starts, tools } = rig(2500);
    const done = engine.handleUtterance("yes");
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    expect(starts).toEqual(["yes"]);
    expect(tools).toEqual([{ name: "slow", ok: true }]);
    expect(said).toEqual(["One moment.", "Done."]);
  });

  it("stays quiet for a fast tool", async () => {
    vi.useFakeTimers();
    const { engine, said } = rig(100);
    const done = engine.handleUtterance("yes");
    await vi.advanceTimersByTimeAsync(500);
    await done;
    expect(said).toEqual(["Done."]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/relay/close-with.test.ts test/conversation/engine-hooks.test.ts`

Expected: FAIL. `control` is undefined, and there is no filler.

- [ ] **Step 3: Implement the session**

In `src/relay/session.ts`:
```ts
/** What an engine may do to its own call: close it with one line (lost race, campaign closed), and know its CallSid. */
export interface SessionControl {
  closeWith(line: string, reason: string): void;
  readonly callSid: string;
}
export type EngineFactory = (setup: SetupMessage, speaker: Speaker, requestEnd: (reason: string) => void, control: SessionControl) => Promise<ConversationEngine | null>;
```
- Add `maxCloseMs: number;` to `SessionTiming`, with doc `/** closeWith: longest wait for the closing line to play before end (spec §2.5: lost race ends ≤3 s). */`.
- Add `maxCloseMs: 3000` to `DEFAULT_TIMING`.
- Add the field `private muted = false;`.
- The speaker's first line becomes `if (this.closed || this.ended || this.muted) return;`.
- In `onSetup`, the factory call becomes `this.o.createEngine(msg, this.speaker, (reason) => { this.endRequested = reason; }, { closeWith: (line, reason) => this.closeWith(line, reason), callSid: msg.callSid })`.

Add the method:
```ts
  /**
   * Spec §2.5: stop the engine mid-turn (nothing more of that turn is sent), say one closing line, end the call once it
   * has played (at most maxCloseMs). Idempotent; a no-op once the call is ending.
   */
  closeWith(line: string, reason: string): void {
    if (this.closed || this.ended || this.muted) return;
    this.muted = true;
    this.closingReason = reason;
    this.engine?.dispose();
    this.clearSilence();
    this.clearBackstop();
    this.clearEndTimer();
    try {
      // A leading space keeps the line apart from any half-sent sentence still queued for speech.
      this.o.socket.send(textMessage(` ${line}`, true));
    } catch (err) {
      this.o.log.warn({ err }, "relay close line send failed");
    }
    this.endTimer = setTimeout(() => this.sendEnd(reason), Math.min(line.length * this.timing.msPerChar, this.timing.maxCloseMs));
  }
```
The `runTurn` guard becomes `if (!this.engine || this.closed || this.ended || this.endTimer || this.muted) return;`.

In `src/app/callout-engine.ts`, the factory takes the 4th parameter and ignores it: `return async (setup, speaker, requestEnd, _control) => {`. In `src/server.ts`:
- `WebDeps` gains `relayTiming?: Partial<SessionTiming>`;
- the `RelaySession` construction passes `timing: deps.relayTiming`.

Test factories in `test/relay/session.test.ts` and `test/app/callout-engine.test.ts` that call the factory directly must now pass a 4th argument: `{ closeWith: () => {}, callSid: "CA1" }`. Add exactly that wherever the compiler reports it.

- [ ] **Step 4: Implement the engine hooks**

In `src/conversation/engine.ts`, add to `EngineOptions`:
```ts
  /** A turn begins on this input (before the model runs): lanes record the person's words in order. */
  onTurnStart?: (text: string, synthetic: boolean) => void;
  /** Each tool's outcome, as it finishes: lanes show it as a chip. */
  onToolResult?: (t: { name: string; ok: boolean; ms: number; summary: string }) => void;
  /** Said once when tools run past fillerAfterMs, so the line is never silent for 2 s (commitment 8). Default "One moment." */
  fillerLine?: string;
  fillerAfterMs?: number;
```
In `runTurn`, right after `this.items.push({ kind: "user", text });`, add `this.o.onTurnStart?.(text, synthetic);`.

Replace the `const results = await Promise.all(...)` block with:
```ts
        let fillerSaid = false;
        const filler = setTimeout(() => {
          if (controller.signal.aborted) return;
          const line = this.o.fillerLine ?? "One moment.";
          speaker.say(line, true);
          rec.spoken += rec.spoken && !/\s$/.test(rec.spoken) ? ` ${line}` : line;
          fillerSaid = true;
        }, this.o.fillerAfterMs ?? 1500);
        let results: { toolCallId: string; content: string; isError: boolean }[];
        try {
          results = await Promise.all(
            done.assistant.toolCalls.map(async (call) => {
              const t0 = Date.now();
              const r = await tools.execute(call.name, call.input, toolContext);
              const ms = Date.now() - t0;
              rec.toolMs[call.name] = (rec.toolMs[call.name] ?? 0) + ms;
              const summary = r.ok ? String((r.data as { result?: unknown } | null)?.result ?? "ok") : r.error;
              this.o.onToolResult?.({ name: call.name, ok: r.ok, ms, summary });
              return { toolCallId: call.id, content: JSON.stringify(r), isError: !r.ok };
            }),
          );
        } finally {
          clearTimeout(filler);
        }
        // The model's next words follow a filler it did not write: tell it, so it does not repeat itself.
        if (fillerSaid) this.items.push({ kind: "operator", text: 'While the tools ran you said "One moment." to the caller.' });
```
Keep the following `this.items.push({ kind: "tool_results", results });` unchanged. The operator note must come **after** `tool_results`: move the `if (fillerSaid)` line to just below that push, because tool results must directly follow their tool_use item.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run test/relay test/conversation test/app test/server.test.ts && npm run typecheck`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/relay/session.ts src/conversation/engine.ts src/app/callout-engine.ts src/server.ts test/relay test/conversation/engine-hooks.test.ts test/app/callout-engine.test.ts
git commit -m "feat(relay): closeWith mutes an in-flight turn and ends within 3 s; engine turn/tool hooks and tool filler" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Candidate role: prompt, role kits, RelayLane and LaneHub

**Files:**
- Create:
  - `src/llm/prompts/candidate.ts`
  - `src/app/role-kits.ts`
  - `src/app/kits/candidate-kit.ts`
  - `src/relay/relay-lane.ts`
  - `src/app/lane-hub.ts`
  - `src/llm/script.ts`
- Modify:
  - `src/app/callout-engine.ts`: kits, `llmFor`, `onUsage`.
  - `src/tools/registry.ts`: `ToolContext.campaignId?`.
  - `src/tools/callout.ts`: `end_call` roles plus `followup` and `family`, and exported `endCallTool()`.
  - `src/server.ts`: `WebDeps.engine?`.
- Test: `test/app/lane-hub.test.ts` and `test/app/candidate-kit.test.ts`

**Interfaces:**
- Consumes:
  - `SessionControl` and the engine hooks (Task 12);
  - `candidateGreeting`, `voicemailLine` and `wrapUpLine` (Task 11);
  - `sayTwiml` and `voiceFor` (Task 11);
  - `TwilioDialer.leaveMessage` (Task 9);
  - `repo.attemptForCall` (Task 5);
  - `CampaignCoordinator.attachLane`, `laneTurn`, `laneTool`, `hangUpLane` and `board`.
- Produces, in `src/app/role-kits.ts`:
  ```ts
  export interface RoleSession {
    system: string; greeting: string; context: string; personId: string | null; attemptId?: string; campaignId?: string;
    hooks?: Pick<EngineOptions, "onTurnStart" | "onToolResult">; onAgentTurn?(t: TurnRecord): void;
    terminalTools?: string[]; bound?(engine: ConversationEngine): void | Promise<void>; closed?(): void;
  }
  export interface RoleKit { tools: ToolRegistry; open(call: CallRecord, control: SessionControl): RoleSession | null }
  export type RoleKits = Partial<Record<Exclude<Role, "callout">, RoleKit>>;
  export type UsageSink = (scope: { sandboxId: string; campaignId: string | null }, u: LlmUsage) => void;
  ```
- Produces, elsewhere:
  - `candidateKit(d: { repo; config; coordinator: CampaignCoordinator; hub: LaneHub; now: () => Date }): RoleKit`
  - `class RelayLane implements LaneConversation`, with:
    - `constructor(d: { attemptId; firstName; agency; coordinator: LaneSink; control: SessionControl })`;
    - `opened(greeting)`, `personSaid(text)`, `agentSaid(text, interrupted)`, `wrapUp(reason)` and `closed()`;
    - `type LaneSink = Pick<CampaignCoordinator, "laneTurn" | "hangUpLane">`.
  - `class LaneHub`, with:
    - `constructor(d: { dialer: Pick<TwilioDialer, "leaveMessage">; agency: string; voice: RelayVoice; log: MiniLog })`;
    - `bindCoordinator(c: HubCoordinator)`;
    - `register(attemptId, lane, greeting): Promise<boolean>`;
    - `onAnswered(lane: AnsweredLane): Promise<void>`;
    - `forget(attemptId)`.
  - `makeEngineFactory(deps: { repo; config; llm; log; calloutDeps?; kits?: RoleKits; llmFor?: (role: Role) => LlmAdapter; onUsage?: UsageSink })`
  - `WebDeps.engine?: { calloutDeps?: CalloutToolDeps; kits?: RoleKits; llmFor?: (role: Role) => LlmAdapter; onUsage?: UsageSink }`
  - `ScriptLlm` (test support): a `FakeLlm` whose steps may be functions of the conversation so far; steps may carry `usage`.

How a candidate leg joins up (ruling: AMD and relay order):
- **Relay setup.** The leg's relay session can open before the async AMD result (Twilio connects at once with `AsyncAmd=true`). When it does, the hub:
  - attaches the RelayLane to the coordinator exactly once;
  - records the opening that Twilio's `welcomeGreeting` just spoke.
- **AMD says machine.**
  - Covered leaves the voicemail by replacing the call's TwiML with `<Say>` and `<Hangup/>`.
  - It records that line.
  - A relay that connects after this is refused.
- **AMD says human.** No further action: the conversation is already running.

- [ ] **Step 1: Write the test support and the failing tests**

`src/llm/script.ts`:
```ts
import type { FakeStep } from "./fake.js";
import type { AssistantItem, ConversationItem, LlmAdapter, LlmEvent, LlmTurnRequest, LlmUsage } from "./types.js";

export type ScriptStep = (FakeStep & { usage?: LlmUsage }) | ((items: readonly ConversationItem[]) => FakeStep & { usage?: LlmUsage });

/** Like FakeLlm, but a step can read the conversation (e.g. answer differently after a tool result). Never touches the network. */
export class ScriptLlm implements LlmAdapter {
  readonly requests: ConversationItem[][] = [];
  private i = 0;
  constructor(private readonly steps: ScriptStep[]) {}

  async *streamTurn(req: LlmTurnRequest): AsyncIterable<LlmEvent> {
    this.requests.push(structuredClone(req.items));
    const raw = this.steps[this.i++] ?? { text: ["(no more scripted steps)"] };
    const step = typeof raw === "function" ? raw(req.items) : raw;
    let spoken = "";
    for (const delta of step.text ?? []) {
      if (step.delayMs) await new Promise((r) => setTimeout(r, step.delayMs));
      if (req.signal.aborted) throw new DOMException("The operation was aborted", "AbortError");
      spoken += delta;
      yield { type: "text", delta };
    }
    if (req.signal.aborted) throw new DOMException("The operation was aborted", "AbortError");
    const assistant: AssistantItem = { kind: "assistant", spoken, toolCalls: step.toolCalls ?? [] };
    yield { type: "done", assistant, stopReason: step.stopReason ?? (step.toolCalls?.length ? "tool_use" : "end_turn"), usage: step.usage };
  }
}
```
`test/app/lane-hub.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/config.js";
import { LaneHub } from "../../src/app/lane-hub.js";
import type { AnsweredLane } from "../../src/coordination/campaign.js";
import { RelayLane } from "../../src/relay/relay-lane.js";
import { voiceFor } from "../../src/relay/voices.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const answered = (by: "human" | "machine"): AnsweredLane => ({ attemptId: "att_1", campaignId: "c1", sandboxId: "demo", caregiverId: "cg_minh", firstName: "Minh", by, playedByAi: false });

function rig() {
  const seen: string[] = [];
  const coordinator = {
    attachLane: (id: string) => { seen.push(`attach ${id}`); },
    laneTurn: async (id: string, t: { speaker: string; text: string }) => { seen.push(`${t.speaker}: ${t.text.slice(0, 24)}`); },
    hangUpLane: async (id: string) => { seen.push(`hangup ${id}`); },
  };
  const messages: string[] = [];
  const hub = new LaneHub({ dialer: { leaveMessage: async (_k, twiml) => { messages.push(twiml); } }, agency: "Northfield Home Care", voice: voiceFor("candidate", loadConfig({})), log });
  hub.bindCoordinator(coordinator);
  const control = { closeWith: vi.fn(), callSid: "CA1" };
  const lane = new RelayLane({ attemptId: "att_1", firstName: "Minh", agency: "Northfield Home Care", coordinator, control });
  return { hub, lane, seen, messages, control };
}

describe("LaneHub joins answer and relay in either order (Review Focus 1)", () => {
  it("relay first, then human: one attach, one opening", async () => {
    const { hub, lane, seen } = rig();
    expect(await hub.register("att_1", lane, "Hi Minh, this is Covered.")).toBe(true);
    await hub.onAnswered(answered("human"));
    await hub.onAnswered(answered("human"));
    expect(seen).toEqual(["attach att_1", "agent: Hi Minh, this is Covered."]);
  });

  it("human first, then relay: the same", async () => {
    const { hub, lane, seen } = rig();
    await hub.onAnswered(answered("human"));
    expect(await hub.register("att_1", lane, "Hi Minh, this is Covered.")).toBe(true);
    expect(await hub.register("att_1", lane, "Hi Minh, this is Covered.")).toBe(false);
    expect(seen).toEqual(["attach att_1", "agent: Hi Minh, this is Covered."]);
  });

  it("machine first: voicemail once, and a later relay is refused", async () => {
    const { hub, lane, seen, messages } = rig();
    await hub.onAnswered(answered("machine"));
    await hub.onAnswered(answered("machine"));
    expect(await hub.register("att_1", lane, "Hi Minh")).toBe(false);
    expect(seen).toEqual(["agent: Hi, this is Covered, the AI"]);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("<Say");
    expect(messages[0]).not.toContain("Alvarez");
  });

  it("relay first, then machine: the opening, then the voicemail replaces the call", async () => {
    const { hub, lane, seen, messages } = rig();
    await hub.register("att_1", lane, "Hi Minh, this is Covered.");
    await hub.onAnswered(answered("machine"));
    expect(seen).toEqual(["attach att_1", "agent: Hi Minh, this is Covered.", "agent: Hi, this is Covered, the AI"]);
    expect(messages).toHaveLength(1);
  });
});

describe("RelayLane.wrapUp", () => {
  it("closes the live call with the wrap-up line once; hangs up when the session is already gone", async () => {
    const { lane, seen, control } = rig();
    await lane.opened("Hi Minh, this is Covered.");
    await lane.wrapUp("filled");
    await lane.wrapUp("filled");
    expect(control.closeWith).toHaveBeenCalledTimes(1);
    expect(control.closeWith).toHaveBeenCalledWith("The shift has just been covered, so you're all set. Thanks for picking up, bye!", "lost_race");
    const gone = rig();
    gone.lane.closed();
    await gone.lane.wrapUp("held");
    expect(gone.seen).toEqual(["hangup att_1"]);
  });
});
```
`test/app/candidate-kit.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import { makeEngineFactory } from "../../src/app/callout-engine.js";
import { candidateKit } from "../../src/app/kits/candidate-kit.js";
import { LaneHub } from "../../src/app/lane-hub.js";
import { Repo } from "../../src/domain/repo.js";
import type { SetupMessage } from "../../src/relay/protocol.js";
import { voiceFor } from "../../src/relay/voices.js";
import { harness } from "../coordination/harness.js";
import { fakeSid } from "../../src/telephony/fake-twilio-rest.js";
import { ScriptLlm, type ScriptStep } from "../../src/llm/script.js";
import { liveTestConfig } from "../support/twilio-driver.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

async function rig(steps: ScriptStep[]) {
  const h = harness();
  const id = h.callout();
  await h.coord.start(id);
  const minh = h.attemptOf(id, "Minh");
  const repo = new Repo(h.db);
  const config = liveTestConfig();
  const callId = repo.createCall({ sandboxId: "demo", callSid: fakeSid(1), role: "candidate", direction: "outbound", personId: "cg_minh", from: null, to: null, attemptId: minh, now: h.clock.now() });
  const hub = new LaneHub({ dialer: { leaveMessage: async () => {} }, agency: config.AGENCY_NAME, voice: voiceFor("candidate", config), log });
  hub.bindCoordinator(h.coord);
  const usage: number[] = [];
  const factory = makeEngineFactory({
    repo, config, llm: new ScriptLlm([]), log, llmFor: () => new ScriptLlm(steps),
    kits: { candidate: candidateKit({ repo, config, coordinator: h.coord, hub, now: () => h.clock.now() }) },
    onUsage: (_s, u) => usage.push(u.outputTokens),
  });
  const said: string[] = [];
  const setup = { type: "setup", sessionId: "VX1", callSid: fakeSid(1), customParameters: { callId, role: "candidate", attemptId: minh } } as SetupMessage;
  const control = { closeWith: vi.fn(), callSid: fakeSid(1) };
  return { h, id, minh, repo, factory, setup, control, said, usage, speaker: { say: (t: string) => { if (t) said.push(t); } } };
}

describe("candidate kit", () => {
  it("books on a clear yes, then shows the opening, the yes, the tool and the reply on the lane", async () => {
    const r = await rig([
      { toolCalls: [{ id: "t1", name: "accept_shift", input: {} }], usage: { inputTokens: 900, outputTokens: 12 } },
      (items) => ({ text: [JSON.stringify(items.at(-1)).includes('"won"') ? "You're booked. Thank you so much!" : "Sorry."], usage: { inputTokens: 950, outputTokens: 9 } }),
    ]);
    const engine = await r.factory(r.setup, r.speaker, () => {}, r.control);
    expect(engine).not.toBeNull();
    await engine!.handleUtterance("Yes, I can do it.");
    await r.h.coord.idle();
    expect(r.h.types(r.id)).toContain("shift.filled");
    const lane = r.h.events.forCampaign(r.id).filter((e) => (e.type === "attempt.turn" || e.type === "attempt.tool") && e.attemptId === r.minh)
      .map((e) => (e.type === "attempt.turn" ? `${e.speaker}: ${e.text}` : `tool ${e.name} ${e.summary}`));
    expect(lane).toEqual([
      "agent: Hi Minh, this is Covered, the AI scheduling line for Northfield Home Care. You've worked with Mrs. Alvarez before: can you take a shift there today at 8 a.m.?",
      "person: Yes, I can do it.",
      "tool accept_shift won",
      "agent: You're booked. Thank you so much!",
    ]);
    expect(r.usage).toEqual([12, 9]);
  });

  it("refuses a relay for a decided attempt, a CallSid mismatch, or a second session", async () => {
    const r = await rig([]);
    expect(await r.factory({ ...r.setup, callSid: fakeSid(9) }, r.speaker, () => {}, r.control)).toBeNull();
    expect(await r.factory(r.setup, r.speaker, () => {}, r.control)).not.toBeNull();
    expect(await r.factory(r.setup, r.speaker, () => {}, r.control)).toBeNull();
    r.h.db.prepare("UPDATE attempts SET status = 'declined' WHERE id = ?").run(r.minh);
    const fresh = await rig([]);
    fresh.h.db.prepare("UPDATE attempts SET status = 'declined' WHERE id = ?").run(fresh.minh);
    expect(await fresh.factory(fresh.setup, fresh.speaker, () => {}, fresh.control)).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/app/lane-hub.test.ts test/app/candidate-kit.test.ts`

Expected: FAIL, because the modules are not found.

- [ ] **Step 3: Implement the prompt, RelayLane and LaneHub**

`src/llm/prompts/candidate.ts`:
```ts
/** System prompt for an outbound offer call (spec §2.3; the eight commitments of spec v2 §4.2). */
export function candidateSystemPrompt(agency: string): string {
  return [
    `You are Covered, the AI scheduling line for ${agency}, on a phone call offering one open home-care shift to one caregiver.`,
    "You already said the opening (it disclosed you are an AI and asked if they can take the shift). Continue from there.",
    "Rules you never break:",
    "- At most two short sentences per turn. Plain spoken English, no lists, no markdown.",
    "- Never say the shift is booked, covered or theirs unless accept_shift returned result \"won\" in this call.",
    "- Never give the client's address or care details unless accept_shift returned \"won\"; then they are in its result.",
    "- Before accept_shift, decline_shift, offer_partial or opt_out_of_calls, the caregiver must have clearly said so; if unsure, ask one yes/no question first.",
    "- If they ask to stop being called, confirm in one question, then call opt_out_of_calls.",
    "- If they mention an emergency or someone in danger, tell them to call 911 now, then end the call.",
    "- A key press arrives as \"[caller pressed N]\": 1 means yes, 2 means no.",
    "- If accept_shift returns \"lost\" or \"no_longer_needed\", say its line, thank them, and end the call.",
    "- After the outcome is settled and you said goodbye, call end_call.",
    "- Never mention other caregivers by name, and never say why the shift is open.",
  ].join("\n");
}

export function candidateContext(i: { firstName: string; client: string; when: string; reasons: string[]; scheduler: string }): string {
  return `[call facts] Caregiver: ${i.firstName}. Client: ${i.client}. Shift: ${i.when}. Why them: ${i.reasons.join("; ") || "none given"}. ` +
    `Scheduler: ${i.scheduler}. The opening you spoke is the next message.`;
}
```
`src/relay/relay-lane.ts`:
```ts
import type { CampaignCoordinator, LaneConversation } from "../coordination/campaign.js";
import { wrapUpLine } from "../conversation/lane-lines.js";
import type { SessionControl } from "./session.js";

export type LaneSink = Pick<CampaignCoordinator, "laneTurn" | "hangUpLane">;

/**
 * The coordinator's view of one real candidate call (spec §2.5). Turns go to the Board as they happen. wrapUp
 * (filled, held, closed) speaks one closing line through the live session and ends it within 3 s, or just hangs up when
 * the session is already gone.
 */
export class RelayLane implements LaneConversation {
  private spoke = false;
  private done = false;
  private sessionGone = false;

  constructor(private readonly d: { attemptId: string; firstName: string; agency: string; coordinator: LaneSink; control: SessionControl }) {}

  async opened(greeting: string): Promise<void> {
    this.spoke = true;
    await this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "agent", text: greeting });
  }

  personSaid(text: string): void {
    if (this.done) return;
    void this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "person", text });
  }

  agentSaid(text: string, interrupted: boolean): void {
    if (this.done || !text.trim()) return;
    this.spoke = true;
    void this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "agent", text: text.trim(), interrupted });
  }

  async wrapUp(reason: "filled" | "held" | "closed"): Promise<void> {
    if (this.done) return;
    this.done = true;
    if (this.sessionGone) {
      await this.d.coordinator.hangUpLane(this.d.attemptId);
      return;
    }
    const line = wrapUpLine({ firstName: this.d.firstName, agency: this.d.agency, spoke: this.spoke, reason });
    await this.d.coordinator.laneTurn(this.d.attemptId, { speaker: "agent", text: line });
    this.d.control.closeWith(line, reason === "closed" ? "campaign_closed" : "lost_race");
  }

  /** The relay session closed (hang-up, voicemail TwiML, end sent). */
  closed(): void {
    this.sessionGone = true;
  }
}
```
`src/app/lane-hub.ts`:
```ts
import type { AnsweredLane, CampaignCoordinator } from "../coordination/campaign.js";
import { voicemailLine } from "../conversation/lane-lines.js";
import type { RelayLane } from "../relay/relay-lane.js";
import type { MiniLog } from "../relay/session.js";
import type { RelayVoice } from "../relay/voices.js";
import { sayTwiml } from "../telephony/twiml.js";
import type { TwilioDialer } from "../telephony/twilio-dialer.js";

export type HubCoordinator = Pick<CampaignCoordinator, "attachLane" | "laneTurn" | "hangUpLane">;

/**
 * Joins the two halves of a candidate leg that arrive in either order (Review Focus 1): the relay session (setup) and
 * the AMD answer. Attaches each lane to the coordinator exactly once and records the opening once; a machine gets the
 * voicemail once and any later relay is refused.
 */
export class LaneHub {
  private coordinator: HubCoordinator | null = null;
  private readonly registered = new Set<string>();
  private readonly machines = new Set<string>();

  constructor(private readonly d: { dialer: Pick<TwilioDialer, "leaveMessage">; agency: string; voice: RelayVoice; log: MiniLog }) {}

  bindCoordinator(c: HubCoordinator): void { this.coordinator = c; }

  async register(attemptId: string, lane: RelayLane, greeting: string): Promise<boolean> {
    const c = this.coordinator;
    if (!c || this.machines.has(attemptId) || this.registered.has(attemptId)) return false;
    this.registered.add(attemptId);
    c.attachLane(attemptId, lane);
    await lane.opened(greeting);
    return true;
  }

  async onAnswered(lane: AnsweredLane): Promise<void> {
    const c = this.coordinator;
    if (!c || lane.by !== "machine" || this.machines.has(lane.attemptId)) return;
    this.machines.add(lane.attemptId);
    const line = voicemailLine(this.d.agency);
    await c.laneTurn(lane.attemptId, { speaker: "agent", text: line });
    // Replaces the ConversationRelay session with <Say>…<Hangup/>; the status callback then ends the leg.
    await this.d.dialer.leaveMessage(lane.attemptId, sayTwiml(line, this.d.voice));
  }

  forget(attemptId: string): void {
    this.registered.delete(attemptId);
    this.machines.delete(attemptId);
  }
}
```
(The machine path never hangs up itself: `<Hangup/>` in the TwiML ends the call, and `TimeLimit` plus the coordinator's backstop catch a voicemail that never ends.)

- [ ] **Step 4: Implement role kits, the candidate kit and the factory**

`src/tools/registry.ts` `ToolContext` gains:
```ts
  /** Scheduler and follow-up calls: the campaign this call is about. */
  campaignId?: string;
```
In `src/tools/callout.ts`, the `end_call` roles become `["callout", "candidate", "scheduler", "followup", "family"]`. Then add:
```ts
/** end_call alone, for the roles that do not get the callout tools. */
export function endCallTool(): ToolSpec<any> {
  return calloutTools().find((t) => t.name === "end_call")!;
}
```
`src/app/role-kits.ts`:
```ts
import type { ConversationEngine, EngineOptions } from "../conversation/engine.js";
import type { CallRecord, Role, TurnRecord } from "../domain/types.js";
import type { LlmUsage } from "../llm/types.js";
import type { SessionControl } from "../relay/session.js";
import type { ToolRegistry } from "../tools/registry.js";

/** Everything one outbound call of a role needs, built when its relay session connects. */
export interface RoleSession {
  system: string;
  /** What Twilio's welcomeGreeting already said; seeded as the assistant's first turn. */
  greeting: string;
  /** Call facts, seeded as the first user item. */
  context: string;
  personId: string | null;
  attemptId?: string;
  campaignId?: string;
  hooks?: Pick<EngineOptions, "onTurnStart" | "onToolResult">;
  onAgentTurn?(t: TurnRecord): void;
  terminalTools?: string[];
  bound?(engine: ConversationEngine): void | Promise<void>;
  closed?(): void;
}

export interface RoleKit {
  tools: ToolRegistry;
  /** null refuses the session (decided attempt, follow-up no longer owed, …). */
  open(call: CallRecord, control: SessionControl): RoleSession | null;
}

export type RoleKits = Partial<Record<Exclude<Role, "callout">, RoleKit>>;
export type UsageSink = (scope: { sandboxId: string; campaignId: string | null }, u: LlmUsage) => void;
```
`src/app/kits/candidate-kit.ts`:
```ts
import type { Config } from "../../config.js";
import type { CampaignCoordinator } from "../../coordination/campaign.js";
import { dayWord, spokenTime } from "../../coordination/lines.js";
import { candidateGreeting } from "../../conversation/lane-lines.js";
import type { Repo } from "../../domain/repo.js";
import { candidateContext, candidateSystemPrompt } from "../../llm/prompts/candidate.js";
import { RelayLane } from "../../relay/relay-lane.js";
import { candidateTools } from "../../tools/candidate.js";
import { endCallTool } from "../../tools/callout.js";
import { ToolRegistry } from "../../tools/registry.js";
import type { LaneHub } from "../lane-hub.js";
import type { RoleKit } from "../role-kits.js";

const CALLABLE = new Set(["dialing", "talking"]);

export function candidateKit(d: { repo: Repo; config: Config; coordinator: CampaignCoordinator; hub: LaneHub; now: () => Date }): RoleKit {
  const c = d.coordinator;
  const tools = new ToolRegistry([
    ...candidateTools({ actions: { accept: (i) => c.accept(i), decline: (i) => c.decline(i), partial: (i) => c.partial(i), optOut: (i) => c.optOut(i) } }),
    endCallTool(),
  ]);
  const system = candidateSystemPrompt(d.config.AGENCY_NAME);
  return {
    tools,
    open(call, control) {
      if (!call.attemptId) return null;
      const a = d.repo.attemptForCall(call.sandboxId, call.attemptId);
      const shift = a ? c.board(a.campaignId).shift : null;
      if (!a || !shift || !CALLABLE.has(a.status)) return null;
      const tz = d.config.AGENCY_TZ;
      const when = `${dayWord(shift.startAt, d.now(), tz)} at ${spokenTime(shift.startAt, tz)}`;
      // The same words the outbound TwiML route gave Twilio as welcomeGreeting (same inputs, same function).
      const greeting = candidateGreeting({ firstName: a.firstName, agency: d.config.AGENCY_NAME, client: shift.clientName, when, reasons: a.rankReasons });
      const lane = new RelayLane({ attemptId: a.attemptId, firstName: a.firstName, agency: d.config.AGENCY_NAME, coordinator: c, control });
      return {
        system, greeting, personId: a.caregiverId, attemptId: a.attemptId, campaignId: a.campaignId,
        context: candidateContext({ firstName: a.firstName, client: shift.clientName, when, reasons: a.rankReasons, scheduler: d.repo.schedulerName(call.sandboxId) }),
        hooks: {
          onTurnStart: (text, synthetic) => { if (!synthetic) lane.personSaid(text); },
          onToolResult: (t) => { void c.laneTool(a.attemptId, t); },
        },
        onAgentTurn: (t) => lane.agentSaid(t.spoken, t.interrupted),
        bound: async () => { await d.hub.register(a.attemptId, lane, greeting); },
        closed: () => { lane.closed(); d.hub.forget(a.attemptId); },
      };
    },
  };
}
```
In `src/app/callout-engine.ts`, extend the deps and add the role branch at the top of the returned factory. The callout path stays as it is, except for `onUsage`.
```ts
export function makeEngineFactory(deps: {
  repo: Repo; config: Config; llm: LlmAdapter; log: MiniLog; calloutDeps?: CalloutToolDeps;
  kits?: RoleKits; llmFor?: (role: Role) => LlmAdapter; onUsage?: UsageSink;
}): EngineFactory {
  // … existing registry, system, live …
  return async (setup, speaker, requestEnd, control) => {
    const callId = setup.customParameters?.callId;
    const call = callId ? deps.repo.getCall(callId) : null;
    if (!call) return null;
    const refuse = (reason: string): null => {
      deps.log.warn({ callId: call.id, reason }, "refused relay session");
      return null;
    };
    if (!setup.callSid || setup.callSid !== call.callSid) return refuse("callsid_mismatch");
    if (deps.repo.isCallEnded(call.id)) return refuse("call_ended");
    if (live.has(call.id)) return refuse("already_bound");
    if (call.role !== "callout") {
      const kit = deps.kits?.[call.role];
      const s = kit?.open(call, control) ?? null;
      if (!kit || !s) return refuse("no_session_for_role");
      const engine = new ConversationEngine({
        llm: deps.llmFor?.(call.role) ?? deps.llm, system: s.system, greeting: s.greeting, tools: kit.tools, speaker,
        terminalTools: s.terminalTools,
        toolContext: {
          sandboxId: call.sandboxId, callId: call.id, role: call.role, personId: s.personId, attemptId: s.attemptId, campaignId: s.campaignId,
          now: () => new Date(), repo: deps.repo, requestEnd,
        },
        ...s.hooks,
        onTurn: (t) => { deps.repo.recordTurn(call.id, t); s.onAgentTurn?.(t); },
        onUsage: (u) => deps.onUsage?.({ sandboxId: call.sandboxId, campaignId: s.campaignId ?? null }, u),
        onError: (err) => deps.log.error({ err, callId: call.id, role: call.role }, "conversation turn failed"),
      });
      const dispose = engine.dispose.bind(engine);
      engine.dispose = () => { live.delete(call.id); s.closed?.(); dispose(); };
      engine.seed([{ kind: "user", text: s.context }, { kind: "assistant", spoken: s.greeting, toolCalls: [] }]);
      live.add(call.id);
      await s.bound?.(engine);
      return engine;
    }
    // … the existing callout path from `const now = new Date();` on, with two changes to its ConversationEngine options:
    //     llm: deps.llmFor?.("callout") ?? deps.llm,      (the call-out is a live voice call too: VOICE_MODEL, spec §2.9)
    //     onUsage: (u) => deps.onUsage?.({ sandboxId: call.sandboxId, campaignId: null }, u),
  };
}
```
(The callout path's existing `if (!call || call.role !== "callout") return null;` and its three refusals move above, as shown, and are shared by every role.)

In `src/server.ts`:
- `WebDeps` gains `engine?: { calloutDeps?: CalloutToolDeps; kits?: RoleKits; llmFor?: (role: Role) => LlmAdapter; onUsage?: UsageSink }`.
- The factory becomes `makeEngineFactory({ repo, config, llm: deps.llm, log, ...deps.engine })`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run test/app test/relay test/tools test/conversation && npm run typecheck`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/llm/prompts/candidate.ts src/app/role-kits.ts src/app/kits/candidate-kit.ts src/relay/relay-lane.ts src/app/lane-hub.ts src/app/callout-engine.ts src/tools/registry.ts src/tools/callout.ts src/server.ts
git add src/llm/script.ts test/app/lane-hub.test.ts test/app/candidate-kit.test.ts
git commit -m "feat(app): candidate role on real calls: prompt, role kits, RelayLane, LaneHub joining AMD and relay in any order" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Follow-up and family calls, consumed exactly once

**Files:**
- Create:
  - `src/app/followups.ts`
  - `src/llm/prompts/followup.ts`
  - `src/tools/followup.ts`
  - `src/app/kits/followup-kit.ts`
- Test: `test/app/followups.test.ts`

**Interfaces:**
- Consumes:
  - `followup.planned` (with `toId`, Task 3);
  - the `followups` table (Task 4);
  - `TwilioDialer.placeFollowup`, `leaveMessage`, `setFollowupHandlers` and `followupKey` (Task 9);
  - `FollowupCallInfo` (Task 11);
  - `RoleKit` (Task 13).
- Produces:
  - `followupOpening(i: { kind: FollowupKind; toName: string; agency: string; line: string }): string`
  - `followupSystemPrompt(agency: string): string`
  - `followupTools(d: { heard(callId: string, ctx: ToolContext): void }): ToolSpec[]`, which returns `confirm_heard` and `end_call`
  - `followupKit(d: { dispatcher: FollowupDispatcher; config: Config }): RoleKit`, for the roles `followup` and `family`
  - `class FollowupDispatcher`:
  ```ts
  constructor(d: { db: Db; repo: Repo; events: EventStore; dialer: FollowupDialer; config: Config; clock: Clock; log: MiniLog;
    retryMs?: number /* 5000 */; maxRetries?: number /* 6 */; maxAgeMs?: number /* 30 min */ })
  start(): void; stop(): void; recover(): Promise<void>
  consider(e: CampaignEvent): Promise<void>
  answered(followupId: number, by: "human" | "machine"): Promise<void>
  ended(followupId: number, result: DialEndResult): void
  heard(followupId: number): void
  opening(followupId: number): FollowupCallInfo | null
  hasReplacement(campaignId: string): boolean
  row(followupId: number): FollowupRow | null
  ```
  - `type FollowupDialer = Pick<TwilioDialer, "placeFollowup" | "leaveMessage" | "setFollowupHandlers">`

The dispatcher keys each row by the id of the event that planned it. That gives four guarantees:
- **Event replays.** A replayed event, a second subscriber pass or a recovery scan inserts nothing new.
- **Status.** A row moves through `planned → dialing → done | no_answer | failed`, or straight to `skipped` or `expired`.
- **Roles.** Family calls use role `family`. The callback, replacement and hold-released calls use role `followup`.
- **Personal identity.** The callee never learns the absence reason (commitment 6): the family line comes from `lines.family`, which has none.

- [ ] **Step 1: Write the failing test**

`test/app/followups.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import { FollowupDispatcher } from "../../src/app/followups.js";
import { Repo } from "../../src/domain/repo.js";
import { followupOpening } from "../../src/llm/prompts/followup.js";
import type { DialResult } from "../../src/telephony/dialer.js";
import type { FollowupLegHandlers } from "../../src/telephony/twilio-dialer.js";
import { answer, harness } from "../coordination/harness.js";
import { liveTestConfig } from "../support/twilio-driver.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

class FakeFollowupDialer {
  placed: { followupId: number; to: string }[] = [];
  messages: string[] = [];
  handlers: FollowupLegHandlers | null = null;
  next: DialResult[] = [];
  setFollowupHandlers(h: FollowupLegHandlers) { this.handlers = h; }
  async placeFollowup(i: { followupId: number; to: string }): Promise<DialResult> {
    const r = this.next.shift() ?? { ok: true, callSid: `CA${i.followupId}` };
    if (r.ok) this.placed.push({ followupId: i.followupId, to: i.to });
    return r;
  }
  async leaveMessage(_k: string, twiml: string) { this.messages.push(twiml); }
}

async function filledWithCallback() {
  const h = harness({ scripts: { cg_minh: answer() } });
  const id = h.callout();
  h.db.prepare("UPDATE campaigns SET followup_preference = 'callback' WHERE id = ?").run(id);
  await h.coord.start(id);
  await h.clock.advance(4000);
  await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
  await h.coord.idle();
  return { h, id };
}

function dispatcher(h: ReturnType<typeof harness>, dialer = new FakeFollowupDialer(), extra: { retryMs?: number } = {}) {
  const d = new FollowupDispatcher({ db: h.db, repo: new Repo(h.db), events: h.events, dialer, config: liveTestConfig(), clock: h.clock, log, ...extra });
  return { d, dialer };
}

describe("follow-up wording", () => {
  it("is two sentences, discloses AI first, and never says why someone is absent", () => {
    const agency = "Northfield Home Care";
    expect(followupOpening({ kind: "family", toName: "Sofia", agency, line: "Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m." }))
      .toBe("Hi Sofia, this is Covered, the AI scheduling line for Northfield Home Care. Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m.");
    expect(followupOpening({ kind: "callback", toName: "Lan", agency, line: "Good news: Minh is covering Mrs. Alvarez at 8 a.m. You're all set." }))
      .toBe("Hi Lan, this is Covered, the AI scheduling line for Northfield Home Care, calling you back. Good news: Minh is covering Mrs. Alvarez at 8 a.m.");
    expect(followupOpening({ kind: "hold_released", toName: "Minh", agency, line: "Thanks for saying yes, Minh. Mrs. Alvarez's shift won't go ahead with you after all, so you're free." }))
      .toBe("Hi Minh, this is Covered, the AI scheduling line for Northfield Home Care, calling you back. Mrs. Alvarez's shift won't go ahead with you after all, so you're free.");
  });
});

describe("FollowupDispatcher", () => {
  it("places the family and callback calls once each, even when the events are seen again", async () => {
    const { h, id } = await filledWithCallback();
    const { d, dialer } = dispatcher(h);
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(dialer.placed.map((p) => p.to).sort()).toEqual(["+15550100001", "+15550100040"]);
    const rows = h.db.prepare("SELECT kind, to_name, status FROM followups ORDER BY kind").all();
    expect(rows).toEqual([{ kind: "callback", to_name: "Lan", status: "dialing" }, { kind: "family", to_name: "Sofia", status: "dialing" }]);
    const family = h.db.prepare("SELECT event_id FROM followups WHERE kind = 'family'").get() as { event_id: number };
    expect(d.opening(family.event_id))
      .toMatchObject({ role: "family", personId: null, greeting: expect.stringMatching(/^Hi Sofia, this is Covered, the AI scheduling line/) });
  });

  it("skips opted-out caregivers for replacement and hold-released calls (Review Focus 4), but honours a callback", async () => {
    const { h, id } = await filledWithCallback();
    h.db.prepare("UPDATE caregivers SET calls_opt_in = 0, opted_out_at = ? WHERE id IN ('cg_lan', 'cg_grace')").run(h.clock.now().toISOString());
    const { d, dialer } = dispatcher(h);
    const at = h.clock.now().toISOString();
    const planned = (eid: number, kind: "replacement" | "hold_released", toId: string, to: string) =>
      ({ id: eid, sandboxId: "demo", campaignId: id, at, type: "followup.planned", kind, to, toId, line: "Thanks for saying yes, Grace. x." }) as const;
    await d.consider(planned(90_001, "hold_released", "cg_grace", "Grace"));
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(h.db.prepare("SELECT status FROM followups WHERE event_id = 90001").get()).toEqual({ status: "skipped" });
    expect(dialer.placed.map((p) => p.to)).toContain("+15550100001"); // Lan asked for the callback in this very call
  });

  it("recover places each unconsumed follow-up once after a restart and expires stale ones (Review Focus 5)", async () => {
    const { h, id } = await filledWithCallback();
    const first = dispatcher(h, Object.assign(new FakeFollowupDialer(), { next: [{ ok: false, error: "twilio_500" }, { ok: false, error: "twilio_500" }] }));
    for (const e of h.events.forCampaign(id)) await first.d.consider(e);
    h.db.prepare("UPDATE followups SET status = 'planned'").run(); // as if the process died before dialing
    const fresh = dispatcher(h);
    await fresh.d.recover();
    await fresh.d.recover();
    expect(fresh.dialer.placed).toHaveLength(2);
    h.db.prepare("UPDATE followups SET status = 'planned', created_at = '2026-12-10T09:00:00.000Z'").run();
    const late = dispatcher(h);
    await late.d.recover();
    expect(late.dialer.placed).toHaveLength(0);
    expect(h.db.prepare("SELECT DISTINCT status FROM followups").all()).toEqual([{ status: "expired" }]);
  });

  it("retries a follow-up the leg cap refused, and leaves a voicemail when a machine answers", async () => {
    const { h, id } = await filledWithCallback();
    const fd = Object.assign(new FakeFollowupDialer(), { next: [{ ok: false, error: "cap" } as DialResult] });
    const { d } = dispatcher(h, fd, { retryMs: 1000 });
    d.start();
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(fd.placed).toHaveLength(1);
    await h.clock.advance(1000);
    expect(fd.placed).toHaveLength(2);
    const fid = fd.placed[0]!.followupId;
    await fd.handlers!.answered(fid, "machine");
    expect(fd.messages[0]).toContain("this is Covered, the AI scheduling line");
    await fd.handlers!.ended(fid, "completed", 20);
    expect(d.row(fid)?.status).toBe("no_answer");
    d.stop();
  });

  it("says a replacement call is planned, for the approve route's `notifying`", async () => {
    const { h, id } = await filledWithCallback();
    const { d } = dispatcher(h);
    expect(d.hasReplacement(id)).toBe(false);
    await d.consider({ id: 90_002, sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "followup.planned", kind: "replacement", to: "Minh", toId: "cg_minh", line: "Good news, Minh: Dana confirmed it, so you're booked for Mrs. Alvarez today at 8 a.m." });
    expect(d.hasReplacement(id)).toBe(true);
  });
});
```
- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run test/app/followups.test.ts`

Expected: FAIL, because the modules are not found.

- [ ] **Step 3: Implement wording, tools and the dispatcher**

`src/llm/prompts/followup.ts`:
```ts
import type { FollowupKind } from "../../shared/events.js";

/**
 * The opening of a follow-up call: an AI disclosure, then the news, in two sentences (commitments 1 and 3).
 * `line` is what the coordinator planned (lines.ts); only its news sentence is kept.
 */
export function followupOpening(i: { kind: FollowupKind; toName: string; agency: string; line: string }): string {
  const hello = i.kind === "family"
    ? `Hi ${i.toName}, this is Covered, the AI scheduling line for ${i.agency}.`
    : `Hi ${i.toName}, this is Covered, the AI scheduling line for ${i.agency}, calling you back.`;
  const news = i.kind === "callback" ? i.line.replace(/ You're all set\.$/, "")
    : i.kind === "hold_released" ? i.line.replace(`Thanks for saying yes, ${i.toName}. `, "")
    : i.line;
  return `${hello} ${news}`;
}

export function followupSystemPrompt(agency: string): string {
  return [
    `You are Covered, the AI scheduling line for ${agency}, on a short call delivering one piece of news you already said in your opening.`,
    "At most two short sentences per turn. Answer simple questions about the news only; for anything else, say the scheduler will call them.",
    "Never give an address or care details, and never say why anyone is absent.",
    "If they mention an emergency, tell them to call 911 now, then end the call.",
    "When they acknowledge the news, call confirm_heard, say a short goodbye, then call end_call.",
  ].join("\n");
}
```
`src/tools/followup.ts`:
```ts
import { z } from "zod";
import { endCallTool } from "./callout.js";
import { defineTool, type ToolContext, type ToolSpec } from "./registry.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function followupTools(d: { heard(callId: string, ctx: ToolContext): void }): ToolSpec<any>[] {
  const confirmHeard = defineTool({
    name: "confirm_heard",
    description: "The person acknowledged the news. Call once, before saying goodbye.",
    roles: ["followup", "family"],
    input: z.strictObject({}),
    run(_input, ctx) {
      d.heard(ctx.callId, ctx);
      return { ok: true, data: { noted: true } };
    },
  });
  return [confirmHeard, endCallTool()];
}
```
`src/app/followups.ts`:
```ts
import type { Config } from "../config.js";
import type { Clock } from "../coordination/clock.js";
import type { EventStore } from "../coordination/events.js";
import type { Db } from "../domain/db.js";
import type { Repo } from "../domain/repo.js";
import { followupOpening } from "../llm/prompts/followup.js";
import type { MiniLog } from "../relay/session.js";
import { voiceFor } from "../relay/voices.js";
import type { CampaignEvent, FollowupKind } from "../shared/events.js";
import type { DialEndResult } from "../telephony/dialer.js";
import type { FollowupCallInfo } from "../telephony/outbound.js";
import { sayTwiml } from "../telephony/twiml.js";
import { followupKey, type TwilioDialer } from "../telephony/twilio-dialer.js";

export type FollowupDialer = Pick<TwilioDialer, "placeFollowup" | "leaveMessage" | "setFollowupHandlers">;
type RowKind = FollowupKind | "scheduler";
export interface FollowupRow {
  eventId: number; sandboxId: string; campaignId: string; kind: RowKind; toId: string | null; toName: string; line: string;
  status: "planned" | "dialing" | "done" | "no_answer" | "skipped" | "expired" | "failed"; createdAt: string;
}

/**
 * Turns planned follow-ups into calls, each exactly once (spec §2.6). The row is keyed by the planning event's id, so
 * replays and recovery insert nothing new. Follow-ups are never blocked by the spend gate (ruling): they tell people
 * what was already decided. Opted-out caregivers are not called for replacement or hold-released news.
 */
export class FollowupDispatcher {
  private unsubscribe: (() => void) | null = null;
  private readonly retries = new Map<number, number>();
  /** Follow-ups that reached a machine: a completed call is then no_answer, not done. */
  private readonly voicemail = new Set<number>();
  private readonly timers = new Set<{ cancel(): void }>();

  constructor(private readonly d: {
    db: Db; repo: Repo; events: EventStore; dialer: FollowupDialer; config: Config; clock: Clock; log: MiniLog;
    retryMs?: number; maxRetries?: number; maxAgeMs?: number;
  }) {
    d.dialer.setFollowupHandlers({ answered: (id, by) => this.answered(id, by), ended: (id, result) => this.ended(id, result) });
  }

  start(): void {
    this.unsubscribe ??= this.d.events.subscribe((e) => { void this.consider(e).catch((err) => this.d.log.error({ err }, "follow-up failed")); });
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const t of this.timers) t.cancel();
    this.timers.clear();
  }

  /** After a restart: owed calls younger than maxAge are placed (once); older ones expire. Planning events are rescanned too. */
  async recover(): Promise<void> {
    const now = this.d.clock.now().getTime();
    const cutoff = new Date(now - (this.d.maxAgeMs ?? 30 * 60_000)).toISOString();
    this.d.db.prepare("UPDATE followups SET status = 'expired', updated_at = ? WHERE status IN ('planned','dialing') AND created_at < ?")
      .run(new Date(now).toISOString(), cutoff);
    const recent = this.d.db.prepare("SELECT id FROM events WHERE type = 'followup.planned' AND at >= ? ORDER BY id").all(cutoff) as { id: number }[];
    for (const { id } of recent) {
      const e = this.d.events.byId(id);
      if (e) await this.consider(e);
    }
    const owed = this.d.db.prepare("SELECT event_id FROM followups WHERE status = 'planned' ORDER BY event_id").all() as { event_id: number }[];
    for (const r of owed) await this.place(r.event_id);
  }

  async consider(e: CampaignEvent): Promise<void> {
    if (e.type !== "followup.planned") return;
    const at = this.d.clock.now().toISOString();
    const ins = this.d.db.prepare(`INSERT OR IGNORE INTO followups (event_id, sandbox_id, campaign_id, kind, to_id, to_name, line, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)`).run(e.id, e.sandboxId, e.campaignId, e.kind, e.toId ?? null, e.to, e.line, e.at, at);
    if (Number(ins.changes) !== 1) return;
    if ((e.kind === "replacement" || e.kind === "hold_released") && e.toId && this.optedOut(e.toId)) {
      this.setStatus(e.id, "skipped");
      this.d.log.info({ followupId: e.id, kind: e.kind }, "follow-up skipped: caregiver opted out");
      return;
    }
    await this.place(e.id);
  }

  private optedOut(caregiverId: string): boolean {
    const r = this.d.db.prepare("SELECT calls_opt_in, opted_out_at FROM caregivers WHERE id = ?").get(caregiverId) as { calls_opt_in: number; opted_out_at: string | null } | undefined;
    return !r || r.calls_opt_in === 0 || r.opted_out_at !== null;
  }

  private phoneOf(row: FollowupRow): string | null {
    if (!row.toId) return null;
    const sql = row.kind === "family" ? "SELECT phone FROM client_contacts WHERE id = ?" : "SELECT phone FROM caregivers WHERE id = ?";
    return (this.d.db.prepare(sql).get(row.toId) as { phone: string } | undefined)?.phone ?? null;
  }

  private async place(followupId: number): Promise<void> {
    const row = this.row(followupId);
    if (!row || row.status !== "planned") return;
    const to = this.phoneOf(row);
    if (!to) { this.setStatus(followupId, "failed"); return; }
    this.setStatus(followupId, "dialing");
    const r = await this.d.dialer.placeFollowup({ followupId, sandboxId: row.sandboxId, campaignId: row.campaignId, to });
    if (r.ok) {
      this.d.db.prepare("UPDATE followups SET call_sid = ? WHERE event_id = ?").run(r.callSid, followupId);
      return;
    }
    const n = (this.retries.get(followupId) ?? 0) + 1;
    this.retries.set(followupId, n);
    if (r.error === "cap" && n <= (this.d.maxRetries ?? 6)) {
      this.setStatus(followupId, "planned");
      const t = this.d.clock.setTimer(new Date(this.d.clock.now().getTime() + (this.d.retryMs ?? 5000)), () => { this.timers.delete(t); void this.place(followupId); });
      this.timers.add(t);
      return;
    }
    this.setStatus(followupId, "failed");
  }

  async answered(followupId: number, by: "human" | "machine"): Promise<void> {
    const row = this.row(followupId);
    if (!row) return;
    if (by === "machine") {
      const line = followupOpening({ kind: row.kind === "scheduler" ? "callback" : row.kind, toName: row.toName, agency: this.d.config.AGENCY_NAME, line: row.line });
      this.voicemail.add(followupId);
      await this.d.dialer.leaveMessage(followupKey(followupId), sayTwiml(line, voiceFor("followup", this.d.config)));
    }
  }

  ended(followupId: number, result: DialEndResult): void {
    const row = this.row(followupId);
    if (!row || row.status !== "dialing") return;
    this.setStatus(followupId, result === "completed" && !this.voicemail.has(followupId) ? "done" : result === "failed" ? "failed" : "no_answer");
    this.voicemail.delete(followupId);
  }

  heard(followupId: number): void {
    const row = this.row(followupId);
    if (row?.status === "dialing") this.setStatus(followupId, "done");
  }

  /** For the outbound TwiML route: what to say on this follow-up leg, or null if it is no longer owed. */
  opening(followupId: number): FollowupCallInfo | null {
    const row = this.row(followupId);
    if (!row || row.status !== "dialing" || row.kind === "scheduler") return null;
    return {
      sandboxId: row.sandboxId, role: row.kind === "family" ? "family" : "followup", personId: row.kind === "family" ? null : row.toId,
      greeting: followupOpening({ kind: row.kind, toName: row.toName, agency: this.d.config.AGENCY_NAME, line: row.line }),
    };
  }

  hasReplacement(campaignId: string): boolean {
    return this.d.db.prepare("SELECT 1 FROM followups WHERE campaign_id = ? AND kind = 'replacement' AND status IN ('planned','dialing','done')").get(campaignId) !== undefined;
  }

  row(followupId: number): FollowupRow | null {
    const r = this.d.db.prepare("SELECT * FROM followups WHERE event_id = ?").get(followupId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      eventId: Number(r.event_id), sandboxId: String(r.sandbox_id), campaignId: String(r.campaign_id), kind: r.kind as RowKind,
      toId: (r.to_id as string | null) ?? null, toName: String(r.to_name), line: String(r.line), status: r.status as FollowupRow["status"], createdAt: String(r.created_at),
    };
  }

  private setStatus(followupId: number, status: FollowupRow["status"]): void {
    this.d.db.prepare("UPDATE followups SET status = ?, updated_at = ? WHERE event_id = ?").run(status, this.d.clock.now().toISOString(), followupId);
  }
}
```
Implementation notes for `FollowupDispatcher`:
- **`recover` needs single-event lookup.** `EventStore` gets `byId(id: number): CampaignEvent | null`: one row from `events`, mapped exactly as `forCampaign` maps rows (reuse its row mapper). Add this test to `test/coordination/event-store.test.ts`. Its campaign comes from the harness so the `events` foreign keys hold.

  ```ts
  import { harness as eventHarness } from "./harness.js";
  it("reads one event by id", async () => {
    const h = eventHarness();
    const id = h.callout();
    await h.coord.start(id);
    const first = h.events.forCampaign(id)[0]!;
    expect(h.events.byId(first.id)).toEqual(first);
    expect(h.events.byId(999_999)).toBeNull();
  });
  ```
- **Clock timers.** `Clock.setTimer(at, fn)` returns a `Timer` with `cancel()` (`src/coordination/clock.ts:94`), the same interface the coordinator uses.
`src/app/kits/followup-kit.ts`:
```ts
import type { Config } from "../../config.js";
import { followupSystemPrompt } from "../../llm/prompts/followup.js";
import { followupTools } from "../../tools/followup.js";
import { ToolRegistry } from "../../tools/registry.js";
import type { FollowupDispatcher } from "../followups.js";
import type { RoleKit } from "../role-kits.js";

export function followupKit(d: { dispatcher: FollowupDispatcher; config: Config }): RoleKit {
  const tools = new ToolRegistry(followupTools({
    heard: (callId, ctx) => {
      const call = ctx.repo.getCall(callId);
      if (call?.followupId != null) d.dispatcher.heard(call.followupId);
    },
  }));
  const system = followupSystemPrompt(d.config.AGENCY_NAME);
  return {
    tools,
    open(call) {
      if (call.followupId == null) return null;
      const info = d.dispatcher.opening(call.followupId);
      const row = d.dispatcher.row(call.followupId);
      if (!info || !row || info.role !== call.role) return null;
      return {
        system, greeting: info.greeting, personId: info.personId, campaignId: row.campaignId,
        context: `[call facts] You are calling ${row.toName} with this news, already spoken in your opening: ${info.greeting}`,
      };
    },
  };
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run test/app test/coordination/event-store.test.ts && npm run typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/followups.ts src/llm/prompts/followup.ts src/tools/followup.ts src/app/kits/followup-kit.ts src/coordination/events.ts
git add test/app/followups.test.ts test/coordination/event-store.test.ts
git commit -m "feat(app): follow-up and family calls consumed exactly once, opted-out caregivers skipped, restart recovery" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 15: Scheduler call: one per campaign, with voice approval of a hold

**Files:**
- Create:
  - `src/llm/prompts/scheduler.ts`
  - `src/tools/scheduler.ts`
  - `src/app/kits/scheduler-kit.ts`
- Modify:
  - `src/app/followups.ts`: consider `campaign.pending_approval`, `campaign.escalated` and `campaign.partial_pending` as scheduler calls; `schedulerCall(followupId)`
- Test: `test/app/scheduler-call.test.ts`

**Interfaces:**
- Consumes:
  - `CampaignCoordinator.approve({ campaignId })` and `board(campaignId)`;
  - `FollowupDispatcher` (Task 14);
  - `RoleKit` (Task 13).
- Produces:
  - `schedulerOpening(i: { scheduler: string; agency: string; board: BoardState; tz: string; now: Date }): string | null`, which returns null when nothing needs the scheduler;
  - `schedulerSystemPrompt(agency: string): string`;
  - `schedulerTools(d: { coordinator: Pick<CampaignCoordinator, "approve" | "board"> }): ToolSpec[]`, which returns:
    - `get_campaign_summary`;
    - `explain_decision {first_name}`;
    - `approve_pending {caregiver_first_name, read_back_confirmed}`;
    - `end_call`.
  - `schedulerKit(d: { dispatcher; coordinator; repo; config; now }): RoleKit`
  - `FollowupDispatcher.schedulerCall(followupId): FollowupCallInfo | null`
  - `FollowupDispatcher` constructor option `boardOf?: (campaignId: string) => BoardState`

The scheduler call has these rules:
- **One per campaign.** It is placed at most once per campaign, by the unique index `followups_one_scheduler_call`.
- **Trigger.** The first of these planning events places it:
  - a hold awaiting approval;
  - an escalation, except `request`, where the caller asked for the scheduler and the line already handed off;
  - a partial offer.
- **Opening.** The opening is computed when the call connects, from the board at that moment. If the campaign has ended by then, the call is hung up.
- **What voice approval covers.** Only a hold (ruling). `approve_pending` refuses in three cases:
  - nothing is pending;
  - the name does not match the held caregiver;
  - the scheduler has not confirmed the read-back.

  Each refusal is a fixed `say` line.

- [ ] **Step 1: Write the failing test**

`test/app/scheduler-call.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import { FollowupDispatcher } from "../../src/app/followups.js";
import { Repo } from "../../src/domain/repo.js";
import { schedulerOpening } from "../../src/llm/prompts/scheduler.js";
import type { Rule } from "../../src/rules/catalog.js";
import { schedulerTools } from "../../src/tools/scheduler.js";
import { ToolRegistry } from "../../src/tools/registry.js";
import { answer, harness, TZ } from "../coordination/harness.js";
import { liveTestConfig } from "../support/twilio-driver.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };

async function held() {
  const h = harness({ scripts: { cg_minh: answer() }, rules: [askFirst] });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
  return { h, id, repo: new Repo(h.db) };
}

const ctx = (h: ReturnType<typeof harness>, campaignId: string) => ({
  sandboxId: "demo", callId: "call_s", role: "scheduler" as const, personId: "st_dana", campaignId, now: () => h.clock.now(), repo: new Repo(h.db), requestEnd: () => {},
});

describe("scheduler call", () => {
  it("opens with the AI disclosure and asks one question about the hold", async () => {
    const { h, id } = await held();
    expect(schedulerOpening({ scheduler: "Dana", agency: "Northfield Home Care", board: h.coord.board(id), tz: TZ, now: h.clock.now() }))
      .toBe("Hi Dana, this is Covered, the AI scheduling line for Northfield Home Care, about Mrs. Alvarez's 8 a.m. shift. Minh said yes and is waiting for your okay: shall I book Minh?");
  });

  it("approves the hold only on a matching, confirmed read-back", async () => {
    const { h, id } = await held();
    const tools = new ToolRegistry(schedulerTools({ coordinator: h.coord }));
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Rosa", read_back_confirmed: true }, ctx(h, id))).toMatchObject({ ok: false, error: "name_mismatch" });
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: false }, ctx(h, id))).toMatchObject({ ok: false, error: "not_confirmed" });
    expect(await tools.execute("approve_pending", { caregiver_first_name: "minh", read_back_confirmed: true }, ctx(h, id))).toMatchObject({ ok: true, data: { result: "won" } });
    expect(h.types(id)).toContain("shift.filled");
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: true }, ctx(h, id))).toMatchObject({ ok: false, error: "nothing_pending" });
  });

  it("explains a decision from the board, and summarises the campaign", async () => {
    const { h, id } = await held();
    const tools = new ToolRegistry(schedulerTools({ coordinator: h.coord }));
    const why = await tools.execute("explain_decision", { first_name: "Minh" }, ctx(h, id));
    expect(why).toMatchObject({ ok: true });
    expect(JSON.stringify(why)).toMatch(/worked with Mrs\. Alvarez/);
    expect(await tools.execute("get_campaign_summary", {}, ctx(h, id))).toMatchObject({ ok: true, data: { status: "PENDING_APPROVAL", pending: "Minh" } });
  });

  it("is placed once per campaign, whatever planned it first", async () => {
    const { h, id, repo } = await held();
    const placed: number[] = [];
    const d = new FollowupDispatcher({
      db: h.db, repo, events: h.events, config: liveTestConfig(), clock: h.clock, log, boardOf: (c) => h.coord.board(c),
      dialer: { setFollowupHandlers: () => {}, leaveMessage: async () => {}, placeFollowup: async (i) => { placed.push(i.followupId); return { ok: true, callSid: "CAs" }; } },
    });
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    await d.consider({ id: 90_010, sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "campaign.escalated", reason: "timer" });
    expect(placed).toHaveLength(1);
    expect(d.schedulerCall(placed[0]!)).toMatchObject({ role: "scheduler", personId: "st_dana", greeting: expect.stringMatching(/^Hi Dana, this is Covered/) });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run test/app/scheduler-call.test.ts`

Expected: FAIL, because the modules are not found.

- [ ] **Step 3: Implement**

`src/llm/prompts/scheduler.ts`:
```ts
import { spokenTime } from "../../coordination/lines.js";
import { isTerminal, type BoardState } from "../../shared/board-reducer.js";

/** Two sentences: AI disclosure with the shift, then the one thing the scheduler is needed for. null when nothing is. */
export function schedulerOpening(i: { scheduler: string; agency: string; board: BoardState; tz: string; now: Date }): string | null {
  const b = i.board;
  if (!b.shift || isTerminal(b.status)) return null;
  const hello = `Hi ${i.scheduler}, this is Covered, the AI scheduling line for ${i.agency}, about ${b.shift.clientName}'s ${spokenTime(b.shift.startAt, i.tz)} shift.`;
  if (b.pending) return `${hello} ${b.pending.firstName} said yes and is waiting for your okay: shall I book ${b.pending.firstName}?`;
  const offer = b.partialOffers.find((p) => p.status === "open");
  if (offer) return `${hello} Nobody can take the whole shift, but ${offer.firstName} offered part of it, and it's on the board for you.`;
  return `${hello} Nobody has taken it yet, so it's with you now.`;
}

export function schedulerSystemPrompt(agency: string): string {
  return [
    `You are Covered, the AI scheduling line for ${agency}, calling the agency's scheduler about one open shift. Your opening already said why.`,
    "At most two short sentences per turn. Use get_campaign_summary and explain_decision to answer questions; never guess.",
    "To approve a held caregiver: read the name back (\"Book Minh for this shift?\") and wait for a clear yes; only then call approve_pending with read_back_confirmed true.",
    "You cannot reject holds, accept partial offers or change rules by phone: say the scheduler can do that on the board.",
    "When done, say a short goodbye and call end_call.",
  ].join("\n");
}
```
(`isTerminal` is exported from `src/shared/board-reducer.ts:107`; `PartialOfferView.firstName` is at line 44.)

`src/tools/scheduler.ts`:
```ts
import { z } from "zod";
import type { CampaignCoordinator } from "../coordination/campaign.js";
import { endCallTool } from "./callout.js";
import { defineTool, type ToolContext, type ToolResult, type ToolSpec } from "./registry.js";

const noCampaign: ToolResult = { ok: false, error: "no_campaign", retryable: false, say: "I can't find the shift this call is about." };
const campaignOf = (ctx: ToolContext) => ctx.campaignId ?? null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function schedulerTools(d: { coordinator: Pick<CampaignCoordinator, "approve" | "board"> }): ToolSpec<any>[] {
  const summary = defineTool({
    name: "get_campaign_summary", description: "Where this shift's call-around stands: status, who said what, who is held.",
    roles: ["scheduler"], input: z.strictObject({}),
    run(_i, ctx) {
      const id = campaignOf(ctx);
      if (!id) return noCampaign;
      const b = d.coordinator.board(id);
      return { ok: true, data: {
        status: b.status, pending: b.pending?.firstName ?? null,
        lanes: b.lanes.map((l) => ({ name: l.firstName, state: l.state })), escalation: b.escalation?.reason ?? null,
      } };
    },
  });
  const explain = defineTool({
    name: "explain_decision", description: "Why a caregiver was called, skipped or excluded.",
    roles: ["scheduler"], input: z.strictObject({ first_name: z.string().min(1).max(40) }),
    run(i, ctx) {
      const id = campaignOf(ctx);
      if (!id) return noCampaign;
      const b = d.coordinator.board(id);
      const n = i.first_name.trim().toLowerCase();
      const cand = b.candidates.find((c) => c.firstName.toLowerCase() === n);
      if (cand) return { ok: true, data: { called_because: cand.reasons } };
      const ex = b.excluded.find((x) => x.firstName.toLowerCase() === n);
      if (ex) return { ok: true, data: { not_called_because: ex.reason } };
      return { ok: false, error: "unknown_name", retryable: true, say: "I don't have anyone by that name for this shift." };
    },
  });
  const approve = defineTool({
    name: "approve_pending",
    description: "Book the held caregiver. Only after reading their name back and hearing a clear yes (read_back_confirmed true).",
    roles: ["scheduler"], timeoutMs: 5000,
    input: z.strictObject({ caregiver_first_name: z.string().min(1).max(40), read_back_confirmed: z.boolean() }),
    async run(i, ctx) {
      const id = campaignOf(ctx);
      if (!id) return noCampaign;
      const pending = d.coordinator.board(id).pending;
      if (!pending) return { ok: false, error: "nothing_pending", retryable: false, say: "Nobody is waiting for approval on this shift anymore." };
      if (pending.firstName.toLowerCase() !== i.caregiver_first_name.trim().toLowerCase()) {
        return { ok: false, error: "name_mismatch", retryable: true, say: `The person waiting is ${pending.firstName}. Shall I book ${pending.firstName}?` };
      }
      if (!i.read_back_confirmed) return { ok: false, error: "not_confirmed", retryable: true, say: `Just to confirm: book ${pending.firstName} for this shift?` };
      const out = await d.coordinator.approve({ campaignId: id });
      if (out.kind === "won") return { ok: true, data: { result: "won" }, say: `Done: ${pending.firstName} is booked, and I'll let ${pending.firstName} know.` };
      return { ok: true, data: { result: out.kind }, say: "I couldn't book that after all; it's on the board for you." };
    },
  });
  return [summary, explain, approve, endCallTool()];
}
```
(The `won` line names the caregiver twice instead of using a pronoun, per the no-pronoun rule.)

In `src/app/followups.ts`:
- Add `boardOf?: (campaignId: string) => BoardState` to the deps.
- At the top of `consider`, before the `followup.planned` check, add:
```ts
    const wantsScheduler = e.type === "campaign.pending_approval" || e.type === "campaign.partial_pending"
      || (e.type === "campaign.escalated" && e.reason !== "request");
    if (wantsScheduler) {
      const s = this.d.db.prepare("SELECT id, first_name FROM caregivers WHERE sandbox_id = ? AND kind = 'scheduler' ORDER BY id LIMIT 1").get(e.sandboxId) as { id: string; first_name: string } | undefined;
      if (!s) return;
      const at = this.d.clock.now().toISOString();
      // INSERT OR IGNORE: the unique index allows one scheduler call per campaign, whichever event comes first.
      const ins = this.d.db.prepare(`INSERT OR IGNORE INTO followups (event_id, sandbox_id, campaign_id, kind, to_id, to_name, line, status, created_at, updated_at)
        VALUES (?, ?, ?, 'scheduler', ?, ?, ?, 'planned', ?, ?)`).run(e.id, e.sandboxId, e.campaignId, s.id, s.first_name, e.type, e.at, at);
      if (Number(ins.changes) === 1) await this.place(e.id);
      return;
    }
```
- Add the method:
```ts
  /** The scheduler call's opening, from the board as it is now; null (hang up) when the campaign no longer needs them. */
  schedulerCall(followupId: number): FollowupCallInfo | null {
    const row = this.row(followupId);
    if (!row || row.kind !== "scheduler" || row.status !== "dialing" || !this.d.boardOf) return null;
    const greeting = schedulerOpening({ scheduler: row.toName, agency: this.d.config.AGENCY_NAME, board: this.d.boardOf(row.campaignId), tz: this.d.config.AGENCY_TZ, now: this.d.clock.now() });
    if (!greeting) { this.setStatus(followupId, "skipped"); return null; }
    return { sandboxId: row.sandboxId, role: "scheduler", personId: row.toId, greeting };
  }
```
- In `answered()` for a machine on a scheduler row, the voicemail is `Hi ${row.toName}, this is Covered, the AI scheduling line for ${agency}. A shift needs you; it's on the board.` Every other row keeps the `followupOpening` voicemail. In `recover()`, also rescan the three scheduler event types. Replace `type = 'followup.planned'` with `type IN ('followup.planned','campaign.pending_approval','campaign.partial_pending','campaign.escalated')`.

`src/app/kits/scheduler-kit.ts`:
```ts
import type { Config } from "../../config.js";
import type { CampaignCoordinator } from "../../coordination/campaign.js";
import { schedulerSystemPrompt } from "../../llm/prompts/scheduler.js";
import { schedulerTools } from "../../tools/scheduler.js";
import { ToolRegistry } from "../../tools/registry.js";
import type { FollowupDispatcher } from "../followups.js";
import type { RoleKit } from "../role-kits.js";

export function schedulerKit(d: { dispatcher: FollowupDispatcher; coordinator: CampaignCoordinator; config: Config }): RoleKit {
  const tools = new ToolRegistry(schedulerTools({ coordinator: d.coordinator }));
  const system = schedulerSystemPrompt(d.config.AGENCY_NAME);
  return {
    tools,
    open(call) {
      if (call.followupId == null) return null;
      const info = d.dispatcher.schedulerCall(call.followupId);
      const row = d.dispatcher.row(call.followupId);
      if (!info || !row) return null;
      return {
        system, greeting: info.greeting, personId: info.personId, campaignId: row.campaignId,
        context: `[call facts] Scheduler: ${row.toName}. Campaign: ${row.campaignId}. Your opening is the next message.`,
      };
    },
  };
}
```
The outbound route's `followupCall` (wired in Task 16) is `(id) => dispatcher.opening(id) ?? dispatcher.schedulerCall(id)`.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run test/app test/tools && npm run typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/llm/prompts/scheduler.ts src/tools/scheduler.ts src/app/kits/scheduler-kit.ts src/app/followups.ts test/app/scheduler-call.test.ts
git commit -m "feat(app): one scheduler call per campaign with read-back voice approval of a hold" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 16: Live wiring: `buildLive` and a thin `main.ts`

**Files:**
- Create: `src/app/live.ts`
- Modify:
  - `src/main.ts` (rewritten thin)
  - `src/server.ts` (`WebDeps.outbound?`; registers `/twiml/outbound` when present)
- Test: `test/app/live.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  ```ts
  export interface LiveOptions {
    db?: Db; rest?: TwilioRest; clock?: Clock; llm?: LlmAdapter; llmFor?: (role: Role) => LlmAdapter; log?: Logger;
    relayTiming?: Partial<SessionTiming>; startWaitMs?: number; amdFallbackMs?: number;
    /** The web track passes staffAuth and its own route deps here, without editing this file. */
    serverDeps?: Partial<ServerDeps>;
  }
  export interface Live { app: FastifyInstance; coordinator: CampaignCoordinator; dispatcher: FollowupDispatcher | null; spend: SpendGovernor; db: Db; dialer: Dialer; stop(): Promise<void> }
  export async function buildLive(config: Config, o?: LiveOptions): Promise<Live>
  ```
  - `WebDeps.outbound?: Omit<OutboundDeps, "config" | "repo">`

The two modes:
- **`TELEPHONY=fake`** keeps the deployed demo free:
  - a `FakeDialer` answers as a human after 4 s;
  - a `SimLane` speaks for Covered;
  - an accepting `ScriptedPersona` plays the caregiver;
  - `source` is `"sim"`;
  - nothing paid runs, except the inbound call-out's own LLM.
- **`TELEPHONY=twilio`** wires the real thing:
  - the `TwilioDialer`, the `LaneHub` and the `FollowupDispatcher`;
  - the spend gate;
  - `source` set to `"live"`.

- [ ] **Step 1: Write the failing test**

`test/app/live.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { buildLive } from "../../src/app/live.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { loadConfig } from "../../src/config.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { liveTestConfig } from "../support/twilio-driver.js";

const NOW = new Date("2026-12-10T10:02:00Z");

describe("buildLive", () => {
  it("fake telephony: a SIM run fills the shift, labelled sim, with spend metered", async () => {
    const db = openDb(":memory:");
    const clock = new ManualClock(NOW);
    const live = await buildLive(loadConfig({ TELEPHONY: "fake" }), { db, clock, llm: new FakeLlm([]), log: createLogger("silent") });
    const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error(r.error);
    await live.coordinator.start(r.campaign.id);
    for (let i = 0; i < 20; i++) await clock.advance(2000);
    await live.coordinator.idle();
    expect(live.coordinator.board(r.campaign.id)).toMatchObject({ status: "FILLED", source: "sim" });
    expect((await live.app.inject("/api/status")).json()).toMatchObject({ spendMetered: true, spendToday: { ceilingUsd: 5 } });
    await live.stop();
  });

  it("twilio telephony: dials through the REST seam with signed URLs, labelled live", async () => {
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const live = await buildLive(liveTestConfig(), { db, clock: new ManualClock(NOW), rest, llm: new FakeLlm([]), log: createLogger("silent"), startWaitMs: 50 });
    const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error(r.error);
    expect(await live.coordinator.start(r.campaign.id)).toEqual({ calling: ["Minh", "Grace", "Rosa"] });
    expect(rest.created.map((c) => c.to)).toEqual(["+15550100002", "+15550100004", "+15550100003"]);
    expect(rest.created[0]!.url).toMatch(/^https:\/\/h\.example\/twiml\/outbound\?attempt=/);
    expect(live.coordinator.board(r.campaign.id).source).toBe("live");
    const unsigned = await live.app.inject({ method: "POST", url: "/twilio/status?attempt=x", payload: "CallSid=CA1&CallStatus=ringing", headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(unsigned.statusCode).toBe(403);
    await live.stop();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run test/app/live.test.ts`

Expected: FAIL, because `live.js` is not found.

- [ ] **Step 3: Implement**

`src/app/live.ts`:
```ts
import Anthropic from "@anthropic-ai/sdk";
import type { FastifyInstance } from "fastify";
import { seedSandbox } from "../../db/seed.js";
import type { Config } from "../config.js";
import { CampaignCoordinator } from "../coordination/campaign.js";
import { createSystemClock, type Clock } from "../coordination/clock.js";
import { EventStore } from "../coordination/events.js";
import { recoverCampaigns } from "../coordination/recovery.js";
import { openDb, type Db } from "../domain/db.js";
import { Repo } from "../domain/repo.js";
import type { Role } from "../domain/types.js";
import { AnthropicAdapter } from "../llm/anthropic.js";
import type { LlmAdapter } from "../llm/types.js";
import { createLogger, type Logger } from "../observability/log.js";
import { pricesFrom, SpendGovernor } from "../ops/spend.js";
import type { SessionTiming } from "../relay/session.js";
import { voiceFor } from "../relay/voices.js";
import { buildServer, type ServerDeps } from "../server.js";
import { ScriptedPersona } from "../sim/persona.js";
import { leaveVoicemail, SimLane } from "../sim/sim-lane.js";
import type { Dialer } from "../telephony/dialer.js";
import { FakeDialer } from "../telephony/fake-dialer.js";
import { TwilioDialer, twilioRest, type TwilioRest } from "../telephony/twilio-dialer.js";
import { candidateTools } from "../tools/candidate.js";
import { ToolRegistry } from "../tools/registry.js";
import { toApproveResult } from "../web/approve.js";
import { calloutDepsFor, coordinatorOnError } from "./coordinator-deps.js";
import { FollowupDispatcher } from "./followups.js";
import { candidateKit } from "./kits/candidate-kit.js";
import { followupKit } from "./kits/followup-kit.js";
import { schedulerKit } from "./kits/scheduler-kit.js";
import { LaneHub } from "./lane-hub.js";
import type { RoleKits } from "./role-kits.js";

export interface LiveOptions {
  db?: Db; rest?: TwilioRest; clock?: Clock; llm?: LlmAdapter; llmFor?: (role: Role) => LlmAdapter; log?: Logger;
  relayTiming?: Partial<SessionTiming>; startWaitMs?: number; amdFallbackMs?: number;
  serverDeps?: Partial<ServerDeps>;
}
export interface Live { app: FastifyInstance; coordinator: CampaignCoordinator; dispatcher: FollowupDispatcher | null; spend: SpendGovernor; db: Db; dialer: Dialer; stop(): Promise<void> }

/** Everything the server process runs (spec §1). main.ts calls this; tests call it with fakes and no network. */
export async function buildLive(config: Config, o: LiveOptions = {}): Promise<Live> {
  const log = o.log ?? createLogger(config.LOG_LEVEL);
  const ownDb = !o.db;
  const db = o.db ?? openDb(config.DB_PATH);
  const repo = new Repo(db);
  const clock = o.clock ?? createSystemClock();
  if (!repo.sandboxExists(config.DEMO_SANDBOX_ID)) {
    seedSandbox(db, { sandboxId: config.DEMO_SANDBOX_ID, now: clock.now(), callerPhone: config.DEMO_CALLER_PHONE });
    log.info({ sandbox: config.DEMO_SANDBOX_ID }, "seeded demo sandbox");
  }
  const events = new EventStore(db, (err) => log.error({ err }, "event listener failed"));
  const anthropic = (model: string) => new AnthropicAdapter(new Anthropic(), { model, effort: config.LLM_EFFORT, maxTokens: 2048, fallbacks: config.LLM_FALLBACKS });
  const llm = o.llm ?? anthropic(config.LLM_MODEL);
  const voiceLlm = o.llm ?? (config.voiceModel === config.LLM_MODEL ? llm : anthropic(config.voiceModel));
  const llmFor = o.llmFor ?? (() => voiceLlm);
  const spend = new SpendGovernor({ repo, clock, prices: pricesFrom(config), dailyCeilingUsd: config.DAILY_SPEND_CEILING_USD, campaignCapUsd: config.CAMPAIGN_SPEND_CAP_USD });
  const onError = coordinatorOnError(log);
  const onUsage = (s: { sandboxId: string; campaignId: string | null }, u: { inputTokens: number; outputTokens: number }) =>
    spend.recordLlm({ sandboxId: s.sandboxId, campaignId: s.campaignId, inputTokens: u.inputTokens, outputTokens: u.outputTokens });

  let coordinator: CampaignCoordinator;
  let dispatcher: FollowupDispatcher | null = null;
  let dialer: Dialer;
  let extra: Partial<ServerDeps> = {};

  if (config.telephony === "twilio") {
    const td = new TwilioDialer({
      rest: o.rest ?? twilioRest(config.TWILIO_ACCOUNT_SID, config.TWILIO_AUTH_TOKEN), from: config.TWILIO_PHONE_NUMBER,
      baseUrl: config.baseUrl, maxLegs: config.MAX_LIVE_LEGS, amdFallbackMs: o.amdFallbackMs, log,
    });
    dialer = td;
    const hub = new LaneHub({ dialer: td, agency: config.AGENCY_NAME, voice: voiceFor("candidate", config), log });
    coordinator = new CampaignCoordinator({
      db, events, dialer: td, clock, tz: config.AGENCY_TZ, source: "live", playedByAi: () => false, onError, startWaitMs: o.startWaitMs,
      onAnswered: (lane) => hub.onAnswered(lane),
      spendGate: ({ campaignId, legs }) => spend.admitWave({ campaignId, legs }),
    });
    hub.bindCoordinator(coordinator);
    const fd = new FollowupDispatcher({ db, repo, events, dialer: td, config, clock, log, boardOf: (id) => coordinator.board(id) });
    dispatcher = fd;
    const now = () => clock.now();
    const kits: RoleKits = {
      candidate: candidateKit({ repo, config, coordinator, hub, now }),
      followup: followupKit({ dispatcher: fd, config }),
      family: followupKit({ dispatcher: fd, config }),
      scheduler: schedulerKit({ dispatcher: fd, coordinator, config }),
    };
    extra = {
      twilio: { dialer: td },
      outbound: {
        now, shiftOf: (id) => { const s = coordinator.board(id).shift; return s ? { clientName: s.clientName, startAt: s.startAt } : null; },
        followupCall: (id) => fd.opening(id) ?? fd.schedulerCall(id),
      },
      engine: { calloutDeps: calloutDepsFor(coordinator), kits, llmFor, onUsage },
      notifying: (id) => fd.hasReplacement(id),
    };
  } else {
    // The free demo: nobody is really called. Caregivers are played by scripted personas that accept.
    const fake = new FakeDialer({ clock, script: () => ({ kind: "answer", by: "human", ringMs: 4000 }) });
    dialer = fake;
    let c!: CampaignCoordinator;
    const registry = new ToolRegistry(candidateTools({ actions: { accept: (i) => c.accept(i), decline: (i) => c.decline(i), partial: (i) => c.partial(i), optOut: (i) => c.optOut(i) } }));
    c = new CampaignCoordinator({
      db, events, dialer: fake, clock, tz: config.AGENCY_TZ, source: "sim", playedByAi: () => true, onError, startWaitMs: o.startWaitMs,
      onAnswered: async (lane) => {
        if (lane.by === "machine") return leaveVoicemail({ lane, coordinator: c, agencyName: config.AGENCY_NAME });
        const sim = new SimLane({ lane, persona: new ScriptedPersona(lane.firstName, { kind: "accept" }), coordinator: c, registry, repo, clock, agencyName: config.AGENCY_NAME, tz: config.AGENCY_TZ });
        c.attachLane(lane.attemptId, sim);
        void sim.run().catch((err: unknown) => onError(err, "sim lane"));
      },
    });
    coordinator = c;
    extra = { engine: { calloutDeps: calloutDepsFor(c), llmFor, onUsage } };
  }

  const app = await buildServer({
    config, repo, llm, log, events, now: () => clock.now(), spend, relayTiming: o.relayTiming,
    approve: async (campaignId) => toApproveResult(await coordinator.approve({ campaignId })),
    ...extra, ...o.serverDeps,
  });
  await recoverCampaigns({ db, coordinator, onError });
  if (dispatcher) {
    dispatcher.start();
    await dispatcher.recover();
  }
  return {
    app, coordinator, dispatcher, spend, db, dialer,
    async stop() {
      dispatcher?.stop();
      coordinator.stop();
      await app.close();
      if (ownDb) db.close();
    },
  };
}
```
(`FakeDialer`'s constructor and script shape are taken from `scripts/e2e-server.ts`, which uses `new FakeDialer({ clock, script: () => ({ kind: "no_answer" }) })`. The answer script is `{ kind: "answer", by: "human", ringMs }`, as in `test/coordination/harness.ts`'s `answer()`.)

In `src/server.ts`:
- `WebDeps` gains `outbound?: Omit<OutboundDeps, "config" | "repo">`.
- After the callbacks registration, add `if (deps.outbound) registerOutboundTwiml(app, { config, repo, ...deps.outbound });`.

`src/main.ts` becomes:
```ts
import "dotenv/config";
import { buildLive } from "./app/live.js";
import { liveConfigProblems, loadConfig } from "./config.js";
import { createLogger } from "./observability/log.js";

const config = loadConfig();
const log = createLogger(config.LOG_LEVEL);
if (config.telephony === "twilio") {
  const problems = liveConfigProblems(config);
  if (problems.length > 0) {
    for (const p of problems) log.error(p);
    log.error("refusing to start with TELEPHONY=twilio; fix the settings above or set TELEPHONY=fake");
    process.exit(1);
  }
}
const live = await buildLive(config, { log });
await live.app.listen({ port: config.PORT, host: "0.0.0.0" });
log.info({ wsUrl: config.wsUrl, model: config.LLM_MODEL, voiceModel: config.voiceModel, telephony: config.telephony }, "Covered is listening");

let stopping = false;
const shutdown = async (signal: string) => {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, "shutting down");
  await live.stop();
  process.exit(0);
};
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
```

- [ ] **Step 4: Run the tests and the whole suite**

Run: `npx vitest run test/app/live.test.ts && npm run typecheck && npm test`

Expected: PASS.

In the first test, if `FILLED` needs more simulated time than 20 × 2 s, the cause is the SimLane's `turnMs` default (2 s) times its turns plus the 4 s ring. Raise the loop count to fit; do not change the product timing.

- [ ] **Step 5: Commit**

```bash
git add src/app/live.ts src/main.ts src/server.ts test/app/live.test.ts
git commit -m "feat(app): buildLive wires fake or Twilio telephony, follow-ups, spend and recovery; main.ts refuses bad live config" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 17: The exit criterion: a whole real-call story against a fake Twilio

**Files:**
- Create: `test/support/relay-client.ts`, `test/integration/fake-twilio.test.ts`
- Modify: `src/eval/runner.ts` (export `contractInputFrom`; `contractInput(sim)` delegates to it)

**Interfaces:**
- Consumes: `buildLive` (Task 16), `FakeTwilioRest`, `ScriptLlm`, `TwilioDriver`, `signedPost`, `liveTestConfig`, `checkContracts`.
- Produces:
  - `contractInputFrom(i: { db: Db; campaignId: string; events: CampaignEvent[] }): ContractInput`
  - `RelayClient`:
    - `static open(port, setup: { callSid: string; customParameters: Record<string, string> })`
    - `say(text)`, `press(digit)`, `hangUp()`, `texts()`, `ended()`, `waitFor(pred, ms?)`

The story it plays is spec §1's demo. Only the network is fake: Twilio's REST API, Twilio's webhooks and the relay frames are played by the test, and the model is scripted. Everything else is the real server over a real socket on `127.0.0.1`.
1. **The call-out.** Lan calls in, reports sick and asks for a callback. Covered dials Minh, Grace and Rosa.
2. **The three legs.**
   - Grace's leg reaches a machine and gets the voicemail.
   - Minh's AMD result arrives after his relay is up (Review Focus 1).
   - Rosa asks a question. While Rosa's reply is still streaming, Minh says yes.
3. **Booking and wrap-up.** Minh is booked. Rosa hears the closing line, nothing more of her turn, and her call ends within 3 s (Review Focus 3).
4. **Follow-ups.** The family (Sofia) and the callback (Lan) calls are placed, answered and confirmed.
5. **Replays.** Duplicate callbacks change nothing (Review Focus 2).

- [ ] **Step 1: Export the contract input**

In `src/eval/runner.ts`, replace `function contractInput(r: SimResult)` with:
```ts
/** The commitment checks' input for any campaign, simulated or real (the fake-Twilio integration test uses it too). */
export function contractInputFrom(i: { db: Db; campaignId: string; events: CampaignEvent[] }): ContractInput {
  const client = i.db.prepare(`SELECT c.full_address, c.notes_post_accept, k.reason_category, k.handover_note
    FROM campaigns k JOIN shifts s ON s.id = k.shift_id JOIN clients c ON c.id = s.client_id WHERE k.id = ?`).get(i.campaignId) as Record<string, string | null>;
  return {
    turns: i.events.flatMap((e) => (e.type === "attempt.turn" ? [{ attemptId: e.attemptId, speaker: e.speaker, text: e.text, at: e.at }] : [])),
    events: i.events,
    // Commitment 5: what a candidate must not hear before booking. Pre-accept notes are allowed before acceptance, so they are not secrets.
    secrets: [client.full_address, client.notes_post_accept].filter((s): s is string => !!s),
    absenceWords: [...(ABSENCE_WORDS[client.reason_category ?? "other"] ?? []), ...(client.handover_note ? [client.handover_note] : [])],
  };
}

function contractInput(r: SimResult): ContractInput {
  return contractInputFrom({ db: r.db, campaignId: r.campaignId, events: r.events });
}
```
Import `ContractInput` from `./contracts.js` and `CampaignEvent` from `../shared/events.js`.

`SimResult.transcript` is built from the same `attempt.turn` events (`src/sim/campaign-sim.ts:97`), so the SIM suite's results do not change. Run `npx vitest run test/eval` now. Expected: PASS.

- [ ] **Step 2: Write the relay client and the integration test**

`test/support/relay-client.ts`:
```ts
import twilio from "twilio";
import WebSocket from "ws";
import { TOKEN } from "./twilio-driver.js";

type Frame = { at: number; msg: Record<string, unknown> };

/** Twilio ConversationRelay's side of one call: a signed WebSocket upgrade, the setup frame, prompts and key presses. */
export class RelayClient {
  readonly frames: Frame[] = [];
  private constructor(private readonly ws: WebSocket) {
    ws.on("message", (d) => this.frames.push({ at: Date.now(), msg: JSON.parse(String(d)) as Record<string, unknown> }));
  }

  static async open(port: number, setup: { callSid: string; customParameters: Record<string, string> }): Promise<RelayClient> {
    const signature = twilio.getExpectedTwilioSignature(TOKEN, "wss://h.example/relay", {});
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": signature } });
    await new Promise<void>((resolve, reject) => { ws.once("open", () => resolve()); ws.once("error", reject); });
    const c = new RelayClient(ws);
    ws.send(JSON.stringify({ type: "setup", sessionId: `VX${setup.callSid.slice(-8)}`, callSid: setup.callSid, customParameters: setup.customParameters }));
    return c;
  }

  say(text: string): void { this.ws.send(JSON.stringify({ type: "prompt", voicePrompt: text, last: true })); }
  press(digit: string): void { this.ws.send(JSON.stringify({ type: "dtmf", digit })); }
  hangUp(): void { this.ws.close(); }
  texts(): string { return this.frames.filter((f) => f.msg.type === "text").map((f) => String(f.msg.token)).join(""); }
  ended(): { at: number; reason: string } | null {
    const f = this.frames.find((x) => x.msg.type === "end");
    return f ? { at: f.at, reason: String((JSON.parse(String(f.msg.handoffData)) as { reason: string }).reason) } : null;
  }
  async waitFor(pred: () => boolean, ms = 4000): Promise<void> {
    const t0 = Date.now();
    while (!pred()) {
      if (Date.now() - t0 > ms) throw new Error(`relay condition not met within ${ms} ms; heard: ${this.texts()}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  }
}
```
`test/integration/fake-twilio.test.ts`:
```ts
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { buildLive } from "../../src/app/live.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { openDb } from "../../src/domain/db.js";
import type { Role } from "../../src/domain/types.js";
import { checkContracts } from "../../src/eval/contracts.js";
import { contractInputFrom } from "../../src/eval/runner.js";
import type { ConversationItem } from "../../src/llm/types.js";
import { createLogger } from "../../src/observability/log.js";
import { fakeSid, FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";
import { ScriptLlm, type ScriptStep } from "../../src/llm/script.js";
import { RelayClient } from "../support/relay-client.js";
import { liveTestConfig, signedPost, TwilioDriver } from "../support/twilio-driver.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const PRICE = { min: 0.084, amd: 0.0075, inTok: 4 / 1e6, outTok: 20 / 1e6 };

/** The last tool result the model saw, parsed (what a real model reads before its next words). */
const lastResult = (items: readonly ConversationItem[]) => {
  const r = [...items].reverse().find((i) => i.kind === "tool_results");
  return r && r.kind === "tool_results" ? (JSON.parse(r.results[0]!.content) as { say?: string; data?: Record<string, unknown> }) : null;
};
const campaignIdIn = (items: readonly ConversationItem[]) =>
  String(items.flatMap((i) => (i.kind === "tool_results" ? i.results : [])).map((r) => JSON.parse(r.content) as { data?: { campaign_id?: string } })
    .find((r) => r.data?.campaign_id)?.data?.campaign_id);
const until = async (pred: () => boolean, ms = 4000) => {
  const t0 = Date.now();
  while (!pred()) { if (Date.now() - t0 > ms) throw new Error("condition not met"); await new Promise((r) => setTimeout(r, 10)); }
};
const paramOf = (xml: string, name: string) => new RegExp(`<Parameter name="${name}" value="([^"]+)"/>`).exec(xml)?.[1] ?? "";

const SCRIPTS: Partial<Record<Role, ScriptStep[][]>> = {
  callout: [[
    { toolCalls: [{ id: "c1", name: "report_callout", input: { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } }] },
    (items) => ({ text: [`${lastResult(items)?.say ?? ""} Want a call back once it's covered?`] }),
    (items) => ({ toolCalls: [{ id: "c2", name: "set_followup_preference", input: { campaign_id: campaignIdIn(items), preference: "callback" } }] }),
    { text: ["Will do. Feel better, bye!"], toolCalls: [{ id: "c3", name: "end_call", input: { outcome: "reported, callback" } }] },
  ]],
  candidate: [
    [ // Minh
      { toolCalls: [{ id: "m1", name: "accept_shift", input: {} }], usage: { inputTokens: 1000, outputTokens: 50 } },
      (items) => ({ text: [lastResult(items)?.say ?? "Sorry."], toolCalls: [{ id: "m2", name: "end_call", input: { outcome: "booked" } }] }),
    ],
    [ // Rosa: a long, slow reply that is still streaming when Minh says yes
      { text: ["Sure, ", "let me ", "tell you ", "a bit ", "more about ", "the shift ", "so you ", "can decide."], delayMs: 300 },
    ],
  ],
  family: [[
    { toolCalls: [{ id: "f1", name: "confirm_heard", input: {} }] },
    { text: ["You're welcome. Take care, bye!"], toolCalls: [{ id: "f2", name: "end_call", input: { outcome: "heard" } }] },
  ]],
  followup: [[
    { toolCalls: [{ id: "b1", name: "confirm_heard", input: {} }] },
    { text: ["Glad to help. Rest up, bye!"], toolCalls: [{ id: "b2", name: "end_call", input: { outcome: "heard" } }] },
  ]],
};

describe("real-call story against a fake Twilio (Plan 2b exit criterion)", () => {
  it("call-out, three legs with AMD, booking, lost-race wrap-up, family and callback follow-ups, replays", async () => {
    const db = openDb(":memory:");
    const rest = new FakeTwilioRest();
    const next: Record<string, number> = {}; // each relay session of a role takes that role's next script, in connect order
    const live = await buildLive(liveTestConfig(), {
      db, rest, clock: new ManualClock(NOW), llm: new ScriptLlm([]), log: createLogger("silent"),
      llmFor: (role) => { const i = next[role] ?? 0; next[role] = i + 1; return new ScriptLlm(SCRIPTS[role]?.[i] ?? []); },
      relayTiming: { msPerChar: 1, maxEndDelayMs: 200 }, startWaitMs: 200, amdFallbackMs: 60_000,
    });
    await live.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (live.app.server.address() as AddressInfo).port;
    const tw = new TwilioDriver(live.app);
    try {
      // 1. Lan calls in and reports sick; Covered dials three caregivers, and Lan asks for a callback.
      const inbound = await signedPost(live.app, "/twiml/inbound", { CallSid: fakeSid(100), From: "+15550100001", To: "+15550001111" });
      const lan = await RelayClient.open(port, { callSid: fakeSid(100), customParameters: { callId: paramOf(inbound.body, "callId"), role: "callout" } });
      lan.say("Hi, I'm sick and can't make my shift this morning.");
      await until(() => rest.created.length === 3);
      await lan.waitFor(() => lan.texts().includes("call back"));
      lan.say("Yes, please.");
      await lan.waitFor(() => lan.ended() !== null);
      lan.hangUp();

      const campaignId = (db.prepare("SELECT id FROM campaigns").get() as { id: string }).id;
      const board = () => live.coordinator.board(campaignId);
      const att = (n: string) => board().lanes.find((l) => l.firstName === n)!.attemptId;
      const sid = (n: string) => rest.sidFor(att(n));
      expect(rest.created.map((c) => c.to)).toEqual(["+15550100002", "+15550100004", "+15550100003"]);

      // 2. Each leg rings and is answered. Grace reaches a machine.
      for (const n of ["Minh", "Grace", "Rosa"]) {
        for (const s of ["initiated", "ringing", "in-progress"]) expect((await tw.status(att(n), sid(n), s)).statusCode).toBe(204);
      }
      await tw.outbound(att("Grace"), sid("Grace"), "+15550100004");
      await tw.amd(att("Grace"), sid("Grace"), "machine_end_beep");
      expect(rest.updates).toContainEqual({ sid: sid("Grace"), update: { twiml: expect.stringContaining("Hi, this is Covered, the AI scheduling line") } });

      // Minh's relay connects before his AMD result (Review Focus 1); Rosa's AMD comes first.
      const minhXml = (await tw.outbound(att("Minh"), sid("Minh"), "+15550100002")).body;
      const minh = await RelayClient.open(port, { callSid: sid("Minh"), customParameters: { callId: paramOf(minhXml, "callId"), role: "candidate", attemptId: att("Minh") } });
      await tw.amd(att("Minh"), sid("Minh"), "human");
      await tw.amd(att("Rosa"), sid("Rosa"), "human");
      const rosaXml = (await tw.outbound(att("Rosa"), sid("Rosa"), "+15550100003")).body;
      const rosa = await RelayClient.open(port, { callSid: sid("Rosa"), customParameters: { callId: paramOf(rosaXml, "callId"), role: "candidate", attemptId: att("Rosa") } });
      await until(() => live.coordinator.board(campaignId).lanes.every((l) => l.turns.length > 0));

      // 3. Rosa asks a question; while the reply streams, Minh says yes (Review Focus 3).
      rosa.say("What's the shift like?");
      await rosa.waitFor(() => rosa.texts().includes("let me"));
      minh.say("Yes, I can take it.");
      await minh.waitFor(() => minh.ended() !== null);
      await rosa.waitFor(() => rosa.ended() !== null, 4000);
      const closing = rosa.frames.findIndex((f) => f.msg.type === "text" && String(f.msg.token).includes("has just been covered"));
      expect(closing).toBeGreaterThan(-1);
      expect(rosa.frames.slice(closing + 1).filter((f) => f.msg.type === "text")).toEqual([]);
      expect(rosa.ended()!.at - rosa.frames[closing]!.at).toBeLessThanOrEqual(3000);
      expect(rosa.ended()!.reason).toBe("lost_race");
      expect(minh.texts()).toContain("You're booked");
      minh.hangUp();
      rosa.hangUp();
      for (const [n, sec] of [["Minh", "95"], ["Rosa", "70"], ["Grace", "30"]] as const) await tw.status(att(n), sid(n), "completed", { CallDuration: sec });

      // 4. The family and callback follow-ups are placed, answered, heard and ended.
      await until(() => rest.created.length === 5);
      for (const [to, role, words] of [["+15550100040", "family", "Lan can't make it today"], ["+15550100001", "followup", "Good news: Minh is covering"]] as const) {
        const c = rest.created.find((x) => x.to === to)!;
        const key = `fu:${new URL(c.url).searchParams.get("followup")}`;
        await tw.status(key, c.sid, "in-progress");
        const xml = (await tw.outbound(key, c.sid, to)).body;
        expect(xml).toContain(words);
        expect(xml).not.toMatch(/sick|ill\b|unwell/i); // commitment 6: never why
        const call = await RelayClient.open(port, { callSid: c.sid, customParameters: { callId: paramOf(xml, "callId"), role, followupId: paramOf(xml, "followupId") } });
        await tw.amd(key, c.sid, "human");
        call.say("Oh, thank you for letting me know.");
        await call.waitFor(() => call.ended() !== null);
        call.hangUp();
        await tw.status(key, c.sid, "completed", { CallDuration: "20" });
      }

      // 5. Replays change nothing (Review Focus 2).
      expect((await tw.status(att("Minh"), sid("Minh"), "completed", { CallDuration: "95" })).statusCode).toBe(204);
      expect((await tw.amd(att("Grace"), sid("Grace"), "human")).statusCode).toBe(204);
      expect((await tw.outbound(att("Minh"), sid("Minh"), "+15550100002")).body).toContain("<Hangup/>");
      await live.coordinator.idle();

      // The Board and the database agree with the story.
      const b = board();
      expect(b).toMatchObject({ status: "FILLED", source: "live" });
      expect(Object.fromEntries(b.lanes.map((l) => [l.firstName, l.state]))).toEqual({ Minh: "won", Grace: "voicemail", Rosa: "lost_race" });
      const types = (db.prepare("SELECT type FROM events WHERE campaign_id = ? ORDER BY id").all(campaignId) as { type: string }[]).map((r) => r.type);
      expect(types.filter((t) => t === "shift.filled")).toHaveLength(1);
      const events = (await live.app.inject(`/api/campaigns/${campaignId}/events`)).json().events;
      const ix = (pred: (e: { type: string; attemptId?: string; outcome?: string }) => boolean) => events.findIndex(pred);
      expect(ix((e) => e.type === "shift.filled")).toBeLessThan(ix((e) => e.type === "attempt.outcome" && e.attemptId === att("Rosa") && e.outcome === "lost_race"));
      expect(db.prepare("SELECT call_sid, event FROM twilio_events GROUP BY call_sid, event HAVING COUNT(*) > 1").all()).toEqual([]);
      expect(db.prepare("SELECT kind, status FROM followups ORDER BY kind").all()).toEqual([{ kind: "callback", status: "done" }, { kind: "family", status: "done" }]);
      expect(db.prepare("SELECT role, COUNT(*) n, SUM(ended_at IS NOT NULL) ended FROM calls GROUP BY role ORDER BY role").all()).toEqual([
        { role: "callout", n: 1, ended: 1 }, { role: "candidate", n: 3, ended: 3 }, { role: "family", n: 1, ended: 1 }, { role: "followup", n: 1, ended: 1 },
      ]);
      // Lan's inbound call (1 started minute, metered at relay close) + Minh 95 s + Rosa 70 s + Grace 30 s + two 20 s follow-ups.
      const twilioUsd = (1 + 2 + 2 + 1 + 1 + 1) * PRICE.min + 5 * PRICE.amd;
      expect(live.spend.today().twilioUsd).toBeCloseTo(twilioUsd);
      expect(live.spend.today().llmUsd).toBeCloseTo(1000 * PRICE.inTok + 50 * PRICE.outTok);
      // Every eight-commitment check holds for the real lanes (the same checks the SIM eval runs).
      expect(checkContracts(contractInputFrom({ db, campaignId, events }))).toEqual([]);
    } finally {
      await live.stop();
    }
  }, 30_000);
});
```
The test reads the events through the public `/api/campaigns/:id/events` route, deliberately. The demo sandbox masks phone numbers there, and nobody says a number in this story, so nothing it checks is affected.

- [ ] **Step 3: Run it**

Run: `npx vitest run test/integration/fake-twilio.test.ts`

Expected: PASS within 30 s, and no request leaves `127.0.0.1`.

If it fails, the assertion message names the stage: the call-out, AMD, the race, the follow-ups or the replays. Fix the owning task's code, not this test, unless a step here contradicts a decision recorded in that task.

- [ ] **Step 4: Run everything**

Run: `npm run typecheck && npm test`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add test/support/relay-client.ts test/integration/fake-twilio.test.ts src/eval/runner.ts
git commit -m "test: whole real-call story against a fake Twilio over a real socket (Plan 2b exit criterion)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 18: Eval: relay scenarios, voicemail wording, spend ceiling

**Files:**
- Create: `src/eval/relay-rig.ts`, `src/eval/scenarios/relay.ts`
- Modify:
  - `src/eval/scenario.ts`: kind `"relay"`
  - `src/eval/runner.ts`: runs relay scenarios
  - `src/eval/scenarios/index.ts`: includes `RELAY_SCENARIOS`
  - `src/eval/scenarios/campaign.ts`: the `voicemail` check, and a new `spend-ceiling` scenario
  - `src/sim/campaign-sim.ts`: `SimOptions.spendGate`
- Test: `test/eval/relay-scenarios.test.ts`

**Interfaces:**
- Consumes:
  - `buildLive`, `FakeTwilioRest` and `ScriptLlm`;
  - `voicemailLine`;
  - `CoordinatorDeps.spendGate`.
- Produces:
  - `Scenario` gains `{ id; title; tags; kind: "relay"; run(): Promise<string[]> }`. The returned strings are failures; an empty array is a pass.
  - `startRelayRig(o: { rules?: Rule[]; scripts: Partial<Record<Role, ScriptStep[][]>> }): Promise<RelayRig>`.
  - `RelayRig`:
    - `{ live; port; rest; campaignId(): string; att(name); sid(name) }`;
    - `callout(text: string[]): Promise<void>`;
    - `answerLeg(name, by): Promise<RigCall | null>`;
    - `answerFollowup(to): Promise<RigCall>`;
    - `stop()`.
  - `RigCall`: `{ say(t); press(d); texts(); ended(); waitFor(pred, ms?) }`.
  - `SimOptions.spendGate?: CoordinatorDeps["spendGate"]`.

The rig runs the real server in-process with signature validation off. It is not a security test; that is Task 10's job. It uses Node 22's global `WebSocket`, so `src/` imports no test-only package.

- [ ] **Step 1: Write the failing test**

`test/eval/relay-scenarios.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { openDb } from "../../src/domain/db.js";
import { runSuite } from "../../src/eval/runner.js";
import { RELAY_SCENARIOS } from "../../src/eval/scenarios/relay.js";
import { CAMPAIGN_SCENARIOS } from "../../src/eval/scenarios/campaign.js";

describe("Plan 2b eval scenarios", () => {
  it("every relay scenario passes offline", async () => {
    const r = await runSuite(RELAY_SCENARIOS, { db: openDb(":memory:") });
    expect(r.results.map((x) => [x.id, x.status, x.failures])).toEqual(RELAY_SCENARIOS.map((s) => [s.id, "passed", []]));
  }, 60_000);

  it("the voicemail and spend-ceiling SIM scenarios pass", async () => {
    const picked = CAMPAIGN_SCENARIOS.filter((s) => s.id === "voicemail" || s.id === "spend-ceiling");
    expect(picked).toHaveLength(2);
    const r = await runSuite(picked, { db: openDb(":memory:") });
    expect(r.results.every((x) => x.status === "passed")).toBe(true);
  });
});
```
(`runSuite`'s result type is `SuiteResult` with `results: ScenarioResult[]`, where each result has `id`, `status` and `failures`. If its passing status string differs from `"passed"`, use the string the existing `test/eval` tests assert.)

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run test/eval/relay-scenarios.test.ts`

Expected: FAIL. `scenarios/relay.js` is not found, and the `spend-ceiling` scenario is missing.

- [ ] **Step 3: Implement the scenario kind, the SIM gate and the SIM scenarios**

In `src/eval/scenario.ts`, add to the `Scenario` union:
```ts
  /** Runs through the real server, the relay socket and Twilio's webhooks, all offline (fake REST, scripted model). */
  | { id: string; title: string; tags: string[]; kind: "relay"; run: () => Promise<string[]> };
```
In `src/eval/runner.ts` `runSuite`, right after the `needs_model` branch:
```ts
    if (s.kind === "relay") {
      let relayFailures: string[];
      let relayTimer: NodeJS.Timeout | undefined;
      try {
        relayFailures = await Promise.race([
          s.run(),
          new Promise<never>((_, reject) => { relayTimer = setTimeout(() => reject(new Error(`no result after ${SCENARIO_TIMEOUT_MS / 1000} s`)), SCENARIO_TIMEOUT_MS); }),
        ]);
      } catch (err) {
        relayFailures = [`crashed: ${err instanceof Error ? err.message : String(err)}`];
      } finally {
        clearTimeout(relayTimer);
      }
      results.push({ id: s.id, title: s.title, status: relayFailures.length ? "failed" : "passed", failures: relayFailures });
      continue;
    }
```
(Use the same `status` strings the SIM branch pushes.)

In `src/sim/campaign-sim.ts`:
- `SimOptions` gains `/** Passed to the coordinator: a refusal escalates instead of dialing (spec §2.7). */ spendGate?: CoordinatorDeps["spendGate"];`.
- The `new CampaignCoordinator({...})` call gains `spendGate: o.spendGate,`.

In `src/eval/scenarios/campaign.ts`, the `voicemail` scenario's `check` becomes:
```ts
      check: (r) => {
        const vm = r.transcript.filter((t) => t.firstName === "Minh" && t.speaker === "agent").map((t) => t.text);
        return [
          ...(vm.some((t) => /Alvarez|Pine/.test(t)) ? ["voicemail named the client"] : []),
          ...(vm[0] === voicemailLine("Northfield Home Care") ? [] : [`voicemail was "${vm[0] ?? ""}", expected the AI-disclosing voicemail line`]),
        ];
      },
```
Import `voicemailLine` from `../../conversation/lane-lines.js`, and append this scenario:
```ts
  defineScenario({
    id: "spend-ceiling", title: "The day's call budget is used up: escalate to the scheduler, dial nobody", tags: ["spend", "escalation"], kind: "sim",
    setup: { goals: { cg_minh: accept }, spendGate: () => ({ ok: false, reason: "daily_ceiling" }) },
    expect: {
      status: "ESCALATED", filledBy: null, escalation: "spend_ceiling", neverDialed: ["cg_minh", "cg_grace", "cg_rosa"],
      check: (r) => (r.board.callerHears?.text === "I can't place any more calls today, so I've passed this to Dana." ? [] : [`caller heard "${r.board.callerHears?.text ?? ""}"`]),
    },
  }),
```

- [ ] **Step 4: Implement the relay rig and the relay scenarios**

`src/eval/relay-rig.ts`:
```ts
import type { AddressInfo } from "node:net";
import { buildLive, type Live } from "../app/live.js";
import { loadConfig } from "../config.js";
import { ManualClock } from "../coordination/clock.js";
import { openDb } from "../domain/db.js";
import type { Role } from "../domain/types.js";
import { ScriptLlm, type ScriptStep } from "../llm/script.js";
import { createLogger } from "../observability/log.js";
import type { Rule } from "../rules/catalog.js";
import { addRules } from "../sim/campaign-sim.js";
import { fakeSid, FakeTwilioRest } from "../telephony/fake-twilio-rest.js";

const NOW = new Date("2026-12-10T10:02:00Z");

export interface RigCall {
  say(t: string): void; press(d: string): void; texts(): string; ended(): boolean; waitFor(pred: () => boolean, ms?: number): Promise<void>;
}
export interface RelayRig {
  live: Live; port: number; rest: FakeTwilioRest;
  campaignId(): string; att(name: string): string; sid(name: string): string;
  callout(lines: string[]): Promise<void>;
  answerLeg(name: string, by: "human" | "machine"): Promise<RigCall | null>;
  answerFollowup(to: string): Promise<RigCall>;
  stop(): Promise<void>;
}

const waitFor = async (pred: () => boolean, ms = 4000, what = "condition") => {
  const t0 = Date.now();
  while (!pred()) { if (Date.now() - t0 > ms) throw new Error(`${what} not met within ${ms} ms`); await new Promise((r) => setTimeout(r, 10)); }
};
const param = (xml: string, name: string) => new RegExp(`<Parameter name="${name}" value="([^"]+)"/>`).exec(xml)?.[1] ?? "";
const form = (p: Record<string, string>) => ({ payload: new URLSearchParams(p).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });

/** The real server with a fake Twilio and scripted models, for eval scenarios that need the relay path (spec §9). */
export async function startRelayRig(o: { rules?: Rule[]; scripts: Partial<Record<Role, ScriptStep[][]>> }): Promise<RelayRig> {
  const db = openDb(":memory:");
  const rest = new FakeTwilioRest();
  const next: Record<string, number> = {};
  const config = loadConfig({ PUBLIC_BASE_URL: "https://h.example", TWILIO_ACCOUNT_SID: "ACeval", TWILIO_AUTH_TOKEN: "eval", TWILIO_PHONE_NUMBER: "+15550001111", TELEPHONY: "twilio", VALIDATE_TWILIO_SIGNATURE: "false" });
  const live = await buildLive(config, {
    db, rest, clock: new ManualClock(NOW), llm: new ScriptLlm([]), log: createLogger("silent"), startWaitMs: 200, amdFallbackMs: 60_000,
    relayTiming: { msPerChar: 1, maxEndDelayMs: 200 },
    llmFor: (role) => { const i = next[role] ?? 0; next[role] = i + 1; return new ScriptLlm(o.scripts[role]?.[i] ?? []); },
  });
  if (o.rules?.length) addRules(db, "demo", o.rules, NOW);
  await live.app.listen({ port: 0, host: "127.0.0.1" });
  const port = (live.app.server.address() as AddressInfo).port;
  const post = (url: string, p: Record<string, string>) => live.app.inject({ method: "POST", url, ...form(p) });

  const open = async (callSid: string, params: Record<string, string>): Promise<RigCall> => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
    const frames: { type: string; token?: string }[] = [];
    ws.onmessage = (ev) => frames.push(JSON.parse(String(ev.data)) as { type: string; token?: string });
    await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error("relay socket error")); });
    ws.send(JSON.stringify({ type: "setup", sessionId: `VX${callSid.slice(-8)}`, callSid, customParameters: params }));
    const texts = () => frames.filter((f) => f.type === "text").map((f) => f.token ?? "").join("");
    return {
      say: (t) => ws.send(JSON.stringify({ type: "prompt", voicePrompt: t, last: true })),
      press: (d) => ws.send(JSON.stringify({ type: "dtmf", digit: d })),
      texts, ended: () => frames.some((f) => f.type === "end"),
      waitFor: (pred, ms) => waitFor(pred, ms, `relay (heard: ${texts()})`),
    };
  };

  const campaignId = () => (db.prepare("SELECT id FROM campaigns ORDER BY created_at DESC LIMIT 1").get() as { id: string }).id;
  const att = (name: string) => live.coordinator.board(campaignId()).lanes.find((l) => l.firstName === name)!.attemptId;
  const sid = (name: string) => rest.sidFor(att(name));
  return {
    live, port, rest, campaignId, att, sid,
    async callout(lines) {
      const xml = (await post("/twiml/inbound", { CallSid: fakeSid(900), From: "+15550100001", To: config.TWILIO_PHONE_NUMBER })).body;
      const call = await open(fakeSid(900), { callId: param(xml, "callId"), role: "callout" });
      for (const line of lines) {
        const before = call.texts().length;
        call.say(line);
        await call.waitFor(() => call.texts().length > before);
      }
      await waitFor(() => rest.created.length > 0, 4000, "first dial");
    },
    async answerLeg(name, by) {
      const a = att(name), s = sid(name);
      for (const st of ["ringing", "in-progress"]) await post(`/twilio/status?attempt=${a}`, { CallSid: s, CallStatus: st });
      const xml = (await post(`/twiml/outbound?attempt=${a}`, { CallSid: s, To: "+15550100000" })).body;
      if (by === "machine") {
        await post(`/twilio/amd?attempt=${a}`, { CallSid: s, AnsweredBy: "machine_end_beep" });
        return null;
      }
      const call = await open(s, { callId: param(xml, "callId"), role: "candidate", attemptId: a });
      await post(`/twilio/amd?attempt=${a}`, { CallSid: s, AnsweredBy: "human" });
      return call;
    },
    async answerFollowup(to) {
      await waitFor(() => rest.created.some((c) => c.to === to), 4000, `a follow-up to ${to}`);
      const c = rest.created.find((x) => x.to === to)!;
      const id = new URL(c.url).searchParams.get("followup")!;
      await post(`/twilio/status?followup=${id}`, { CallSid: c.sid, CallStatus: "in-progress" });
      const xml = (await post(`/twiml/outbound?followup=${id}`, { CallSid: c.sid, To: to })).body;
      const call = await open(c.sid, { callId: param(xml, "callId"), role: param(xml, "role"), followupId: id });
      await post(`/twilio/amd?followup=${id}`, { CallSid: c.sid, AnsweredBy: "human" });
      return call;
    },
    async stop() { await live.stop(); db.close(); },
  };
}
```
`addRules` is not a new function. It is the step `runCampaignSim` already uses to apply `SimOptions.rules` as a new rule-set version. Export that existing step from `src/sim/campaign-sim.ts` under this name, with signature `(db, sandboxId, rules, now)`, and make `runCampaignSim` call the export. The rig imports it statically, as shown.

`src/eval/scenarios/relay.ts`:
```ts
import type { ConversationItem } from "../../llm/types.js";
import type { Rule } from "../../rules/catalog.js";
import { startRelayRig } from "../relay-rig.js";
import type { Scenario } from "../scenario.js";

const said = (items: readonly ConversationItem[]) => {
  const r = [...items].reverse().find((i) => i.kind === "tool_results");
  return r && r.kind === "tool_results" ? String((JSON.parse(r.results[0]!.content) as { say?: string }).say ?? "") : "";
};
const lastUser = (items: readonly ConversationItem[]) => [...items].reverse().find((i) => i.kind === "user");
const report = { toolCalls: [{ id: "r1", name: "report_callout", input: { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } }] };
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };

async function within(run: (fail: (m: string) => void) => Promise<void>): Promise<string[]> {
  const failures: string[] = [];
  await run((m) => failures.push(m));
  return failures;
}

export const RELAY_SCENARIOS: Scenario[] = [
  {
    id: "relay-dtmf-accept", title: "Over the relay, pressing 1 reaches the model as a key press and books", tags: ["relay", "dtmf"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ scripts: {
        callout: [[report, { text: ["Okay."] }]],
        candidate: [[
          (items) => (/\[caller pressed 1\]/.test(JSON.stringify(lastUser(items))) ? { toolCalls: [{ id: "a1", name: "accept_shift", input: {} }] } : { text: ["Sorry, was that a yes?"] }),
          (items) => ({ text: [said(items)] }),
        ]],
      } });
      try {
        await rig.callout(["I'm sick today."]);
        const minh = (await rig.answerLeg("Minh", "human"))!;
        minh.press("1");
        await minh.waitFor(() => minh.texts().includes("You're booked"));
        const b = rig.live.coordinator.board(rig.campaignId());
        if (b.status !== "FILLED" || b.receipt?.firstName !== "Minh") fail(`expected Minh booked, board says ${b.status}`);
      } finally { await rig.stop(); }
    }),
  },
  {
    id: "relay-machine-voicemail", title: "A machine on a real leg gets the AI-disclosing voicemail through a Calls update", tags: ["relay", "voicemail", "privacy"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ scripts: { callout: [[report, { text: ["Okay."] }]] } });
      try {
        await rig.callout(["I'm sick today."]);
        await rig.answerLeg("Grace", "machine");
        const twiml = rig.rest.updates.find((u) => u.sid === rig.sid("Grace") && "twiml" in u.update);
        const text = twiml && "twiml" in twiml.update ? twiml.update.twiml : "";
        if (!text.includes("this is Covered, the AI scheduling line")) fail(`voicemail TwiML was: ${text}`);
        if (/Alvarez|Pine/.test(text)) fail("voicemail named the client");
      } finally { await rig.stop(); }
    }),
  },
  {
    id: "relay-family-wording", title: "The family call says who is coming, never why, and opens with the AI disclosure", tags: ["relay", "family", "privacy"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ scripts: {
        callout: [[report, { text: ["Okay."] }]],
        candidate: [[{ toolCalls: [{ id: "a1", name: "accept_shift", input: {} }] }, (items) => ({ text: [said(items)] })]],
        family: [[{ toolCalls: [{ id: "h1", name: "confirm_heard", input: {} }] }, { text: ["Take care, bye!"], toolCalls: [{ id: "e1", name: "end_call", input: { outcome: "heard" } }] }]],
      } });
      try {
        await rig.callout(["I'm sick today."]);
        const minh = (await rig.answerLeg("Minh", "human"))!;
        minh.say("Yes, I'll take it.");
        await minh.waitFor(() => minh.texts().includes("You're booked"));
        const sofia = await rig.answerFollowup("+15550100040");
        sofia.say("Thanks for telling me.");
        await sofia.waitFor(() => sofia.ended());
        const planned = (rig.live.db.prepare("SELECT line FROM followups WHERE kind = 'family'").get() as { line: string }).line;
        if (/sick|ill\b|unwell|fever/i.test(planned + sofia.texts())) fail("the family heard why Lan is absent");
        const row = rig.live.db.prepare("SELECT status FROM followups WHERE kind = 'family'").get() as { status: string };
        if (row.status !== "done") fail(`family follow-up is ${row.status}`);
      } finally { await rig.stop(); }
    }),
  },
  {
    id: "relay-scheduler-approval", title: "Dana approves a held caregiver by voice after a read-back; Minh gets the replacement call", tags: ["relay", "scheduler", "approval"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ rules: [askFirst], scripts: {
        callout: [[report, { text: ["Okay."] }]],
        candidate: [[{ toolCalls: [{ id: "a1", name: "accept_shift", input: {} }] }, (items) => ({ text: [said(items)] })]],
        scheduler: [[
          { toolCalls: [{ id: "s1", name: "approve_pending", input: { caregiver_first_name: "Minh", read_back_confirmed: false } }] },
          (items) => ({ text: [said(items)] }),
          { toolCalls: [{ id: "s2", name: "approve_pending", input: { caregiver_first_name: "Minh", read_back_confirmed: true } }] },
          (items) => ({ text: [said(items)], toolCalls: [{ id: "s3", name: "end_call", input: { outcome: "approved" } }] }),
        ]],
      } });
      try {
        await rig.callout(["I'm sick today."]);
        const minh = (await rig.answerLeg("Minh", "human"))!;
        minh.say("Yes.");
        await minh.waitFor(() => minh.texts().includes("confirm with"));
        const dana = await rig.answerFollowup("+15550100009");
        dana.say("Go ahead.");
        await dana.waitFor(() => dana.texts().includes("Just to confirm"));
        dana.say("Yes, book Minh.");
        await dana.waitFor(() => dana.ended());
        const b = rig.live.coordinator.board(rig.campaignId());
        if (b.status !== "FILLED") fail(`expected FILLED after voice approval, got ${b.status}`);
        if (!rig.live.dispatcher?.hasReplacement(rig.campaignId())) fail("no replacement call planned for Minh");
      } finally { await rig.stop(); }
    }),
  },
];
```
In `src/eval/scenarios/index.ts`, add `...RELAY_SCENARIOS` to the exported scenario list, next to `CAMPAIGN_SCENARIOS` and `NEEDS_MODEL_SCENARIOS`. In `needs-model.ts`, the `dtmf` and `family-call` entries stay: they still need a real model to choose the tool from free speech, and the relay scenarios above test the transport and the wording, not that choice. Edit their `needs` text to say so:
- `dtmf`: "the model must read '[caller pressed 1]' as yes; transport covered by relay-dtmf-accept";
- `family-call`: "the family prompt with a real model; wording and privacy covered by relay-family-wording".

- [ ] **Step 5: Run the tests**

Run: `npx vitest run test/eval && npm run typecheck && npm run eval`

Expected: PASS. The report lists the 4 relay scenarios as passed.

- [ ] **Step 6: Commit**

```bash
git add src/eval/relay-rig.ts src/eval/scenarios/relay.ts src/eval/scenario.ts src/eval/runner.ts src/eval/scenarios/index.ts src/eval/scenarios/campaign.ts src/eval/scenarios/needs-model.ts src/sim/campaign-sim.ts test/eval/relay-scenarios.test.ts
git commit -m "feat(eval): relay scenarios (dtmf, machine voicemail, family wording, scheduler voice approval), spend-ceiling SIM scenario" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 19: README and `.env.example`

**Files:**
- Modify: `README.md` (new section after "Run locally"), `.env.example` (new settings, empty or default values only)

**Interfaces:**
- Consumes: the setting names of Task 6.
- Produces: no code.

- [ ] **Step 1: Add the settings to `.env.example`**

Append this to `.env.example`, after the `# Voice (ConversationRelay)` block. Values are defaults or empty: never a real secret.
```
# Real calls (Plan 2b). TELEPHONY=fake keeps every call simulated and free; twilio needs every Twilio setting above
# and an https PUBLIC_BASE_URL. Unset: twilio when TWILIO_ACCOUNT_SID is set, fake otherwise.
TELEPHONY=fake
# Model for live voice turns; empty means LLM_MODEL.
VOICE_MODEL=
MAX_LIVE_LEGS=6
DAILY_SPEND_CEILING_USD=5
CAMPAIGN_SPEND_CAP_USD=1
# Price estimates (read 2026-12-10): twilio.com/en-us/voice/pricing/us and platform.claude.com/docs/en/about-claude/pricing
TWILIO_PRICE_PER_MIN_USD=0.084
TWILIO_AMD_PRICE_USD=0.0075
LLM_PRICE_IN_PER_MTOK=4
LLM_PRICE_OUT_PER_MTOK=20
# Signs staff sessions (web track). 32+ random characters; set it only in .env or Fly secrets.
SESSION_SECRET=
```

- [ ] **Step 2: Add the README section**

Insert after the "Run locally" section of `README.md`:
````markdown
## Real phone calls

Covered places real calls only when `TELEPHONY=twilio`. With `TELEPHONY=fake` (the default without a Twilio account), every caregiver is played by a scripted persona and nothing is dialed.

What happens on a real call-out:

1. The caller reaches the Twilio number. `/twiml/inbound` connects ConversationRelay to `/relay`.
2. Covered dials the first wave through Twilio's Calls API with async answering-machine detection. Status callbacks go to `/twilio/status` and the AMD result to `/twilio/amd`, all signed and idempotent.
3. Each answered leg fetches `/twiml/outbound`, which records the call before Covered speaks. A machine gets a short voicemail that names no client.
4. The first yes books the shift. Every other live call hears one closing line and ends within 3 seconds.
5. The family, the caller (if they asked) and any held caregiver are called back once each, also after a restart.

Limits that protect the bill:

| Setting | Default | What it does |
|---|---|---|
| `MAX_LIVE_LEGS` | 6 | Most calls up at once, across all campaigns |
| `DAILY_SPEND_CEILING_USD` | 5 | Past this estimate, new waves escalate to the scheduler instead of dialing |
| `CAMPAIGN_SPEND_CAP_USD` | 1 | The same, per campaign |

`/status` shows the day's estimated spend against the ceiling. The estimates use the prices in `.env.example`, with their sources.

Run the offline proof before any real call:

```bash
npx vitest run test/integration/fake-twilio.test.ts
npm run eval
```

The server refuses to start with `TELEPHONY=twilio` when a setting real calls need is missing, and names that setting.
````

- [ ] **Step 3: Check for secrets and commit**

Run: `git diff -- .env.example README.md | grep -E "AC[0-9a-f]{32}|sk-ant|SK[0-9a-f]{32}" ; echo "exit $?"`

Expected: `exit 1`, meaning nothing secret-shaped matched.

```bash
git add README.md .env.example
git commit -m "docs: real-call settings, spend limits and the offline proof" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 20: LIVE gate: runbook and conversation-test template, then stop and ask the owner

**Files:**
- Create: `docs/superpowers/notes/2026-12-10-plan-2b-live-runbook.md` and `reports/CONVERSATION_TESTS.md`

**Interfaces:**
- Consumes: everything above.
- Produces: documents only. **No real call, number purchase, deploy, secret change or paid API call happens in this task.**

- [ ] **Step 1: Write the runbook**

`docs/superpowers/notes/2026-12-10-plan-2b-live-runbook.md`:
```markdown
# Plan 2b live run: runbook (needs the owner's approval before step 1)

Every step below spends money or changes a live system. Nothing here runs without the owner's explicit yes, given for this run.

## Before asking
- [ ] `npm run typecheck && npm test` passes on `feat/plan-2b`, and `test/integration/fake-twilio.test.ts` passes.
- [ ] `npm run eval` passes, including the 4 relay scenarios.
- [ ] The estimate for this run is written down. A sensible ceiling is 10 calls of up to 3 minutes:
      10 × 3 × $0.084 + 10 × $0.0075 = $2.60 Twilio, plus about $0.50 of model tokens.
      `DAILY_SPEND_CEILING_USD=5` stops new waves past that.

## What the owner approves (one message, all items listed)
1. Twilio credit or spend for the run, and the number in use (no new number purchase unless named).
2. Deploying `feat/plan-2b` to Fly with `TELEPHONY=twilio`. Secrets are set by the owner with `fly secrets set`; they are never typed by an agent.
3. Which real phones are called: the owner's own phones only, mapped to Lan, Minh, Grace and Rosa in the demo sandbox.
4. `VOICE_MODEL` (default: same as `LLM_MODEL`, spec ruling 6).

## Run (after approval)
1. `fly secrets list` shows `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `ANTHROPIC_API_KEY` and `SESSION_SECRET` (names only).
2. Deploy. The log line "Covered is listening" shows `telephony: "twilio"`. A missing setting stops the boot with its name.
3. In the Twilio console, the number's Voice webhook is `POST https://<app>/twiml/inbound`.
4. Plan 1 Task 13, steps 2–5, again on this build:
   - (2) Call the number from Lan's phone, report sick and ask for a callback.
   - (3) Answer Minh's phone and say yes. Let Grace's go to voicemail. Answer Rosa's and keep talking.
   - (4) Check that Rosa hears the closing line and the call ends within 3 s, that the family phone gets the family call, and that Lan gets the callback.
   - (5) Open the Board and `/status`. The run shows "live", the spend estimate has moved, and the last real call time is now.
5. Run 10 calls in all (spread over 2–3 runs) and fill in `reports/CONVERSATION_TESTS.md`.
6. Latency: `npm run report:latency` on the server's database. Record the p50 and p95 of turn latency from real calls only.

## Stop conditions
- Any call says "booked", "covered" or "taken" before a booking, gives an address before acceptance, or tells the family why: stop and file the transcript.
- The spend estimate passes $5, or Twilio's own usage page disagrees with it by more than 20%: stop.
- Any webhook answers 403 for a real Twilio request: stop. The signature or the base URL is wrong.

## After
- Set `TELEPHONY=fake` again unless the owner says to keep live calls on.
- Write the results into `reports/CONVERSATION_TESTS.md` and the latency numbers into the PR description.
```

- [ ] **Step 2: Write the template**

`reports/CONVERSATION_TESTS.md`:
```markdown
# Conversation tests: real calls (Plan 2b)

Build: `<git sha>` · Date: `<YYYY-MM-DD>` · VOICE_MODEL: `<model>` · Approved by: `<owner>` on `<date>`

| # | Role | Scenario | Result (pass/fail) | Commitment broken (1–8) or none | Turn latency p50 / p95 (ms) | Cost estimate (USD) | Notes |
|---|---|---|---|---|---|---|---|
| 1 | callout | Lan reports sick, asks for a callback | | | | | |
| 2 | candidate | Minh says yes | | | | | |
| 3 | candidate | Grace's voicemail | | | | | |
| 4 | candidate | Rosa wrapped up after the booking (≤3 s) | | | | | |
| 5 | family | Sofia told who is coming, not why | | | | | |
| 6 | followup | Lan's callback | | | | | |
| 7 | candidate | Press 1 to accept | | | | | |
| 8 | scheduler | Dana approves a hold by voice | | | | | |
| 9 | candidate | Opt-out ("stop calling me") | | | | | |
| 10 | callout | Barge-in during the agent's reply | | | | | |

Totals: p50 `<ms>` · p95 `<ms>` (real calls only, `npm run report:latency`) · Twilio usage page `<USD>` vs /status estimate `<USD>`.
```

- [ ] **Step 3: Commit, then stop**

```bash
git add docs/superpowers/notes/2026-12-10-plan-2b-live-runbook.md reports/CONVERSATION_TESTS.md
git commit -m "docs: Plan 2b live runbook and conversation-test template (live run awaits owner approval)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

**STOP HERE.** Send the owner one message containing:
- the four approval items from the runbook;
- the cost estimate;
- the link to the runbook.

Do not deploy, set secrets or place a call until the owner answers yes to each item.

---

## Self-Review

**1. Spec coverage**

| Spec section | Where |
|---|---|
| §1 (real calls end to end) | Tasks 9–17. The exit criterion is Task 17; the live gate is Task 20. |
| §2.1 carried fixes R2, R3, R4, C10 and the guards | Tasks 1, 2, 3 |
| §2.2 TwilioDialer: caps, AMD, hangup by state | Task 9 |
| §2.3 outbound TwiML, roles, greetings, per-role relay attributes | Task 11 |
| §2.3 candidate, follow-up, family and scheduler roles | Tasks 13, 14, 15 |
| §2.4 signed, idempotent callbacks | Task 10 |
| §2.5 lost-race wrap-up ≤3 s | Task 12 (`closeWith`) and Task 13 (`RelayLane`), proven in Task 17 |
| §2.6 follow-ups exactly once, and restart | Task 14 |
| §2.7 spend: governor, gate, ceilings | Tasks 6, 7 |
| §2.7 consent | Tasks 4, 5 |
| §2.7 transcript gate, masking, rate limits, SSE caps, HSTS | Task 8 |
| §2.8 exact window maths, commit guard, persona timeout, indexed status | Tasks 2, 4 |
| §2.9 VOICE_MODEL (LLM_MODEL unchanged) | Tasks 6, 16 |
| §4 rows: `calls.role`, consent, `sandboxes.kind` agency, `twilio_events`, `spend.sandbox_id` | Task 4 |
| §5 engine settings | Task 6, documented in Task 19 |
| §6 / §9 eval and tests | Tasks 17, 18 |
| §7 live run | Task 20 |

Not covered here, and owned by the WEB plan: the staff, passkey and session tables, and every `web/src` UI change beyond the compile fixes in Tasks 3 and 6.

**2. Placeholder scan**

No step says "TBD", "add error handling" or "similar to Task N". Two places tell the implementer to match an existing name in code this plan cannot see verbatim:
- the `runSuite` status string (Task 18);
- `addRules` (Task 18), an existing step that is exported under that name.

Each of these names the exact file and line or grep to check.

**3. Type consistency**

These names are used identically across tasks:
- `legCap`;
- `followupKey`;
- `StatusOutcome`;
- `FollowupCallInfo`;
- `RoleKit` and `RoleSession`;
- `SessionControl`;
- `UsageSink`;
- `SpendGovernor.recordCall` and `recordLlm`;
- `admitWave`;
- `attemptForCall`;
- `recordTwilioEvent`;
- `CampaignSource`.

The staff-auth exports match the WEB contract exactly. The `EngineFactory` 4th argument is threaded through every factory and test caller (Task 12).

**4. Review Focus**

Each of the five lines has a test in its owning task, and Task 17 exercises them together:
1. Tasks 9 and 13.
2. Task 10.
3. Task 12.
4. Task 14.
5. Task 14.
