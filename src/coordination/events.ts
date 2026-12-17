import { inTransaction, transactionDepth, type Db } from "../domain/db.js";
import { EVENT_TYPES, type CampaignEvent, type EventType, type NewEvent } from "../shared/events.js";

export type EventListener = (e: CampaignEvent) => void;
export type Emit = (e: NewEvent) => CampaignEvent;

type Row = { id: number; sandbox_id: string; campaign_id: string; type: string; payload: string; at: string };
const KNOWN = new Set<string>(EVENT_TYPES);

function toEvent(r: Row): CampaignEvent {
  return { ...(JSON.parse(r.payload) as object), id: r.id, sandboxId: r.sandbox_id, campaignId: r.campaign_id, at: r.at, type: r.type as EventType } as CampaignEvent;
}

/**
 * The campaign event log (spec §6.2). State changes and their events are written in one transaction;
 * listeners (the Board stream, the coordinator's effects) only hear about events that committed.
 */
export class EventStore {
  private readonly listeners = new Set<{ fn: EventListener; campaignId?: string; sandboxId?: string }>();
  private depth = 0;
  private pending: CampaignEvent[] = [];

  constructor(private readonly db: Db, private readonly onListenerError: (err: unknown) => void = (err) => console.error("event listener failed", err)) {}

  /** Runs `fn` in one transaction. Events it emits are published after the outermost commit, in order; none on rollback. */
  commit<T>(fn: (emit: Emit) => T): T {
    // A commit inside someone else's transaction would publish events that may still roll back (spec §2.8).
    if (this.depth === 0 && transactionDepth(this.db) > 0) {
      throw new Error("EventStore.commit was called inside a database transaction; it opens its own and publishes after it commits");
    }
    const outer = this.depth === 0;
    const mark = this.pending.length;
    this.depth++;
    let result: T;
    try {
      result = inTransaction(this.db, () => fn((e) => this.insert(e)));
    } catch (err) {
      this.pending.length = mark;
      throw err;
    } finally {
      this.depth--;
    }
    if (outer) {
      const out = this.pending;
      this.pending = [];
      for (const e of out) this.publish(e);
    }
    return result;
  }

  append(e: NewEvent): CampaignEvent {
    return this.commit((emit) => emit(e));
  }

  /** Every known event of a campaign in id order (older Plan 1 types such as callout.reported are skipped). */
  forCampaign(campaignId: string, afterId = 0): CampaignEvent[] {
    const rows = this.db.prepare("SELECT id, sandbox_id, campaign_id, type, payload, at FROM events WHERE campaign_id = ? AND id > ? ORDER BY id")
      .all(campaignId, afterId) as Row[];
    return rows.filter((r) => KNOWN.has(r.type)).map(toEvent);
  }

  /** One known event by id, or null. */
  byId(id: number): CampaignEvent | null {
    const r = this.db.prepare("SELECT id, sandbox_id, campaign_id, type, payload, at FROM events WHERE id = ?").get(id) as Row | undefined;
    return r && KNOWN.has(r.type) ? toEvent(r) : null;
  }

  /**
   * Inside `commit`: publishes, after the commit, events another writer (Plan 1's Repo) inserted for the campaign
   * after `afterId`, so subscribers hear about them too.
   */
  adoptWritten(campaignId: string, afterId: number): CampaignEvent[] {
    if (this.depth === 0) throw new Error("adoptWritten must run inside commit");
    const found = this.forCampaign(campaignId, afterId).filter((e) => !this.pending.some((p) => p.id === e.id));
    this.pending.push(...found);
    return found;
  }

  subscribe(fn: EventListener, filter: { campaignId?: string; sandboxId?: string } = {}): () => void {
    const entry = { fn, ...filter };
    this.listeners.add(entry);
    return () => { this.listeners.delete(entry); };
  }

  private insert(e: NewEvent): CampaignEvent {
    const { sandboxId, campaignId, at, type, ...payload } = e;
    const r = this.db.prepare("INSERT INTO events (sandbox_id, campaign_id, type, payload, at) VALUES (?, ?, ?, ?, ?)")
      .run(sandboxId, campaignId, type, JSON.stringify(payload), at);
    const event = { ...e, id: Number(r.lastInsertRowid) } as CampaignEvent;
    this.pending.push(event);
    return event;
  }

  private publish(e: CampaignEvent): void {
    for (const l of [...this.listeners]) {
      if (l.campaignId && l.campaignId !== e.campaignId) continue;
      if (l.sandboxId && l.sandboxId !== e.sandboxId) continue;
      try { l.fn(e); } catch (err) { this.onListenerError(err); }
    }
  }
}
