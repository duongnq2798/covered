import type { Db } from "../domain/db.js";
import { ACTIVE_STATUSES_SQL, TERMINAL_STATUSES_SQL } from "../domain/types.js";
import type { CampaignCoordinator } from "./campaign.js";

/**
 * Boot-time recovery (spec §6.7). Every open campaign is rebuilt from its events: timers are re-armed from state
 * (deadlines that passed while the process was down fire at once), waves continue, holds keep their deadline, and
 * a campaign whose start was interrupted is started. Legs of the old process end through late carrier callbacks or,
 * failing that, the per-lane backstop: every attempt not yet ended has one (the ring backstop before an answer, the
 * talk limit after it, also for decided lanes such as the winner, which keep their outcome). A finished campaign with
 * such an attempt only gets its timers re-armed (never restarted or re-decided), so the backstop ends and hangs up
 * that leg and the attempt is not selected again on the next boot. Booking stays safe because every booking is a
 * compare-and-set. One campaign failing to recover is logged and does not stop the others.
 */
export async function recoverCampaigns(i: {
  db: Db;
  coordinator: CampaignCoordinator;
  sandboxId?: string;
  /** Where a campaign that fails to recover is reported (`where` names it). Default: console.error. */
  onError?: (err: unknown, where: string) => void;
}): Promise<{ started: string[]; resumed: string[]; closed: string[] }> {
  const onError = i.onError ?? ((err: unknown, where: string) => console.error(`${where} failed`, err));
  const scope = i.sandboxId ? " AND sandbox_id = ?" : "";
  const args = i.sandboxId ? [i.sandboxId] : [];
  const active = i.db.prepare(`SELECT id, status FROM campaigns WHERE status IN ${ACTIVE_STATUSES_SQL}${scope} ORDER BY created_at, id`).all(...args) as { id: string; status: string }[];
  const started: string[] = [];
  const resumed: string[] = [];
  const closed: string[] = [];
  for (const r of active) {
    try {
      if (r.status === "CREATED" && !i.coordinator.board(r.id).openedAt) {
        // A call-out whose shift is already over is closed, never dialed (I1); one whose shift is under way is started
        // and then escalated without dialing by the coordinator itself.
        if (await i.coordinator.closeStale(r.id)) {
          closed.push(r.id);
          continue;
        }
        await i.coordinator.start(r.id);
        started.push(r.id);
      } else {
        i.coordinator.syncTimers(r.id);
        await i.coordinator.advance(r.id);
        resumed.push(r.id);
      }
    } catch (err) {
      onError(err, `recovery of campaign ${r.id}`);
    }
  }
  const live = i.db.prepare(`SELECT id FROM campaigns c WHERE status IN ${TERMINAL_STATUSES_SQL}${scope} AND EXISTS (SELECT 1 FROM attempts WHERE campaign_id = c.id AND ended_at IS NULL) ORDER BY created_at, id`).all(...args) as { id: string }[];
  for (const r of live) {
    try {
      i.coordinator.syncTimers(r.id);
    } catch (err) {
      onError(err, `recovery of campaign ${r.id}`);
    }
  }
  return { started, resumed, closed };
}
