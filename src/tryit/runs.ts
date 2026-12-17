import { randomBytes, timingSafeEqual } from "node:crypto";
import { seedMinhPhone, seedSandbox } from "../../db/seed.js";
import type { Config } from "../config.js";
import type { CampaignCoordinator } from "../coordination/campaign.js";
import type { EventStore } from "../coordination/events.js";
import { inTransaction, type Db } from "../domain/db.js";
import type { Repo } from "../domain/repo.js";
import type { SpendGovernor } from "../ops/spend.js";
import type { Clock, Timer } from "../shared/clock.js";
import { hashToken } from "../staff/tokens.js";
import { ConcurrencyCap } from "../web/rate-limit.js";
import type { JudgeLanes } from "./judge-lanes.js";
import { ipHash } from "./limits.js";
import { checkPhone, codeMatches, phoneHash, phoneModeOn, refusedNumbers } from "./phone.js";
import { purgeSandbox, type RunsRepo, type RunEndReason, type RunRow } from "./runs-repo.js";

export type TryRefusal = "daily_budget" | "ip_limit" | "busy" | "phone_off" | "bad_code" | "code_tries" | "consent" | "bad_number" | "country" | "number_limit" | "phone_daily_limit";
export type PhoneRequest = { accessCode: string; number: string; country: string; consent: boolean };
export type CreateResult = { ok: true; runId: string; writeKey: string } | { ok: false; reason: TryRefusal };
export type SayRefusal = { ok: false; reason: "empty" | "too_long" | "too_many" | "not_open" | "ended" | "spend_cap" };

const DAY = 86_400_000;
/** The start of `now`'s day in UTC: the per-IP limit's day (ruling R24). */
export const utcMidnight = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const KEEP_MS = 7 * DAY;
/** Why Covered stopped the calls, in plain words, for each way a run can end early (ruling R23). */
export const STOP_REASON: Record<RunEndReason, string> = {
  time_limit: "this Try it run reached its time limit",
  spend_cap: "this Try it run reached its spending limit",
  dropped: "the server restarted",
  finished: "this Try it run was closed",
};
/** A run that failed while it was being created ends "dropped", and its stopped campaign says this, never a restart. */
const CREATE_FAILED = "this Try it run could not start";
/** A campaign in one of these, with every lane ended, has nothing left to run (ESCALATED: Covered has no one left to call). */
const SETTLED = ["FILLED", "ESCALATED", "UNFILLED", "CANCELLED", "HANDED_OFF"];

export interface RunServiceDeps {
  db: Db; repo: Repo; runs: RunsRepo; coordinator: CampaignCoordinator; events: EventStore; clock: Clock; spend: SpendGovernor;
  lanes: JudgeLanes; config: Config;
  onError: (err: unknown, where: string) => void;
}

/** Try it runs (spec §3.1, §5): create within the limits, end on time or spend, purge after 7 days. */
export class RunService {
  private readonly atOnce: ConcurrencyCap;
  private readonly release = new Map<string, () => void>();
  private readonly timers = new Map<string, Timer>();
  private readonly unsubscribe = new Map<string, () => void>();
  private readonly messages = new Map<string, number>();
  private readonly draining = new Set<Promise<void>>();

  constructor(private readonly d: RunServiceDeps) {
    this.atOnce = new ConcurrencyCap({ perKey: Number.MAX_SAFE_INTEGER, total: d.config.TRY_RUNS_AT_ONCE });
  }

  async create(ip: string, phone?: PhoneRequest): Promise<CreateResult> {
    const c = this.d.config;
    const now = this.d.clock.now();
    const day = utcMidnight(now);
    const ipKey = ipHash(c.sessionSecret, ip);
    let e164: string | null = null;
    if (phone) {
      // The order matters (spec §3.1): off, too many wrong codes, the code, consent, the number; all before any write but the refusal row.
      if (!phoneModeOn(c)) return { ok: false, reason: "phone_off" };
      if (this.d.runs.countCodeRefusalsSince(ipKey, day) >= c.TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY) return { ok: false, reason: "code_tries" };
      if (!codeMatches(phone.accessCode, c.TRY_PHONE_ACCESS_CODE!)) { this.d.runs.recordCodeRefusal(ipKey, now); return { ok: false, reason: "bad_code" }; }
      if (phone.consent !== true) return { ok: false, reason: "consent" };
      const checked = checkPhone({ number: phone.number, country: phone.country, allowed: c.TRY_PHONE_COUNTRIES, refused: refusedNumbers(c) });
      if (!checked.ok) return { ok: false, reason: checked.reason };
      e164 = checked.e164;
    }
    if (this.d.spend.today().totalUsd >= c.DAILY_SPEND_CEILING_USD) return { ok: false, reason: "daily_budget" };
    // Counted since the last midnight UTC (ruling R24), so "come back after midnight UTC" is true; the table survives restarts.
    if (this.d.runs.countForIpSince(ipKey, day) >= c.TRY_RUNS_PER_IP_PER_DAY) return { ok: false, reason: "ip_limit" };
    const hash = e164 ? phoneHash(c.sessionSecret, e164) : null;
    if (hash && this.d.runs.countPhoneSince(hash, day) >= c.TRY_PHONE_CALLS_PER_NUMBER_PER_DAY) return { ok: false, reason: "number_limit" };
    // One live run per number: a second would ring the same phone while the first call may still be up (final review M5).
    if (hash && this.d.runs.hasLivePhone(hash)) return { ok: false, reason: "busy" };
    if (hash && this.d.runs.countPhoneRunsSince(day) >= c.TRY_PHONE_CALLS_PER_DAY) return { ok: false, reason: "phone_daily_limit" };
    const release = this.atOnce.acquire("all");
    if (!release) return { ok: false, reason: "busy" };
    const runId = randomBytes(16).toString("base64url");
    const sandboxId = `run_${runId}`;
    try {
      const writeKey = randomBytes(32).toString("base64url");
      const prefix = `${runId.slice(0, 8)}_`;
      inTransaction(this.d.db, () => {
        seedSandbox(this.d.db, { sandboxId, now, idPrefix: prefix, kind: "judge" });
        // The judge's number on Minh, in the seed's transaction, so a phone run never exists with Minh on the fictional number (spec §3.1).
        if (e164) this.d.db.prepare("UPDATE caregivers SET phone = ? WHERE sandbox_id = ? AND id = ?").run(e164, sandboxId, `${prefix}cg_minh`);
      });
      const r = this.d.repo.createCallout({ sandboxId, shiftId: `${prefix}sh_lan_1`, caregiverId: `${prefix}cg_lan`, reason: "sick", note: null, now });
      if (!r.ok) throw new Error(`run call-out failed: ${r.error}`);
      const campaignId = r.campaign.id;
      this.d.runs.insert({
        id: runId, sandboxId, campaignId, writeKeyHash: hashToken(c.sessionSecret, writeKey), ipHash: ipKey,
        mode: e164 ? "phone" : "text", phoneHash: hash,
        createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + KEEP_MS).toISOString(),
      });
      this.release.set(runId, release);
      this.timers.set(runId, this.d.clock.setTimer(new Date(now.getTime() + c.TRY_RUN_MAX_MINUTES * 60_000), () => this.end(runId, "time_limit").catch((err: unknown) => this.d.onError(err, "run time limit"))));
      // When the campaign is settled and every lane has ended, the run is over. Deferred: never inside the event's own commit.
      this.unsubscribe.set(runId, this.d.events.subscribe(() => {
        queueMicrotask(() => { if (this.settled(campaignId)) void this.end(runId, "finished").catch((err: unknown) => this.d.onError(err, "run auto-finish")); });
      }, { campaignId }));
      await this.d.coordinator.start(campaignId);
      return { ok: true, runId, writeKey };
    } catch (err) {
      // Separate steps, so a failure leaves debris unless it is cleaned up here (C7): a run whose row exists ends "dropped"
      // (its campaign stopped, its timer and subscription given up); before that, the half-made sandbox is purged.
      if (this.d.runs.find(runId)) {
        await this.finish(runId, "dropped", CREATE_FAILED).catch((e: unknown) => this.d.onError(e, "run create cleanup"));
      } else {
        this.close(runId);
        if (this.d.repo.sandboxKind(sandboxId) === "judge") this.purge({ sandboxId });
      }
      release(); // idempotent: finish() may already have given the place back
      throw err;
    }
  }

  find(runId: string): RunRow | null { return this.d.runs.find(runId); }

  /** What the status route says: how many messages the judge may still send, and how long a run may last. */
  messagesLeft(runId: string): number { return Math.max(0, this.d.config.TRY_MESSAGES_PER_RUN - (this.messages.get(runId) ?? 0)); }

  checkWrite(runId: string, writeKey: string | undefined): RunRow | null {
    if (!writeKey) return null;
    const run = this.d.runs.find(runId);
    if (!run) return null;
    const given = Buffer.from(hashToken(this.d.config.sessionSecret, writeKey));
    const stored = Buffer.from(run.writeKeyHash);
    return given.length === stored.length && timingSafeEqual(given, stored) ? run : null;
  }

  /** Minh's attempt in this run: the judge's lane. */
  minhAttempt(run: RunRow): string | null {
    return this.d.coordinator.board(run.campaignId).lanes.find((l) => l.firstName === "Minh")?.attemptId ?? null;
  }

  say(run: RunRow, text: string): SayRefusal | { ok: true } {
    const c = this.d.config;
    if (run.endedAt || this.d.runs.find(run.id)?.endedAt) return { ok: false, reason: "ended" };
    const said = text.trim(); // what is measured is what is sent
    if (!said) return { ok: false, reason: "empty" };
    if ([...said].length > c.TRY_MESSAGE_MAX_CHARS) return { ok: false, reason: "too_long" };
    const n = this.messages.get(run.id) ?? 0;
    if (n >= c.TRY_MESSAGES_PER_RUN) return { ok: false, reason: "too_many" };
    if (this.d.repo.campaignSpend(run.campaignId) > c.TRY_RUN_LLM_CAP_USD) {
      void this.end(run.id, "spend_cap").catch((err: unknown) => this.d.onError(err, "run spend end"));
      return { ok: false, reason: "spend_cap" };
    }
    const attempt = this.minhAttempt(run);
    const r = attempt ? this.d.lanes.say(attempt, said) : { ok: false as const, reason: "not_open" as const };
    if (!r.ok) return r;
    this.messages.set(run.id, n + 1);
    return { ok: true };
  }

  /**
   * The spend limit while the judge talks (spec §3.4): text runs are checked on each message (say) and never here; a phone
   * run has no messages, so this runs after every recorded usage. A live phone leg is not metered until it ends, so its
   * minutes so far are estimated, rounded up (plan ruling P6): a run may end a little early, never late.
   */
  checkSpend(sandboxId: string): void {
    const run = this.d.runs.findBySandbox(sandboxId);
    if (!run || run.endedAt || run.mode !== "phone") return;
    const c = this.d.config;
    const minutes = Math.ceil((this.d.clock.now().getTime() - Date.parse(run.createdAt)) / 60_000);
    const liveLeg = minutes * c.TWILIO_PRICE_PER_MIN_USD + c.TWILIO_AMD_PRICE_USD;
    if (this.d.repo.campaignSpend(run.campaignId) + liveLeg > c.TRY_RUN_LLM_CAP_USD) {
      void this.end(run.id, "spend_cap").catch((err: unknown) => this.d.onError(err, "run spend end"));
    }
  }

  async end(runId: string, reason: RunEndReason): Promise<void> {
    await this.finish(runId, reason, STOP_REASON[reason]);
  }

  /** `end`, with the words the stopped campaign gives as its reason. */
  private async finish(runId: string, reason: RunEndReason, words: string): Promise<void> {
    const run = this.d.runs.find(runId);
    if (!run || !this.close(runId, reason)) return;
    await this.closeCampaign(run, words);
  }

  /**
   * Purges every run past its expiry; returns how many. Runs hourly (live.ts). A run somehow still live is ended first
   * ("finished", its timer cancelled, its lanes hung up, its campaign settled) and purged once that has completed, so no
   * timer or text session outlives its sandbox; `drain()` resolves when those are done.
   */
  sweep(): number {
    this.d.runs.purgeCodeRefusalsBefore(new Date(this.d.clock.now().getTime() - KEEP_MS));
    const expired = this.d.runs.expired(this.d.clock.now());
    for (const run of expired) {
      if (run.endedAt) { this.purge(run); continue; }
      const p = this.end(run.id, "finished").catch((err: unknown) => this.d.onError(err, "run sweep end")).then(() => {
        this.purge(run);
        this.draining.delete(p);
      });
      this.draining.add(p);
    }
    return expired.length;
  }

  /** Resolves once the purges a sweep deferred (runs it had to end first) are done. */
  async drain(): Promise<void> {
    while (this.draining.size) await Promise.all([...this.draining]);
  }

  stop(): void {
    for (const t of this.timers.values()) t.cancel();
    this.timers.clear();
    for (const u of this.unsubscribe.values()) u();
    this.unsubscribe.clear();
  }

  /** The synchronous half of ending a run: the first end stands; its timer, subscription and place are given up. */
  private close(runId: string, reason?: RunEndReason): boolean {
    this.timers.get(runId)?.cancel();
    this.timers.delete(runId);
    this.unsubscribe.get(runId)?.();
    this.unsubscribe.delete(runId);
    if (!reason) return false;
    const ended = inTransaction(this.d.db, () => {
      if (!this.d.runs.end(runId, reason, this.d.clock.now())) return false;
      this.eraseNumber(runId); // the same transaction that marks the run ended (spec §3.5)
      return true;
    });
    if (!ended) return false;
    this.release.get(runId)?.();
    this.release.delete(runId);
    this.messages.delete(runId);
    return true;
  }

  /** A phone run's number leaves the sandbox: Minh gets the seed's fictional number back; the calls rows keep no number. */
  private eraseNumber(runId: string): void {
    const run = this.d.runs.find(runId);
    if (!run || run.mode !== "phone") return;
    this.d.db.prepare("UPDATE caregivers SET phone = ? WHERE sandbox_id = ? AND id = ?").run(seedMinhPhone(), run.sandboxId, `${runId.slice(0, 8)}_cg_minh`);
    this.d.db.prepare("UPDATE calls SET from_number = NULL, to_number = NULL WHERE sandbox_id = ?").run(run.sandboxId);
  }

  /**
   * Covered stops the calls with the run's reason (ruling R23: nobody took the call-out back), so no new wave is dialed;
   * what is still up is hung up and the effects run out.
   */
  private async closeCampaign(run: RunRow, words: string): Promise<void> {
    if (!SETTLED.includes(this.d.coordinator.board(run.campaignId).status)) {
      await this.d.coordinator.systemStop({ campaignId: run.campaignId, reason: words })
        .catch((err: unknown) => this.d.onError(err, "run end stop"));
    }
    for (const l of this.d.coordinator.board(run.campaignId).lanes) {
      if (!l.endedAt) await Promise.resolve().then(() => this.d.coordinator.hangUpLane(l.attemptId)).catch((err: unknown) => this.d.onError(err, "run end hang-up"));
    }
    const minh = this.minhAttempt(run);
    if (minh) await Promise.resolve().then(() => this.d.lanes.hangUp(minh)).catch((err: unknown) => this.d.onError(err, "run end text hang-up"));
    await Promise.resolve().then(() => this.d.coordinator.idle(run.campaignId)).catch((err: unknown) => this.d.onError(err, "run end idle"));
  }

  private purge(run: Pick<RunRow, "sandboxId">): void {
    try {
      purgeSandbox(this.d.db, run.sandboxId);
    } catch (err) { this.d.onError(err, "run sweep"); }
  }

  private settled(campaignId: string): boolean {
    const b = this.d.coordinator.board(campaignId);
    return SETTLED.includes(b.status) && b.lanes.length > 0 && b.lanes.every((l) => l.endedAt);
  }
}
