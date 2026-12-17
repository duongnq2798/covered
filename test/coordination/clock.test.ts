import { describe, expect, it } from "vitest";
import { createSystemClock, ManualClock, systemClock } from "../../src/coordination/clock.js";

const T0 = new Date("2026-12-10T10:02:00Z");

describe("ManualClock", () => {
  it("fires due timers in time order, reading each timer's own time", async () => {
    const c = new ManualClock(T0);
    const log: string[] = [];
    c.setTimer(new Date(T0.getTime() + 3000), () => { log.push(`b@${c.now().getTime() - T0.getTime()}`); });
    c.setTimer(new Date(T0.getTime() + 1000), () => { log.push(`a@${c.now().getTime() - T0.getTime()}`); });
    const t = c.setTimer(new Date(T0.getTime() + 2000), () => { log.push("cancelled"); });
    t.cancel();
    c.setTimer(new Date(T0.getTime() + 9000), () => { log.push("later"); });
    await c.advance(5000);
    expect(log).toEqual(["a@1000", "b@3000"]);
    expect(c.now().getTime() - T0.getTime()).toBe(5000);
    expect(c.pending()).toBe(1);
  });

  it("fires timers set while advancing, and lets async work settle between timers", async () => {
    const c = new ManualClock(T0);
    const log: string[] = [];
    c.setTimer(new Date(T0.getTime() + 1000), async () => {
      await Promise.resolve();
      log.push("first");
      c.setTimer(new Date(c.now().getTime() + 500), () => { log.push("chained"); });
      void Promise.resolve().then(() => log.push("effect"));
    });
    await c.advance(2000);
    expect(log).toEqual(["first", "effect", "chained"]);
  });

  it("runs a timer set in the past at the current time", async () => {
    const c = new ManualClock(T0);
    let at = 0;
    c.setTimer(new Date(T0.getTime() - 60_000), () => { at = c.now().getTime(); });
    await c.advance(0);
    expect(at).toBe(T0.getTime());
  });
});

/** A stand-in for the host's timer functions: time moves only when told, and due callbacks run in host order. */
function fakeHost(start: number) {
  let t = start;
  let seq = 0;
  const handles: { fn: () => void; at: number; seq: number; cleared: boolean }[] = [];
  return {
    now: () => t,
    setTimeout: (fn: () => void, ms: number) => { const h = { fn, at: t + ms, seq: seq++, cleared: false }; handles.push(h); return h; },
    clearTimeout: (h: unknown) => { if (h) (h as { cleared: boolean }).cleared = true; },
    /** Jumps the wall clock (as after a blocked event loop or a laptop waking up), then runs every due host callback. */
    jump(ms: number) {
      t += ms;
      for (;;) {
        const due = handles.filter((h) => !h.cleared && h.at <= t).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
        if (!due) return;
        due.cleared = true;
        due.fn();
      }
    },
  };
}

describe("systemClock", () => {
  it("fires timers when due and can cancel them (deterministic host)", () => {
    const host = fakeHost(T0.getTime());
    const clock = createSystemClock(host);
    let fired = 0;
    clock.setTimer(new Date(T0.getTime() + 5), () => { fired++; });
    clock.setTimer(new Date(T0.getTime() + 5), () => { fired += 10; }).cancel();
    host.jump(4);
    expect(fired).toBe(0);
    host.jump(1);
    expect(fired).toBe(1);
  });

  it("fires overdue timers in deadline order, ties in the order they were set (same as ManualClock)", () => {
    const host = fakeHost(T0.getTime());
    const clock = createSystemClock(host);
    const log: string[] = [];
    const at = (ms: number, name: string) => clock.setTimer(new Date(T0.getTime() + ms), () => { log.push(name); });
    at(300, "escalate");
    at(100, "ring-backstop-1");
    at(100, "ring-backstop-2");
    at(200, "hold");
    at(5000, "later");
    host.jump(1000); // the process was busy (or asleep) past all four deadlines
    expect(log).toEqual(["ring-backstop-1", "ring-backstop-2", "hold", "escalate"]);
    host.jump(4000);
    expect(log.at(-1)).toBe("later");
  });

  it("timers set in the past fire in deadline order, not in the order they were set", async () => {
    const log: string[] = [];
    const past = (ms: number, name: string) => systemClock.setTimer(new Date(Date.now() - ms), () => { log.push(name); });
    past(100, "due-100ms-ago");
    past(200, "due-200ms-ago");
    // Both are overdue when set; only their order is asserted, so the wait has a wide margin.
    await new Promise((r) => setTimeout(r, 50));
    expect(log).toEqual(["due-200ms-ago", "due-100ms-ago"]);
  });

  it("smoke: real timers fire on the real host", async () => {
    let fired = false;
    systemClock.setTimer(new Date(Date.now() + 5), () => { fired = true; });
    // Real time: a generous margin (the timer is 5 ms) so a slow CI machine does not flake.
    await new Promise((r) => setTimeout(r, 500));
    expect(fired).toBe(true);
  });
});
