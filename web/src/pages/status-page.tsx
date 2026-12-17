import type { StatusReport } from "@shared/api";
import { useDocumentTitle } from "../lib/use-document-title";
import { agoText } from "../status/live-line";
import { useStatus, type StatusFailure } from "../status/use-status";
import { PageFrame } from "../ui/page-frame";
import { StaffChip } from "../staff/staff-chip";
import { ErrorBox } from "../ui/states";
import s from "./status-page.module.css";

const usd = (n: number) => `$${n.toFixed(2)}`;

interface Row { term: string; value: string; empty: boolean; time?: string; hint?: string }

const LATENCY_TERM = "Server reply time (median, 24 h)";
const LATENCY_HINT = "From the caller's words reaching Covered to its first reply text; speech and network time not included.";

/** The rows in the order they are drawn: the loading state and the answer share them. */
const TERMS = ["Last real call", "Daily self-check", LATENCY_TERM, "Spend today", "Version"] as const;

function failureHint(f: StatusFailure | null): string {
  switch (f) {
    case "network": return "The server didn't answer. Try again in a moment.";
    case "http": return "The server answered with an error. Try again in a moment.";
    case "shape": case null: return "The server's answer couldn't be read. Try again in a moment.";
    default: { const unreachable: never = f; return unreachable; }
  }
}

function spendText(r: StatusReport): { value: string; empty: boolean } {
  // Plan 2a records no spend: the zeros are not measurements, so no figure is shown (never "$0.00").
  if (!r.spendMetered) return { value: "Not metered yet", empty: true };
  const sp = r.spendToday;
  return { value: `est. ${usd(sp.totalUsd)} (Twilio est. ${usd(sp.twilioUsd)} · model est. ${usd(sp.llmUsd)}) · ${sp.ceilingUsd === null ? "No ceiling set" : usd(sp.ceilingUsd)}`, empty: false };
}

function rows(r: StatusReport, now: Date): Row[] {
  const ago = r.lastRealCallAt ? agoText(r.lastRealCallAt, now) : null;
  const hasLatency = r.latencyP50Ms24h !== null && r.latencyTurns24h > 0;
  const spend = spendText(r);
  return [
    r.lastRealCallAt === null
      ? { term: "Last real call", value: "None yet", empty: true }
      : ago === null
        ? { term: "Last real call", value: "Time not readable", empty: true }
        : { term: "Last real call", value: ago, empty: false, time: r.lastRealCallAt },
    { term: "Daily self-check", value: "Not run yet", empty: true },
    hasLatency
      ? { term: LATENCY_TERM, hint: LATENCY_HINT, value: `${r.latencyP50Ms24h} ms (n=${r.latencyTurns24h} ${r.latencyTurns24h === 1 ? "turn" : "turns"})`, empty: false }
      : { term: LATENCY_TERM, hint: LATENCY_HINT, value: "No real calls in the last 24 h", empty: true },
    { term: "Spend today", ...spend },
    { term: "Version", value: r.version, empty: false },
  ];
}

/** Spec §3.6: public, real values only; an empty value says so instead of looking healthy. */
export function StatusPage({ fetchImpl }: { fetchImpl?: typeof fetch }) {
  useDocumentTitle("Status · Covered");
  const { report, failed, failure, retry } = useStatus(fetchImpl);
  let body;
  if (failed) body = <ErrorBox title="Couldn't load the status" hint={failureHint(failure)} code="status_unavailable" onRetry={retry} />;
  else if (!report) {
    // The loading state is the page's own shape: the same five terms (and the latency hint) with a bar where each value will be,
    // so the answer changes words and nothing below it moves (Lighthouse measured CLS 0.195 with a shorter skeleton).
    body = (
      <>
        <p className="sr-only" role="status" aria-label="Loading status">Loading status</p>
        {/* The page is prerendered in this state; without JavaScript it never asks the server, so it says so instead of loading forever. */}
        <noscript><p className={s.lead}>This page needs JavaScript to read the live status from the server. Turn JavaScript on, then reload.</p></noscript>
        <dl className={s.rows} aria-busy="true">
          {TERMS.map((term) => (
            <div key={term} className={s.row}>
              <dt>{term}</dt>
              <dd data-empty="true">
                <span className={s.pending} data-state="pending" aria-hidden="true" />
                {term === LATENCY_TERM ? <span className={s.hint} data-hint="">{LATENCY_HINT}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      </>
    );
  }
  else {
    body = (
      <dl className={s.rows}>
        {rows(report, new Date()).map((r) => (
          <div key={r.term} className={s.row}>
            <dt>{r.term}</dt>
            <dd className={r.empty ? undefined : "voice-machine"} data-empty={r.empty}>
              {r.time ? <time dateTime={r.time}>{r.value}</time> : r.value}
              {r.hint ? <span className={s.hint} data-hint="">{r.hint}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <PageFrame account={<StaffChip />}>
      <div className={s.page}>
        <h1>Status</h1>
        <p className={s.lead}>What the server knows right now.</p>
        {body}
      </div>
    </PageFrame>
  );
}
