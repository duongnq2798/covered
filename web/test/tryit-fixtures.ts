import type { BoardState } from "@shared/board-reducer";
import type { ScriptStep } from "../../src/llm/script";
import { tryRig } from "../../test/tryit/rig";

/**
 * The /try/:runId Board fixtures, taken from the engine itself: each one is the coordinator's folded Board at a named
 * moment of a real Try it run (the Task 5 rig: the real coordinator, the judge's candidate session over a text socket,
 * the scripted LLM, the fake phone and a manual clock). Nothing here writes a Board by hand.
 * `npx tsx web/scripts/write-tryit-fixtures.ts` freezes them as web/test/fixtures/tryit-*.json; tryit-fixtures.test.ts
 * checks the frozen files still equal a fresh run, so they cannot drift from the engine.
 */
export const MOMENTS = ["ringing", "offered", "partial", "won", "declined", "missed", "dropped", "restarted"] as const;
export type Moment = (typeof MOMENTS)[number];

const chat = (): ScriptStep[] => Array.from({ length: 20 }, () => ({ text: ["Okay."] }));
const PARTIAL_REPLY = "Thanks, I'll pass that on in case nobody can do the whole shift.";
const BOOKED_REPLY = "You're booked. See you there.";
const DECLINED_REPLY = "No problem, thanks for letting me know.";

async function until(what: string, ok: () => boolean, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`fixture run: timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** A run up to the moment named; returns its Board. */
async function boardAt(moment: Moment): Promise<{ board: BoardState; runId: string }> {
  const steps: ScriptStep[] = [];
  const r = tryRig({}, { steps });
  const res = await r.runs.create("203.0.113.7");
  if (!res.ok) throw new Error(`fixture run refused: ${res.reason}`);
  const run = r.runsRepo.find(res.runId)!;
  const board = () => r.coord.board(run.campaignId);
  const minh = () => board().lanes.find((l) => l.firstName === "Minh")!;
  const quiet = async () => { await r.coord.idle(); await r.clock.advance(0); await r.coord.idle(); };
  const sh = board().shift!;

  // The judge's side of the conversation, scripted by moment. ScriptLlm reads this array when Minh's engine starts (on Answer).
  if (moment === "won") steps.push({ toolCalls: [{ id: "t1", name: "accept_shift", input: {} }] }, { text: [BOOKED_REPLY] });
  if (moment === "declined") steps.push({ toolCalls: [{ id: "t1", name: "decline_shift", input: { reason: "I can't make it today", availability_change: null } }] }, { text: [DECLINED_REPLY] });
  if (moment === "partial") {
    // "I can only come at 9": from an hour after the shift starts to its end, inside the shift's hours.
    const start = new Date(Date.parse(sh.startAt) + 3_600_000).toISOString();
    steps.push({ toolCalls: [{ id: "t1", name: "offer_partial", input: { start, end: new Date(sh.endAt).toISOString() } }] }, { text: [PARTIAL_REPLY] });
  }
  steps.push(...chat());

  await quiet(); // the phones start ringing
  try {
    if (moment === "ringing") return { board: board(), runId: res.runId };
    if (moment === "missed") {
      // Nobody answers Minh: the ring times out (25 s, the seeded wave policy) and Covered moves on.
      for (let i = 0; i < 40 && minh().state !== "no_answer"; i++) {
        await r.clock.advance(1000);
        await r.coord.idle();
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      if (minh().state !== "no_answer") throw new Error("fixture run: Minh's ring never timed out");
      await quiet();
      return { board: board(), runId: res.runId };
    }

    await r.answerMinh(run);
    await until("Covered's offer", () => minh().turns.some((t) => t.speaker === "agent"));
    await quiet();
    if (moment === "offered") return { board: board(), runId: res.runId };
    if (moment === "restarted") {
      // The server restarted mid-call: the run ends "dropped" as live.ts dropRunsFromBeforeStart ends it (its campaign is
      // taken back and Minh's call is hung up), so Minh's lane ends without failing.
      await r.runs.end(res.runId, "dropped");
      await quiet(); // the phone ends a hung-up leg on the clock (at +0 ms)
      await until("Minh's call to end", () => minh().endedAt !== null);
      return { board: board(), runId: res.runId };
    }
    if (moment === "dropped") {
      // The leg fails mid-call, as the phone reports it: the coordinator's own ended callback with "failed".
      await r.judgeDialer.deliver(minh().attemptId, { kind: "ended", result: "failed" });
      await until("the dropped lane", () => minh().state === "failed");
      await quiet();
      return { board: board(), runId: res.runId };
    }
    const said = { won: "Yes, I can take it", declined: "No, sorry", partial: "I can only come at 9" }[moment];
    const reply = { won: BOOKED_REPLY, declined: DECLINED_REPLY, partial: PARTIAL_REPLY }[moment];
    const ok = r.runs.say(run, said);
    if (!ok.ok) throw new Error(`fixture run: say refused (${ok.reason})`);
    await until(`Covered's reply after "${said}"`, () => minh().turns.some((t) => t.speaker === "agent" && t.text === reply));
    await quiet();
    return { board: board(), runId: res.runId };
  } finally {
    await r.judgeLanes.hangUp(minh().attemptId); // no text session outlives the run
    r.runs.stop();
  }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const FIXED_RUN = "FixtureRun000000000000";

/**
 * What changes from one run of the same moment to the next, made fixed so a fresh run can be compared with the file:
 * the random run id (and the id prefix it gives the run's people and shifts), the random UUIDs in attempt, campaign,
 * booking and offer ids, and the tool chips' wall-clock milliseconds. Every other byte is the engine's.
 */
export function normalize(board: BoardState, runId: string): BoardState {
  let json = JSON.stringify(board).split(runId).join(FIXED_RUN).split(`${runId.slice(0, 8)}_`).join(`${FIXED_RUN.slice(0, 8)}_`);
  const seen = new Map<string, string>();
  json = json.replace(UUID, (u) => {
    if (!seen.has(u)) seen.set(u, `00000000-0000-4000-8000-${String(seen.size + 1).padStart(12, "0")}`);
    return seen.get(u)!;
  });
  const out = JSON.parse(json) as BoardState;
  for (const lane of out.lanes) for (const t of lane.tools) t.ms = 0;
  return out;
}

export async function tryitBoard(moment: Moment): Promise<BoardState> {
  const { board, runId } = await boardAt(moment);
  return normalize(board, runId);
}
