import type { BoardState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import type { RunSource } from "../ui/source-label";
import { TechnicalShell } from "../ui/technical-shell";
import { cleanUntrusted } from "../ui/untrusted-text";
import s from "./panels.module.css";

const OPEN_KEY = "covered.technicalDetailsOpen";

/**
 * Everything an engineer wants and an owner does not (spec §3.1 principle 8, §3.5): closed by default, the only place
 * on the Board with tool names, ids and timings. A simulated run was never timed, so its tool calls say "simulated, not
 * timed", never a millisecond (2a P13). The booking id appears only once the receipt exists. Last on the Board, and it
 * remembers being open for the session (spec §3.5 gallery). The recorded replay is prerendered, and the server cannot read
 * this tab's storage: every first render (server, hydration, client) draws it closed, and the stored state is restored
 * after mount. It is last on the page, below the fold, so opening it then moves nothing in view (CLS 0).
 */
export function TechnicalDetails({ board, campaignId, source, rawEvents = true }: {
  board: BoardState; campaignId: string; source: RunSource;
  /** The "Raw events (JSON)" link. Its route serves the demo sandbox only: a Try it run's Board leaves it out. */
  rawEvents?: boolean;
}) {
  const t = (iso: string) => clockTime(iso, board.tz, { seconds: true });
  return (
    <TechnicalShell storageKey={OPEN_KEY}>
        <dl className={s.facts}>
          <dt>Campaign</dt><dd className="voice-machine">{cleanUntrusted(campaignId, 80)}</dd>
          <dt>Rules version</dt><dd className="voice-machine">{board.rulesVersion ?? "unknown"}</dd>
          <dt>Time zone</dt><dd className="voice-machine">{cleanUntrusted(board.tz, 60)}</dd>
          {board.receipt ? (
            <>
              <dt>Booking</dt>
              <dd className="voice-machine">{`${cleanUntrusted(board.receipt.bookingId, 60)} · ${board.receipt.via} · ${t(board.receipt.bookedAt)}`}</dd>
            </>
          ) : null}
        </dl>
        {board.lanes.map((l) => {
          const name = cleanUntrusted(l.firstName, 40);
          return (
            <div key={l.attemptId} className={s.techLane}>
              <p className="voice-machine">
                {`${name} · ${cleanUntrusted(l.attemptId, 80)} · wave ${l.wave} · rank ${l.rank} · ${l.state} · rang ${t(l.startedAt)}${l.answeredAt ? ` · answered ${t(l.answeredAt)}` : ""}${l.endedAt ? ` · ended ${t(l.endedAt)}` : ""}`}
              </p>
              {l.tools.length > 0 ? (
                <ul className={s.chips} aria-label={`Tool calls on ${name}'s call`}>
                  {l.tools.map((c, i) => (
                    // Index keys: two calls of one tool can share a time.
                    <li key={i} className="voice-machine" data-tool={cleanUntrusted(c.name, 40)} data-ok={c.ok ? "true" : "false"}>
                      {`${cleanUntrusted(c.name, 40)}: ${cleanUntrusted(c.summary, 60)} · ${source === "live" ? `${c.ms} ms` : "simulated, not timed"}${c.ok ? "" : " · failed"}`}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
        {rawEvents ? <p><a href={`/api/campaigns/${encodeURIComponent(campaignId)}/events`}>Raw events (JSON)</a></p> : null}
    </TechnicalShell>
  );
}
