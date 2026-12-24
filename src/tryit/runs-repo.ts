import { SANDBOX_TABLE_DELETES } from "../../db/seed.js";
import { inTransaction, type Db } from "../domain/db.js";

export type RunEndReason = "finished" | "time_limit" | "spend_cap" | "dropped";
/** call_in: the judge called the agency number as Lan (2026-12-18); its receipt opens with the code said on the call, and no write key is in use. */
export type RunMode = "text" | "phone" | "call_in";
export interface RunRow {
  id: string; sandboxId: string; campaignId: string; writeKeyHash: string; ipHash: string;
  createdAt: string; expiresAt: string; mode: RunMode; phoneHash: string | null; endedAt: string | null; endReason: RunEndReason | null;
  /** The carrier refused to place this phone run's call: its error code (e.g. twilio_21216). */
  dialError: string | null;
  /** Six digits said at the end of a call-in run, which open its receipt on /try; null for every other run. */
  receiptCode: string | null;
}

interface Raw { id: string; sandbox_id: string; campaign_id: string; write_key_hash: string; ip_hash: string; created_at: string; expires_at: string; mode: RunMode; phone_hash: string | null; ended_at: string | null; end_reason: RunEndReason | null; dial_error?: string | null; receipt_code?: string | null }
const toRow = (r: Raw): RunRow => ({
  id: r.id, sandboxId: r.sandbox_id, campaignId: r.campaign_id, writeKeyHash: r.write_key_hash, ipHash: r.ip_hash,
  createdAt: r.created_at, expiresAt: r.expires_at, mode: r.mode, phoneHash: r.phone_hash, endedAt: r.ended_at, endReason: r.end_reason, dialError: r.dial_error ?? null, receiptCode: r.receipt_code ?? null,
});

/** The `runs` table (Try it). One row per judge run; its sandbox holds everything else. */
export class RunsRepo {
  constructor(private readonly db: Db) {}

  insert(r: Omit<RunRow, "endedAt" | "endReason" | "mode" | "phoneHash" | "dialError" | "receiptCode"> & { mode?: RunMode; phoneHash?: string | null; receiptCode?: string | null }): void {
    this.db.prepare(`INSERT INTO runs (id, sandbox_id, campaign_id, write_key_hash, ip_hash, created_at, expires_at, mode, phone_hash, receipt_code)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(r.id, r.sandboxId, r.campaignId, r.writeKeyHash, r.ipHash, r.createdAt, r.expiresAt, r.mode ?? "text", r.phoneHash ?? null, r.receiptCode ?? null);
  }

  find(id: string): RunRow | null {
    const r = this.db.prepare("SELECT * FROM runs WHERE id = ?").get(id) as Raw | undefined;
    return r ? toRow(r) : null;
  }

  findBySandbox(sandboxId: string): RunRow | null {
    const r = this.db.prepare("SELECT * FROM runs WHERE sandbox_id = ?").get(sandboxId) as Raw | undefined;
    return r ? toRow(r) : null;
  }

  findByReceiptCode(code: string): RunRow | null {
    const r = this.db.prepare("SELECT * FROM runs WHERE receipt_code = ?").get(code) as Raw | undefined;
    return r ? toRow(r) : null;
  }

  /** The first end stands; false when the run had already ended. */
  end(id: string, reason: RunEndReason, at: Date): boolean {
    return Number(this.db.prepare("UPDATE runs SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL").run(at.toISOString(), reason, id).changes) === 1;
  }

  live(): RunRow[] {
    return (this.db.prepare("SELECT * FROM runs WHERE ended_at IS NULL").all() as unknown as Raw[]).map(toRow);
  }

  expired(now: Date): RunRow[] {
    return (this.db.prepare("SELECT * FROM runs WHERE expires_at <= ?").all(now.toISOString()) as unknown as Raw[]).map(toRow);
  }

  /** Runs this IP hash started at or after `since` (the per-IP limit passes the last midnight UTC, ruling R24). */
  countForIpSince(ipHash: string, since: Date): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM runs WHERE ip_hash = ? AND created_at >= ?").get(ipHash, since.toISOString()) as { n: number }).n;
  }

  /** Phone runs (Covered called the number, or the number called in) for this number hash since `since`. */
  countPhoneSince(phoneHash: string, since: Date): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM runs WHERE mode IN ('phone','call_in') AND phone_hash = ? AND created_at >= ?").get(phoneHash, since.toISOString()) as { n: number }).n;
  }

  /** A phone or call-in run on this number hash that has not ended yet. */
  hasLivePhone(phoneHash: string): boolean {
    return this.db.prepare("SELECT 1 FROM runs WHERE mode IN ('phone','call_in') AND phone_hash = ? AND ended_at IS NULL LIMIT 1").get(phoneHash) !== undefined;
  }

  /** Phone and call-in runs since `since`, across everyone (TRY_PHONE_CALLS_PER_DAY). */
  countPhoneRunsSince(since: Date): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM runs WHERE mode IN ('phone','call_in') AND created_at >= ?").get(since.toISOString()) as { n: number }).n;
  }

  /** A call-in run's campaign, known once the judge has reported the call-out (empty until then). Only a run without one. */
  bindCampaign(id: string, campaignId: string): boolean {
    return Number(this.db.prepare("UPDATE runs SET campaign_id = ? WHERE id = ? AND campaign_id = ''").run(campaignId, id).changes) === 1;
  }

  /** The carrier refused a phone run's call: kept on the run (the code only), so its page can say why. */
  noteDialError(attemptId: string, error: string): void {
    this.db.prepare("UPDATE runs SET dial_error = ? WHERE mode = 'phone' AND campaign_id = (SELECT campaign_id FROM attempts WHERE id = ?)").run(error, attemptId);
  }

  /** Everything a judge sandbox has spent (Twilio and Claude, every day): a call-in run's spend before and after its campaign. */
  sandboxSpend(sandboxId: string): number {
    const r = this.db.prepare("SELECT COALESCE(SUM(twilio_est + llm_est), 0) AS usd FROM spend WHERE sandbox_id = ?").get(sandboxId) as { usd: number };
    return Number(r.usd);
  }

  recordCodeRefusal(ipHash: string, at: Date): void {
    this.db.prepare("INSERT INTO tryit_phone_refusals (ip_hash, at) VALUES (?, ?)").run(ipHash, at.toISOString());
  }

  countCodeRefusalsSince(ipHash: string, since: Date): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM tryit_phone_refusals WHERE ip_hash = ? AND at >= ?").get(ipHash, since.toISOString()) as { n: number }).n;
  }

  purgeCodeRefusalsBefore(before: Date): void {
    this.db.prepare("DELETE FROM tryit_phone_refusals WHERE at < ?").run(before.toISOString());
  }

  /** Minh's attempt in a phone run: the one leg of a judge sandbox that goes to the carrier (spec §3.2). Ended runs too. */
  isPhoneLeg(attemptId: string): boolean {
    return this.db.prepare(`SELECT 1 FROM attempts a JOIN runs r ON r.campaign_id = a.campaign_id
      WHERE a.id = ? AND r.mode = 'phone' AND substr(a.caregiver_id, -7) = 'cg_minh'`).get(attemptId) !== undefined;
  }
}

/**
 * Rows a judge run can leave that the demo reseed list does not cover. They go first, while the calls and staff they hang
 * off still exist. The run's `spend` rows are not in this list: purgeSandbox folds them into that day's `_unattributed`
 * row and then deletes them, so the day's total (which the daily ceiling reads) stays whole and nothing keeps the run's id.
 */
const PURGE_EXTRA_DELETES = [
  "DELETE FROM twilio_events WHERE call_sid IN (SELECT call_sid FROM calls WHERE sandbox_id = ? AND call_sid IS NOT NULL)",
  "DELETE FROM followups WHERE sandbox_id = ?",
  "DELETE FROM campaign_spend WHERE sandbox_id = ?",
  "DELETE FROM staff_invites WHERE sandbox_id = ?",
  "DELETE FROM staff_sessions WHERE sandbox_id = ?",
  "DELETE FROM passkeys WHERE sandbox_id = ?",
  "DELETE FROM staff WHERE sandbox_id = ?",
];

/** Deletes a judge sandbox and everything in it (expiry, spec §3.6). Never any other kind. */
export function purgeSandbox(db: Db, sandboxId: string): void {
  const kind = (db.prepare("SELECT kind FROM sandboxes WHERE id = ?").get(sandboxId) as { kind: string } | undefined)?.kind;
  if (kind !== "judge") throw new Error(`refusing to purge sandbox ${sandboxId}: only judge sandboxes are purged`);
  inTransaction(db, () => {
    for (const sql of PURGE_EXTRA_DELETES) db.prepare(sql).run(sandboxId);
    db.prepare(`INSERT INTO spend (sandbox_id, day, twilio_est, llm_est)
      SELECT '_unattributed', day, twilio_est, llm_est FROM spend WHERE sandbox_id = ?
      ON CONFLICT (sandbox_id, day) DO UPDATE SET twilio_est = twilio_est + excluded.twilio_est, llm_est = llm_est + excluded.llm_est`).run(sandboxId);
    db.prepare("DELETE FROM spend WHERE sandbox_id = ?").run(sandboxId);
    for (const sql of SANDBOX_TABLE_DELETES) db.prepare(sql).run(sandboxId);
    db.prepare("DELETE FROM runs WHERE sandbox_id = ?").run(sandboxId);
  });
}
