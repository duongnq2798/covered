import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "../lib/format";
import { REPO_URL } from "./evidence";
import s from "./sections.module.css";

/**
 * Section 4: each promise beside the test in the repo that holds it. Every line a person hears is the engine's own
 * (src/conversation/lane-lines.ts and src/coordination), and every test path, name and assertion is copied from the repo
 * as it stands: change one here only with the test it quotes.
 */
interface Promise { key: string; tab: string; said: string; lines: { who: string; text: string; hear?: boolean; code?: string }[]; file: string; name: string; code: string }

export const PROMISES: readonly Promise[] = [
  {
    key: "race", tab: "Two yeses",
    said: "Two yeses can never both win. The booking is a compare-and-set in the database.",
    lines: [
      { who: "Minh", text: "“Yes, I can take it.”", code: "accept_shift won" },
      { who: "Grace", text: "“Yes.”", code: "accept_shift lost" },
      { who: "Grace hears", text: "“Someone else has just taken this shift, so I don't need you for it. Thanks for picking up, bye!”", hear: true },
    ],
    file: "test/domain/booking.test.ts",
    name: "only one booking survives when both connections saw the shift open",
    code: `expect(accept(id, "cg_minh", { d: a }))\n  .toMatchObject({ kind: "won" });\nexpect(accept(id, "cg_grace", { d: b }))\n  .toEqual({ kind: "lost", winnerFirstName: "Minh" });`,
  },
  {
    key: "voicemail", tab: "A voicemail",
    said: "A machine never talks to the AI. Nothing is said about the shift until detection hears a person.",
    lines: [
      { who: "Detection", text: "A machine" },
      { who: "Voicemail gets", text: "“Hi, this is Covered, the AI scheduling line for Northfield Home Care, with a question about a shift. Please call us back.”", hear: true },
      { who: "Left out", text: "The client, the time, the address" },
    ],
    file: "test/relay/voices.test.ts",
    name: "leaves a voicemail with no client, time or address",
    code: `expect(voicemailLine("Northfield Home Care")).toBe(\n  "Hi, this is Covered, the AI scheduling line for " +\n  "Northfield Home Care, with a question about a shift. " +\n  "Please call us back.");`,
  },
  {
    key: "spend", tab: "Over budget",
    said: "The bill is bounded: a daily spend ceiling, and at most 6 phone legs for one call-out.",
    lines: [
      { who: "Next wave", text: "Not dialed: it would pass the day's ceiling." },
      { who: "Board", text: "Passed to the scheduler", code: "spend_ceiling" },
      { who: "Lan hears", text: "“I can't place any more calls today, so I've passed this to Dana.”", hear: true },
    ],
    file: "test/coordination/spend-gate.test.ts",
    name: "escalates instead of dialing a wave the budget refuses, and tells the caller plainly",
    code: `expect(b.escalation?.reason).toBe("spend_ceiling");\nexpect(b.lanes).toEqual([]);\nexpect(h.dialer.dialed).toEqual([]);`,
  },
  {
    key: "data", tab: "Before the data",
    said: "Nothing says covered before the log does. The Board, the replay and the receipt read one log through one function.",
    lines: [
      { who: "Log", text: "A yes while the shift is held for someone else" },
      { who: "Board says", text: "“Told Ivan someone else just said yes, so Ivan isn't needed for now.”", hear: true },
      { who: "Never says", text: "Taken, or covered" },
    ],
    file: "test/shared/board-reducer.test.ts",
    name: "while the shift is only held, the rail says someone else said yes, never that it is taken",
    code: `const text = foldEvents(s.events).timeline.at(-1)!.text;\nexpect(text).not.toMatch(/taken|took/);`,
  },
];

/** The three promises with no switcher panel, and the test file that holds each. */
export const MORE_PROMISES = [
  { promise: "Says it is an AI, first", file: "test/relay/voices.test.ts" },
  { promise: "The address only after the booking", file: "test/eval/contracts.test.ts" },
  { promise: "A suggested rule waits for you", file: "test/domain/proposals-repo.test.ts" },
] as const;

const fileUrl = (file: string) => `${REPO_URL}/blob/main/${file}`;

/**
 * A tab list (WAI-ARIA tabs, automatic activation): arrows, Home and End move between promises. The server's HTML has
 * every promise open one under another and no tabs, so the page reads whole without JavaScript; the tabs arrive with it.
 */
export function PromiseTests() {
  const id = useId();
  const [at, setAt] = useState(0);
  const [tabbed, setTabbed] = useState(false);
  useEffect(() => setTabbed(true), []);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const go = (i: number) => {
    const n = (i + PROMISES.length) % PROMISES.length;
    setAt(n);
    tabs.current[n]?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowDown") go(at + 1);
    else if (k === "ArrowLeft" || k === "ArrowUp") go(at - 1);
    else if (k === "Home") go(0);
    else if (k === "End") go(PROMISES.length - 1);
    else return;
    e.preventDefault();
  };
  return (
    <div className={s.switch}>
      <div className={s.keys} role="tablist" aria-label="What can go wrong on a call" onKeyDown={onKey} hidden={!tabbed}>
        {PROMISES.map((p, i) => (
          <button key={p.key} type="button" role="tab" id={`${id}-t-${p.key}`} aria-controls={`${id}-p-${p.key}`}
            aria-selected={i === at} tabIndex={i === at ? 0 : -1} ref={(el) => { tabs.current[i] = el; }}
            className={s.key} onClick={() => setAt(i)}>
            {p.tab}
          </button>
        ))}
      </div>
      {PROMISES.map((p, i) => (
        <div key={p.key} className={s.panel} id={`${id}-p-${p.key}`} {...(tabbed ? { role: "tabpanel", "aria-labelledby": `${id}-t-${p.key}`, hidden: i !== at, tabIndex: 0 } : { role: "group", "aria-label": p.tab })}>
          <div className={s.panelCall}>
            <p className={s.said}>{p.said}</p>
            <dl className={s.lines}>
              {p.lines.map((l) => (
                <div key={l.who} data-hear={l.hear ? "" : undefined}>
                  <dt>{l.who}</dt>
                  <dd><span className={cx(l.hear && "voice-human")}>{l.text}</span>{l.code ? <> <code data-technical="">{l.code}</code></> : null}</dd>
                </div>
              ))}
            </dl>
          </div>
          <figure className={s.code}>
            <figcaption>
              <a className={s.codeFile} href={fileUrl(p.file)}>{p.file}</a>
              <span className={s.codeName}>{p.name}</span>
            </figcaption>
            <pre data-technical=""><code>{p.code}</code></pre>
          </figure>
        </div>
      ))}
    </div>
  );
}
