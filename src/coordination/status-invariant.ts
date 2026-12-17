import type { Db } from "../domain/db.js";
import { foldEvents } from "../shared/board-reducer.js";
import type { EventStore } from "./events.js";

export interface StatusWatch {
  /** One line per commit whose stored status disagreed with the fold. */
  readonly mismatches: string[];
  /** How many (campaign, outermost commit) pairs were checked. */
  checks(): number;
  /** Restores the store's own `commit`. */
  stop(): void;
}

/**
 * Spec §6.2 as an always-on invariant: after every outermost commit, the campaign status stored in the database
 * equals the status the Board reducer folds from that campaign's events. It wraps the store's `commit` (nested
 * commits are checked only when the outermost one returns) and learns which campaigns a commit touched from the
 * events it published, including events another writer inserted and the coordinator adopted.
 * Used by the SIM (and so by the eval runner) and by tests.
 */
export function watchStoredStatus(events: EventStore, db: Db): StatusWatch {
  const mismatches: string[] = [];
  const touched = new Set<string>();
  let checks = 0;
  let depth = 0;
  const unsubscribe = events.subscribe((e) => { touched.add(e.campaignId); });
  const own = events.commit;
  const check = () => {
    for (const campaignId of touched) {
      const row = db.prepare("SELECT status FROM campaigns WHERE id = ?").get(campaignId) as { status: string } | undefined;
      if (!row) continue;
      checks++;
      const stream = events.forCampaign(campaignId);
      const folded = foldEvents(stream).status;
      if (row.status !== folded) {
        mismatches.push(`campaign ${campaignId}: stored ${row.status}, folded ${folded} after ${JSON.stringify(stream.slice(-3).map((e) => e.type))}`);
      }
    }
    touched.clear();
  };
  events.commit = function <T>(this: EventStore, fn: Parameters<EventStore["commit"]>[0]): T {
    depth++;
    try {
      return own.call(events, fn) as T;
    } finally {
      depth--;
      if (depth === 0) check();
    }
  } as EventStore["commit"];
  return {
    mismatches,
    checks: () => checks,
    stop: () => {
      events.commit = own;
      unsubscribe();
    },
  };
}
