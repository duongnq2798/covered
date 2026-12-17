import type { Speaker } from "../../conversation/engine.js";
import type { ConversationEngine } from "../../conversation/engine.js";
import type { FollowupDispatcher } from "../followups.js";

const FILLER_LINE = "One moment.";

/** Where a leg's AMD verdict comes from (a candidate's RelayLane, or the follow-up dispatcher). */
export interface VerdictSource {
  known(): boolean;
  wait(): Promise<"human" | "machine">;
  /** Runs `fn` the moment a person is confirmed (or at once if one already is); never on a machine. */
  onHuman(fn: () => void): void;
}

/**
 * Holds a relay session until AMD says who answered (rulings: Task 13, I2).
 * - Nothing the caller says is processed until then: a voicemail greeting is never a turn and never reaches a tool; a machine
 *   verdict drops it.
 * - The line that names people, the client, the shift or the news (`firstLine`) is spoken only once a person is confirmed
 *   (human, unknown, or no verdict by the fallback), never on a machine, so it can never land on a voicemail.
 * - A person waiting on the verdict is never left in silence: one "One moment." per call (commitment 8).
 */
export function gateOnVerdict(engine: ConversationEngine, speaker: Speaker, v: VerdictSource, o: { firstLine: string | null; fillerAfterMs?: number; fillerLine?: string }): void {
  const run = engine.handleUtterance.bind(engine);
  let filler: NodeJS.Timeout | null = null;
  let fillerUsed = false;
  let firstLineSaid = false;
  const stopFiller = () => { if (filler) clearTimeout(filler); filler = null; };
  // Registered before any utterance can wait, so the first line is spoken before the words held during the wait run.
  if (o.firstLine) {
    const line = o.firstLine;
    v.onHuman(() => { stopFiller(); firstLineSaid = true; engine.speakLine(line); });
  }
  engine.handleUtterance = async (text, opts) => {
    const waited = !v.known();
    const pending = v.wait();
    if (waited && !fillerUsed && !opts?.synthetic) {
      fillerUsed = true;
      filler = setTimeout(() => { filler = null; speaker.say(o.fillerLine ?? FILLER_LINE, true); }, o.fillerAfterMs ?? 1500);
      filler.unref();
      void pending.then(stopFiller);
    }
    if ((await pending) === "machine") return;
    // A silence check queued while AMD listened is answered by the first line itself: no "are you there?" right after it.
    if (waited && opts?.synthetic && firstLineSaid) return;
    await run(text, opts);
  };
  const dispose = engine.dispose.bind(engine);
  engine.dispose = () => { stopFiller(); dispose(); };
}

/** The `bound` hook for a follow-up or scheduler leg: the news (`firstLine`) waits for the dispatcher's AMD verdict. */
export function amdGated(d: { dispatcher: FollowupDispatcher; followupId: number; firstLine: string | null; verdictMs?: number; fillerAfterMs?: number; fillerLine?: string }) {
  return (engine: ConversationEngine, speaker: Speaker): void => {
    gateOnVerdict(engine, speaker, {
      known: () => d.dispatcher.verdictKnown(d.followupId),
      wait: () => d.dispatcher.whenVerdict(d.followupId, d.verdictMs),
      onHuman: (fn) => { void d.dispatcher.whenVerdict(d.followupId, d.verdictMs).then((by) => { if (by === "human") fn(); }); },
    }, { firstLine: d.firstLine, fillerAfterMs: d.fillerAfterMs, fillerLine: d.fillerLine });
  };
}
