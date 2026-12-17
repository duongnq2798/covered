import type { Clock, Timer } from "../shared/clock.js";

export type { Clock, Timer } from "../shared/clock.js";

const MAX_DELAY = 2_147_483_647;

/** The host's wall clock and timer functions (Node's by default; tests pass a deterministic stand-in). */
export interface TimerHost {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const nodeHost: TimerHost = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/**
 * A wall clock whose timers fire like ManualClock's: every timer due by now, in deadline order, ties in the order they
 * were set. One host timer is armed for the earliest deadline, so timers that are overdue together (set in the past,
 * or after the event loop was blocked or the machine slept) still fire in deadline order, not in the order they were set.
 */
export function createSystemClock(host: TimerHost = nodeHost): Clock {
  interface Entry { at: number; seq: number; fn: () => void | Promise<void>; cancelled: boolean }
  /** Sorted by (at, seq). */
  let queue: Entry[] = [];
  let seq = 0;
  let handle: unknown = null;
  let armedFor: number | null = null;

  const arm = () => {
    queue = queue.filter((e) => !e.cancelled);
    const next = queue[0];
    if (next && armedFor === next.at && handle !== null) return;
    if (handle !== null) host.clearTimeout(handle);
    handle = null;
    armedFor = null;
    if (!next) return;
    armedFor = next.at;
    handle = host.setTimeout(fire, Math.min(Math.max(0, next.at - host.now()), MAX_DELAY));
  };

  const fire = () => {
    handle = null;
    armedFor = null;
    const now = host.now();
    while (queue[0] && queue[0].at <= now) {
      const e = queue.shift()!;
      if (e.cancelled) continue;
      // One timer throwing must not stop the others; the error still surfaces as uncaught.
      try { void e.fn(); } catch (err) { queueMicrotask(() => { throw err; }); }
    }
    arm(); // the next deadline (a host timer that fired early simply re-arms)
  };

  return {
    now: () => new Date(host.now()),
    setTimer(at, fn) {
      const e: Entry = { at: at.getTime(), seq: seq++, fn, cancelled: false };
      let i = queue.length;
      while (i > 0 && queue[i - 1]!.at > e.at) i--;
      queue.splice(i, 0, e);
      arm();
      return { cancel: () => { e.cancelled = true; arm(); } };
    },
  };
}

export const systemClock: Clock = createSystemClock();

/** Lets pending promise chains (effects started by a timer) run before the next timer fires. */
export async function settle(rounds = 5): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise<void>((r) => setImmediate(r));
}

interface Scheduled { at: number; seq: number; fn: () => void | Promise<void>; cancelled: boolean }

/** A clock that only moves when told to. Timers fire in time order; `now()` reads each timer's own time while it runs. */
export class ManualClock implements Clock {
  private t: number;
  private seq = 0;
  private timers: Scheduled[] = [];

  constructor(start: Date) {
    this.t = start.getTime();
  }

  now(): Date {
    return new Date(this.t);
  }

  setTimer(at: Date, fn: () => void | Promise<void>): Timer {
    const s: Scheduled = { at: Math.max(at.getTime(), this.t), seq: this.seq++, fn, cancelled: false };
    this.timers.push(s);
    return { cancel: () => { s.cancelled = true; } };
  }

  /** Timers still waiting to fire. */
  pending(): number {
    return this.timers.filter((s) => !s.cancelled).length;
  }

  /** Moves time forward by `ms`, firing every timer that falls due (including ones set while advancing). */
  async advance(ms: number): Promise<void> {
    await this.advanceTo(new Date(this.t + ms));
  }

  async advanceTo(to: Date): Promise<void> {
    const end = to.getTime();
    await settle();
    for (;;) {
      this.timers = this.timers.filter((s) => !s.cancelled);
      const next = this.timers.filter((s) => s.at <= end).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (!next) break;
      this.timers.splice(this.timers.indexOf(next), 1);
      this.t = Math.max(this.t, next.at);
      await next.fn();
      await settle();
    }
    this.t = Math.max(this.t, end);
  }
}
