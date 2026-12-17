/**
 * What has really happened, with the build it ran on (design/BRIEF.md, "Real evidence"). These are the only figures on the
 * landing that do not come from the recorded run, so each one carries its date and its commit. Nothing here is simulated;
 * change a line only when a new real run or test count replaces it.
 */
export interface RealCall {
  key: string;
  tag: string;
  date: string;
  build: string;
  title: string;
  line: string;
  figs: readonly { label: string; value: string }[];
  /** The headline figure for "What is real today", and the sentence under it. */
  big: { value: string; note: string };
}

export const REAL_CALLS: readonly RealCall[] = [
  {
    key: "first-call",
    tag: "Real call",
    date: "2026-12-13",
    build: "dba2cc4",
    title: "The first real call",
    line: "Covered rang the owner's own mobile. The owner answered as Minh and said yes.",
    figs: [{ label: "Median reply time", value: "0.65 s" }, { label: "Spend estimate", value: "$0.31" }],
    big: { value: "0.65 s", note: "Median time to reply, over that call's 2 turns; spend estimate $0.31" },
  },
  {
    key: "real-phones",
    tag: "Real phones",
    date: "2026-12-17",
    build: "22e14fd",
    title: "Real phones, end to end",
    line: "The owner's two phones played Lan, in Vietnamese, and Minh. Two bugs found, each fixed with a test.",
    figs: [{ label: "Filled after", value: "40 s" }, { label: "Call-out started", value: "52 s in" }],
    big: { value: "40 s", note: "From the call-out to Minh's yes; the call-out started 52 s into Lan's call" },
  },
];

export interface TestCount { key: string; date: string | null; build: string; title: string; value: string; unit: string }

export const TEST_COUNTS: readonly TestCount[] = [
  { key: "unit", date: "2026-12-17", build: "4c5bf99", title: "Unit and component tests", value: "1,885", unit: "pass" },
  { key: "e2e", date: null, build: "77b3975", title: "End-to-end browser tests, with axe", value: "81", unit: "pass" },
];

/** The repo every test path on the page lives in. */
export const REPO_URL = "https://github.com/duongnq2798/covered";

/** A record's day for readers ("Dec 13, 2026"); the <time> element keeps the ISO date in its datetime. */
export function dayLabel(isoDate: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${isoDate}T00:00:00Z`));
}
