import type { ReactNode } from "react";
import { REPO_URL, dayLabel } from "../landing/evidence";
import { useDocumentTitle } from "../lib/use-document-title";
import { PageFrame } from "../ui/page-frame";
import s from "./doc-page.module.css";
import { PRIVACY_SECTIONS, PRIVACY_LEAD, TERMS_SECTIONS, TERMS_LEAD } from "./legal";

/** The pages read like documents: a title, a lead, the date they were last checked against the code, and sections. */
export interface DocSection { id: string; title: string; body: ReactNode }
export type DocName = "docs" | "privacy" | "terms";

/** The day these pages were last read against the shipped code. */
export const DOCS_CHECKED = "2026-12-17";

/** An engineer's word (a setting, a path, a command): exempt from the plain-language scan, set in the mono face. */
export function C({ children }: { children: ReactNode }) {
  return <code data-technical="">{children}</code>;
}

export const DOC_TITLES: Record<DocName, string> = {
  docs: "Docs · Covered",
  privacy: "Privacy · Covered",
  terms: "Terms · Covered",
};

function DocLayout({ title, heading, lead, sections }: { title: string; heading: string; lead: ReactNode; sections: readonly DocSection[] }) {
  useDocumentTitle(title);
  return (
    <PageFrame>
      {/* Title first, then the contents, then the text: on a phone they stack in that order; on a wide screen the contents sit beside. */}
      <article className={`frame ${s.page}`} aria-labelledby="doc-heading">
        <header className={s.head}>
          <h1 id="doc-heading">{heading}</h1>
          <p className={s.lead}>{lead}</p>
          <p className={s.updated}>Last checked against the code on <time dateTime={DOCS_CHECKED}>{dayLabel(DOCS_CHECKED)}</time>.</p>
        </header>
        <nav className={s.toc} aria-label="On this page">
          <h2>On this page</h2>
          <ol>
            {sections.map((x) => <li key={x.id}><a href={`#${x.id}`}>{x.title}</a></li>)}
          </ol>
        </nav>
        <div className={s.body}>
          {sections.map((x) => (
            <section key={x.id} id={x.id} className={s.section} aria-labelledby={`${x.id}-h`}>
              <h2 id={`${x.id}-h`}>{x.title}</h2>
              {x.body}
            </section>
          ))}
        </div>
      </article>
    </PageFrame>
  );
}

/** One row of the limits table: the setting, its default, what it does. */
function Limit({ name, value, children }: { name: string; value: string; children: ReactNode }) {
  // A break may fall after each underscore, never inside a word.
  const parts = name.split("_");
  return <tr><td><C>{parts.map((p, i) => <span key={i}>{i > 0 ? <>_<wbr /></> : null}{p}</span>)}</C></td><td>{value}</td><td>{children}</td></tr>;
}

const DOCS_SECTIONS: readonly DocSection[] = [
  {
    id: "call-out",
    title: "What happens on a call-out",
    body: (
      <ol>
        <li>A caregiver calls the agency's number to say they can't make a shift. Covered answers, says it is an AI scheduling line, and takes the call-out by voice.</li>
        <li>Covered checks who can go: every caregiver against the agency's rules (credentials, the client's language, overtime, quiet hours), ranked by drive time. Anyone who needs a person's OK first is held, not called.</li>
        <li>It calls the best three at the same time. Until Covered knows a person picked up, not a voicemail, it acts on nothing the other end says.</li>
        <li>The first yes books the shift. Only one booking can ever win, even if two people say yes in the same second. Every other call still open hears one closing line, in full, and then ends.</li>
        <li>Covered calls the family to say who is coming, and calls the caregiver who called in sick back to say the shift is covered. When a person has to decide, the scheduler gets one call.</li>
      </ol>
    ),
  },
  {
    id: "on-the-call",
    title: "What Covered says, and never says",
    body: (
      <ul>
        <li>Its first sentence on every call says it is an AI, voicemails included.</li>
        <li>A voicemail gets a short message that names no client, no caregiver and no shift.</li>
        <li>A caregiver hears the client's address only after they are booked.</li>
        <li>Nothing on screen says booked or covered before the record shows it. Every run that is not a real call is labeled "Simulated run".</li>
      </ul>
    ),
  },
  {
    id: "limits",
    title: "Limits that protect the bill",
    body: (
      <>
        <p>These are the server's defaults. An agency running its own copy can change each one in its settings file.</p>
        <table className={s.table}>
          <thead><tr><th scope="col">Setting</th><th scope="col">Default</th><th scope="col">What it does</th></tr></thead>
          <tbody>
            <Limit name="MAX_LIVE_LEGS" value="6">The most calls up at once, across every call-out.</Limit>
            <Limit name="DAILY_SPEND_CEILING_USD" value="$5">Before each round of calls, Covered prices it at one answered minute per call. If that would pass the day's estimate, it does not dial and hands the call-out to the scheduler.</Limit>
            <Limit name="CAMPAIGN_SPEND_CAP_USD" value="$1">The same check, for one call-out.</Limit>
            <Limit name="TRY_RUNS_PER_IP_PER_DAY" value="3">Try it runs one address may start in a day.</Limit>
            <Limit name="TRY_RUN_MAX_MINUTES" value="5 minutes">How long a Try it run can last.</Limit>
            <Limit name="TRY_MESSAGES_PER_RUN" value="20">Messages a visitor may type in one run.</Limit>
            <Limit name="TRY_RUN_LLM_CAP_USD" value="$0.75">Claude spend after which a run stops taking messages.</Limit>
            <Limit name="TRY_PHONE_CALLS_PER_DAY" value="10">Phone-mode runs per day, across everyone, calls in included.</Limit>
          </tbody>
        </table>
        <p>Calls to the family, the caller and the scheduler count toward the estimate but are never blocked by it. The <a href="/status">Status</a> page shows the day's estimated spend against the ceiling.</p>
      </>
    ),
  },
  {
    id: "try-it",
    title: "Try it",
    body: (
      <>
        <p>Try it runs the same agent, the same tools and the same booking as a phone call. No sign-up.</p>
        <ul>
          <li><strong>Text mode</strong> works for anyone: you play Minh, one of the three caregivers Covered calls, and type the answers. Every page of the run says no phone rings. At the end you get a receipt you can share: the steps in order, what was said, and the reply times measured in your run.</li>
          <li><strong>Phone mode</strong>: you call Covered's number from your own phone and play Lan, the caregiver who calls in sick. Covered asks for the access code the team gives out (on the keypad, then #, or said aloud). Then it calls Minh, Rosa and Grace, who follow a script so no other phone rings. Rosa and Minh can each do only part of the shift, so Covered works out who does which hours, books them both and tells you on the same call. It reads you a code that opens your receipt on the Try page, and never calls you back.</li>
          <li>Covered can also call your phone once, as Minh, but not on a US or Canadian number: its Twilio account was registered outside the US, and Twilio refuses its calls to +1 numbers (error 21216). Calls to it are fine.</li>
        </ul>
        <p>See <a href="/privacy">Privacy</a> for what a run keeps.</p>
      </>
    ),
  },
  {
    id: "run-it",
    title: "Run it yourself",
    body: (
      <>
        <p>You need Node 22.19 or later. Without any accounts, everything is simulated: nothing is dialed and Claude is never called.</p>
        <pre data-technical=""><code>{"npm install\nnpm run build && npm start"}</code></pre>
        <p>Then open <C>http://localhost:8080</C>. To use Claude, copy <C>.env.example</C> to <C>.env</C> and set <C>ANTHROPIC_API_KEY</C>. Real phone calls need a Twilio account upgraded past trial and <C>TELEPHONY=twilio</C>; the server refuses to start in that mode when a setting real calls need is missing, and names the setting without printing its value.</p>
        <p>Every step is in the <a href={`${REPO_URL}#readme`}>README on GitHub</a>.</p>
      </>
    ),
  },
  {
    id: "built-with",
    title: "How it is built",
    body: (
      <>
        <ul>
          <li><strong>Voice:</strong> Twilio ConversationRelay turns speech into text and Covered's replies back into a voice. The Twilio Calls API places the outbound calls and tells a person from a voicemail.</li>
          <li><strong>The conversation:</strong> Claude, by Anthropic, with a small set of tools (accept the shift, decline it, offer to come late). The tools, not the model, decide what is booked.</li>
          <li><strong>Server:</strong> one Node.js process with TypeScript, Fastify and SQLite. Its timers, the calls and the record live together, so a restart picks up where it left off.</li>
          <li><strong>Web:</strong> React and Vite, rendered on the server. The Board, the replay and the receipt all read the same record of events, so they cannot disagree.</li>
        </ul>
        <p>Every promise on these pages is held by a named test. The code, the tests and their results are on <a href={REPO_URL}>GitHub</a>, under the MIT license.</p>
      </>
    ),
  },
];

const PAGES: Record<DocName, { heading: string; lead: ReactNode; sections: readonly DocSection[] }> = {
  docs: { heading: "How Covered works", lead: "What happens between a caregiver's sick call and a covered shift, what Covered will and won't say, and how to run it yourself.", sections: DOCS_SECTIONS },
  privacy: { heading: "Privacy", lead: PRIVACY_LEAD, sections: PRIVACY_SECTIONS },
  terms: { heading: "Terms of use", lead: TERMS_LEAD, sections: TERMS_SECTIONS },
};

export function DocPage({ name }: { name: DocName }) {
  const p = PAGES[name];
  return <DocLayout title={DOC_TITLES[name]} heading={p.heading} lead={p.lead} sections={p.sections} />;
}
