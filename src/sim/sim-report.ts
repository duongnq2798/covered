import { localParts } from "../rules/time.js";
import type { SimResult } from "./campaign-sim.js";

const clock = (iso: string, tz: string) => {
  const m = localParts(new Date(iso), tz).minutes;
  const s = new Date(iso).getUTCSeconds();
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

/** Plain-text report of a SIM run: the Board's timeline, then each call's transcript (labelled played by AI). */
export function formatSimRun(r: SimResult, tz: string): string {
  const out: string[] = ["SIMULATED RUN — no real calls were placed; caregivers played by AI.", `Campaign ${r.board.status} — ${r.board.shift?.clientName ?? "?"}, rules v${r.board.rulesVersion ?? "?"}`, ""];
  for (const t of r.board.timeline) out.push(`${clock(t.at, tz)}  ${t.text}`);
  for (const lane of r.board.lanes) {
    const lines = r.transcript.filter((t) => t.attemptId === lane.attemptId);
    out.push("", `— ${lane.firstName} (${lane.state}${lane.playedByAi ? ", played by AI" : ""})`);
    for (const t of lines) out.push(`  ${clock(t.at, tz)} ${t.speaker === "agent" ? "Covered" : lane.firstName}: ${t.text}`);
  }
  if (r.board.receipt) out.push("", `Filled by ${r.board.receipt.firstName} in ${Math.round((r.board.receipt.timeToFillMs ?? 0) / 1000)} s (${r.board.receipt.via}, simulated).`);
  return out.join("\n");
}
