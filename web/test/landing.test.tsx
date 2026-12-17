import { foldEvents } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import type { RecordedRun } from "@shared/recorded-run";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { voicemailLine, wrapUpLine } from "../../src/conversation/lane-lines";
import { lines as coordinatorLines } from "../../src/coordination/lines";
import { callPath, firstWaveSize } from "../src/landing/call-path";
import { REAL_CALLS, REPO_URL, TEST_COUNTS } from "../src/landing/evidence";
import { MORE_PROMISES, PROMISES } from "../src/landing/promise-tests";
import { LandingSections } from "../src/landing/sections";
import { demoRun } from "../src/runs/demo-run";
import { PRIVACY_FACT } from "../src/ui/site-footer";
import { SOURCE_LABEL } from "../src/ui/source-label";
import { SUGGESTION_STATUS } from "../src/words/vocabulary";

const NBSP = String.fromCharCode(0xa0);
const ROOT = join(__dirname, "..", "..");
const board = foldEvents(demoRun.events);

/** The same run with some events rewritten: the copy has to follow the data, not the words in the source. */
function altered(change: (events: CampaignEvent[]) => CampaignEvent[], over: Partial<RecordedRun> = {}): RecordedRun {
  return { ...demoRun, ...over, events: change(structuredClone(demoRun.events)) };
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe("callPath", () => {
  it("lights only the steps this run has evidence for, and says a simulated run was not timed", () => {
    const steps = callPath(demoRun);
    expect(steps.map((s) => s.name)).toEqual(["TwiML", "ConversationRelay", "Claude stream", "accept_shift", "calls.create ×3", "AMD", "Booking"]);
    const lit = steps.filter((s) => s.lit);
    expect(lit.map((s) => s.key)).toEqual(["tool", "booking"]);
    expect(lit[0]!.lit).toEqual({ at: `5:02:18${NBSP}a.m.`, detail: "accept_shift: won · simulated, not timed" });
    expect(lit[1]!.lit).toEqual({ at: `5:02:18${NBSP}a.m.`, detail: board.receipt!.bookingId });
    for (const s of steps.filter((x) => !x.lit)) expect(s.unlitReason).toBe("Not in a simulated run");
    expect(JSON.stringify(steps)).not.toMatch(/\bms\b/);
  });

  it("shows a measured time only for a run that was timed, and never invents a step", () => {
    const live = altered((events) => events.map((e) => (e.type === "attempt.tool" && e.name === "accept_shift" ? { ...e, ms: 412 } : e)), { source: "live" });
    const steps = callPath(live);
    expect(steps.find((s) => s.key === "tool")!.lit!.detail).toBe("accept_shift: won · 412 ms");
    expect(steps.find((s) => s.key === "twiml")!.unlitReason).toBe("No event recorded");
    const bare = altered((events) => events.filter((e) => e.type !== "attempt.tool" && e.type !== "shift.filled"));
    expect(callPath(bare).filter((s) => s.lit)).toHaveLength(0);
    expect(callPath(bare).find((s) => s.key === "tool")!.unlitReason).toBe("No event recorded");
  });
});

const unbooked = altered((events) => events.filter((e) => e.type !== "shift.filled" && e.type !== "callout.update" && e.type !== "followup.planned"));
const section = (id: string) => document.getElementById(id)!;
/** The Limits list in "What is real today": the ul right under its heading. */
const limits = () => within(section("evidence")).getByRole("heading", { level: 3, name: "Limits" }).nextElementSibling as HTMLElement;
/** Our own words, without the run's text (every piece of run text is a <bdi>). */
const ours = (root: Element) => {
  const c = root.cloneNode(true) as Element;
  c.querySelectorAll("bdi").forEach((n) => n.remove());
  return c.textContent!;
};

describe("LandingSections: the receipt redesign", () => {
  it("runs in the design's order, and has the targets the header and the proof line link to", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const top = [...container.querySelectorAll(":scope > section")];
    expect(top.map((s) => s.id)).toEqual(["calls", "rules", "hear", "tests", "built", "evidence", "faq", "try"]);
    for (const s of top) {
      expect(s.getAttribute("aria-labelledby"), s.id).toBe(`${s.id}-h`);
      expect(s.querySelector(`h2#${s.id}-h`), s.id).not.toBeNull();
    }
    expect(container.querySelectorAll("h1")).toHaveLength(0); // the hero has the page's one h1
  });

  it("1: takes the count in its heading from the run's first wave, and plays the run in the Board's frame", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    expect(section("calls").querySelector("#calls-h")!.textContent).toBe("1. Three phones ring at once.");
    expect(section("calls").querySelector("[data-frame]")).not.toBeNull();
    expect(within(section("calls")).getByRole("slider")).toBeTruthy();
    rerender(<LandingSections run={altered((events) => events.filter((e) => !(e.type === "attempt.dialing" && e.attemptId === "att_3")))} />);
    expect(section("calls").querySelector("#calls-h")!.textContent).toBe("1. Two phones ring at once.");
    expect(section("calls").textContent).toContain("The best two, together, chosen by your rules.");
    rerender(<LandingSections run={altered((events) => events.filter((e) => !(e.type === "attempt.dialing" && e.attemptId !== "att_1")))} />);
    expect(section("calls").querySelector("#calls-h")!.textContent).toBe("1. The best person's phone rings first.");
  });

  it("1: keeps every other section when the run cannot be drawn", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { container } = render(<LandingSections run={{ ...demoRun, tz: "Not/A_Zone" }} />);
      expect(within(section("calls")).getByText("The run can't be drawn")).toBeTruthy();
      expect(section("calls").querySelector("[role='alert']")).not.toBeNull();
      expect(section("calls").querySelector("[data-frame]")).toBeNull();
      expect(container.querySelectorAll(":scope > section")).toHaveLength(8);
      expect(within(section("try")).getByRole("link", { name: "See a morning, start to finish" })).toBeTruthy();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("2: ranks the people called first from the run, says how many more are behind them, and who needs your OK", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("rules");
    expect(within(s).getByText("Who to call for Mrs. Alvarez, and why")).toBeTruthy();
    const first = within(s).getByRole("table", { name: "Called first" });
    const wave = board.lanes.filter((l) => l.wave === 1).sort((a, b) => a.rank - b.rank);
    const rows = within(first).getAllByRole("row").slice(1);
    expect(rows.slice(0, wave.length).map((r) => r.querySelector("th")!.textContent)).toEqual(wave.map((l) => l.firstName));
    expect(rows.slice(0, wave.length).map((r) => r.querySelector("td")!.textContent)).toEqual(wave.map((l) => String(l.rank)));
    expect(rows[0]!.textContent).toContain("Worked with Mrs. Alvarez 6×");
    const behind = board.candidates.length - wave.length;
    expect(rows.at(-1)!.textContent).toBe(`${wave.length + 1}–${wave.length + behind}${behind} moreRanked behind them, called in later waves if needed`);
    const hold = within(s).getByRole("table", { name: "Needs your OK first" });
    expect(within(hold).getAllByRole("row").slice(1).map((r) => r.querySelector("th")!.textContent)).toEqual(board.needsApproval.map((p) => p.firstName));
    expect(within(hold).getByText("Held").closest("td")!.querySelector("svg[data-glyph='hold']")).not.toBeNull();
    expect(within(s).getByRole("table", { name: `Not called, and why (${board.excluded.length})` })).toBeTruthy();
    expect(within(hold).getByText("Tuan").closest("tr")!.textContent).toBe(`TuanWould reach 42${NBSP}hoursHeld`);
  });

  it("2: never drops a person not called, and follows the run's counts", () => {
    const more = altered((events) => events.map((e) => (e.type === "campaign.ranked"
      ? { ...e, excluded: [...e.excluded, ...e.excluded.map((x, i) => ({ ...x, caregiverId: `${x.caregiverId}_b${i}`, firstName: `${x.firstName}${i}` }))] }
      : e)));
    const { rerender } = render(<LandingSections run={more} />);
    const out = screen.getByRole("table", { name: "Not called, and why (16)" });
    expect(within(out).getAllByRole("row").slice(1)).toHaveLength(16);
    for (const row of within(out).getAllByRole("row").slice(1)) expect(row.querySelector("code")!.textContent).toMatch(/^[a-z_]+$/);
    rerender(<LandingSections run={altered((events) => events.map((e) => (e.type === "campaign.ranked" ? { ...e, excluded: [] } : e)))} />);
    expect(screen.getByText("Nobody was ruled out in this run.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: /^Not called/ })).toBeNull();
  });

  it("2: says what is true about the suggested rule, in the Board's own sentence: nothing here turns it on (review I3)", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("rules");
    expect(s.textContent).not.toMatch(/until you confirm/);
    expect(within(s).getByText(/^Suggested after Rosa's call\./).textContent).toBe(`Suggested after Rosa's call. ${SUGGESTION_STATUS}`);
    // A rule's times and dates are spelled like every other time on the page; the raw sentence never shows.
    expect(s.textContent!.replaceAll(NBSP, " ")).toContain("Don't offer Rosa shifts 6:00 a.m.–12:00 p.m. until March 1, 2027.");
    expect(s.textContent).not.toContain(board.proposals[0]!.sentence);
  });

  it("3: shows the winner's call in order, flags the AI disclosure and the address after the yes, and names who hears what", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("hear");
    const call = within(s).getByRole("article", { name: "On a call with Minh" });
    const turns = demoRun.events.flatMap((e) => (e.type === "attempt.turn" && e.attemptId === board.receipt!.attemptId ? [e] : []));
    const items = within(call).getAllByRole("listitem");
    expect(items).toHaveLength(turns.length);
    items.forEach((li, i) => {
      expect(li.getAttribute("data-speaker")).toBe(turns[i]!.speaker);
      expect(li.querySelector("bdi")!.textContent!.replaceAll(NBSP, " ")).toBe(turns[i]!.text);
    });
    // People speak in the human voice; Covered in the product voice.
    for (const li of items) expect(!!li.querySelector("bdi.voice-human")).toBe(li.getAttribute("data-speaker") === "person");
    const ai = items.filter((li) => li.textContent!.includes("Says it’s an AI"));
    expect(ai).toEqual([items[0]]);
    expect(items[0]!.textContent).toMatch(/Covered, the AI scheduling line/);
    const address = items.filter((li) => li.textContent!.includes("Address after the yes"));
    expect(address).toHaveLength(1);
    expect(address[0]!.textContent).toContain(board.shift!.street!);
    const yes = items.findIndex((li) => li.getAttribute("data-speaker") === "person");
    expect(items.indexOf(address[0]!)).toBeGreaterThan(yes);
    const hears = within(s).getByRole("heading", { level: 3, name: "Who hears what" }).nextElementSibling!;
    const whos = [...hears.querySelectorAll("li")].map((li) => li.firstElementChild!.textContent);
    expect(whos).toEqual(["Sofia, the family", "Lan, who called in sick", "Grace's voicemail", "Rosa"]);
    expect(hears.textContent!.replaceAll(NBSP, " ")).toContain(board.followups.find((f) => f.kind === "family")!.line);
    expect(hears.textContent!.replaceAll(NBSP, " ")).toContain(board.followups.find((f) => f.kind === "callback")!.line);
    // Lan's reason stays with the agency: the family's line never says why.
    expect(board.followups.find((f) => f.kind === "family")!.line).not.toMatch(/\b(?:sick|fever|ill)\b/i);
  });

  it("3: with nothing booked, nobody is told anything", () => {
    render(<LandingSections run={unbooked} />);
    const hears = within(section("hear")).getByRole("heading", { level: 3, name: "Who hears what" }).nextElementSibling!;
    expect(hears.textContent).not.toMatch(/the family|who called in sick/);
  });

  it("3: dates the real-phones aside and names its build, from evidence.ts, beside the simulated call", () => {
    render(<LandingSections run={demoRun} />);
    const phones = REAL_CALLS.find((c) => c.key === "real-phones")!;
    const aside = within(section("hear")).getByRole("complementary");
    expect(aside.querySelector("time")!.getAttribute("datetime")).toBe(phones.date);
    expect(aside.querySelector("code")!.textContent).toBe(phones.build);
    expect(aside.textContent).toContain(phones.tag);
    expect(aside.textContent).toContain(`${phones.big.note}. Build ${phones.build}.`);
    expect(aside.querySelector("[lang='vi']")).not.toBeNull();
  });

  it("4: switches between the promises as WAI-ARIA tabs, one panel at a time", () => {
    render(<LandingSections run={demoRun} />);
    const tabs = within(screen.getByRole("tablist", { name: "What can go wrong on a call" })).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(PROMISES.map((p) => p.tab));
    const shown = () => [...section("tests").querySelectorAll("[role='tabpanel']")].filter((p) => !p.hasAttribute("hidden"));
    expect(shown()).toHaveLength(1);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(shown()[0]!.getAttribute("aria-labelledby")).toBe(tabs[0]!.id);
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]!.getAttribute("tabindex")).toBe("0");
    expect(tabs[0]!.getAttribute("tabindex")).toBe("-1");
    fireEvent.keyDown(tabs[1]!, { key: "End" });
    expect(shown()[0]!.getAttribute("aria-labelledby")).toBe(tabs.at(-1)!.id);
    fireEvent.keyDown(tabs.at(-1)!, { key: "ArrowRight" });
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(tabs[2]!);
    expect(shown()).toHaveLength(1);
    expect(shown()[0]!.textContent).toContain(PROMISES[2]!.file);
  });

  it("4: quotes only tests that exist: every path is in the repo and holds the quoted test name and assertions", () => {
    const flat = (s: string) => s.replace(/"\s*\+\s*"/g, "").replace(/\s+/g, "");
    for (const p of PROMISES) {
      const file = join(ROOT, p.file);
      expect(existsSync(file), p.file).toBe(true);
      const text = readFileSync(file, "utf8");
      expect(text, `${p.file}: ${p.name}`).toContain(`"${p.name}"`);
      for (const statement of p.code.split(/;\n/)) expect(flat(text), `${p.file}: ${statement}`).toContain(flat(statement));
    }
    for (const m of MORE_PROMISES) expect(existsSync(join(ROOT, m.file)), m.file).toBe(true);
    render(<LandingSections run={demoRun} />);
    const links = [...section("tests").querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([...PROMISES, ...MORE_PROMISES].map((p) => `${REPO_URL}/blob/main/${p.file}`));
  });

  it("4: says what each person hears in the engine's own words", () => {
    const said = (key: string, who: string) => PROMISES.find((p) => p.key === key)!.lines.find((l) => l.who === who)!.text;
    expect(said("race", "Grace hears")).toBe(`“${wrapUpLine({ firstName: "Grace", agency: "Northfield Home Care", spoke: true, reason: "filled" })}”`);
    expect(said("voicemail", "Voicemail gets")).toBe(`“${voicemailLine("Northfield Home Care")}”`);
    expect(said("spend", "Lan hears")).toBe(`“${coordinatorLines.spendCeiling("Dana")}”`);
  });

  it("5: names its tools with their own marks, served from this site and drawn as decoration", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const stack = within(section("built")).getByRole("list", { name: "Built with" });
    expect(within(stack).getAllByRole("listitem").map((li) => li.textContent)).toEqual(
      ["Twilio", "Claude", "Node.js, Fastify", "TypeScript", "SQLite", "React 19, Vite", "Google speech", "Deepgram"],
    );
    const imgs = [...container.querySelectorAll("img")];
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      expect(section("built").contains(img), img.getAttribute("src") ?? "").toBe(true);
      expect(img.getAttribute("alt")).toBe(""); // the tool's name is the text beside it
      expect(Number(img.getAttribute("width"))).toBeGreaterThan(0);
      expect(Number(img.getAttribute("height"))).toBeGreaterThan(0);
      expect(img.getAttribute("src")).not.toMatch(/^(?:https?:)?\/\//);
    }
    for (const img of stack.querySelectorAll("img")) expect(img.getAttribute("loading")).toBe("lazy");
    expect(container.querySelectorAll("picture")).toHaveLength(0);
  });

  it("evidence: every real figure carries its date and its build, from evidence.ts", () => {
    render(<LandingSections run={demoRun} />);
    const rows = [...section("evidence").querySelectorAll("ol > li")];
    expect(rows).toHaveLength(REAL_CALLS.length + TEST_COUNTS.length);
    REAL_CALLS.forEach((c, i) => {
      expect(rows[i]!.querySelector("time")!.getAttribute("datetime")).toBe(c.date);
      expect(rows[i]!.querySelector("code")!.textContent).toBe(c.build);
      expect(rows[i]!.querySelector("h3")!.textContent).toBe(c.title);
      expect(rows[i]!.querySelector("b")!.textContent).toBe(c.big.value);
      expect(rows[i]!.textContent).toContain(c.big.note);
    });
    TEST_COUNTS.forEach((t, j) => {
      const row = rows[REAL_CALLS.length + j]!;
      expect(row.querySelector("time")?.getAttribute("datetime") ?? null).toBe(t.date);
      expect(row.querySelector("code")!.textContent).toBe(t.build);
      expect(row.textContent).toContain(`${t.value}${t.unit}`);
    });
  });

  it("evidence: keeps the limits, the cookie fact in the footer's exact words (ruling M7), and its links", () => {
    render(<LandingSections run={demoRun} />);
    const list = limits();
    expect(list.textContent).toContain("A hackathon entry on one server, with no customers yet.");
    expect(list.textContent).toContain(PRIVACY_FACT);
    expect(list.textContent).toContain("Every name, time and quote in sections 1 to 3 comes from the engine's event log, exported by a script, never typed by hand.");
    const links = list.nextElementSibling as HTMLElement;
    expect(within(links).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["The recorded run", "/campaigns/cmp_demo_run/replay"], ["Service status", "/status"], ["Code on GitHub", REPO_URL],
    ]);
  });

  // Ruling D14: the limits list follows the run's source and never contradicts itself, for either source.
  it.each([["sim"], ["live"]] as const)("words a %s run as what it is, everywhere, and never the other", (source) => {
    const { container } = render(<LandingSections run={altered((events) => events, { source, label: source === "sim" ? demoRun.label : "Recorded run" })} />);
    const list = limits().textContent!;
    const saysSim = list.includes("The run on this page is simulated: the caregivers are scripted AI personas and no phone rang.");
    const saysReal = list.includes("The run on this page is a recording of real calls.");
    expect([saysSim, saysReal]).toEqual([source === "sim", source === "live"]);
    const labels = [...container.querySelectorAll("[data-source]")];
    expect(labels.length).toBeGreaterThanOrEqual(5);
    for (const l of labels) {
      expect(l.getAttribute("data-source")).toBe(source);
      expect(l.textContent).toBe(SOURCE_LABEL[source]);
    }
    expect(within(section("calls")).getByText(source === "sim" ? "This run" : "This recording")).toBeTruthy();
    if (source === "live") {
      // "Nothing in this list is simulated" speaks of the real calls, not of this run.
      const rest = container.cloneNode(true) as Element;
      rest.querySelector("#evidence-h")!.nextElementSibling!.remove();
      expect(rest.textContent).not.toMatch(/simulated|no phone rang|scripted/i);
    } else {
      expect(container.textContent).not.toMatch(/recording of real calls|Real calls/);
    }
  });

  it("answers the first questions honestly: no customers, and the AI says so first", () => {
    render(<LandingSections run={demoRun} />);
    const qa = [...section("faq").querySelectorAll("details")];
    expect(qa.length).toBeGreaterThanOrEqual(5);
    for (const d of qa) expect(d.hasAttribute("open")).toBe(false);
    const answer = (q: string) => qa.find((d) => d.querySelector("summary")!.textContent === q)!.querySelector("p")!.textContent!;
    expect(answer("Which agencies use Covered today?")).toMatch(/^None yet\. .*no customers\. .* are example data\.$/);
    expect(answer("Does Covered say it is an AI?")).toBe("Yes, first, on every call it makes, before it names anyone or anything.");
    expect(answer("Can I read the code?")).toContain("MIT");
  });

  it("promises the AI disclosure the engine actually speaks: every opening line names the AI scheduling line", () => {
    render(<LandingSections run={demoRun} />);
    expect(section("hear").querySelector("p")!.textContent).toMatch(/^Covered says it is an AI before anything else\./);
    const src = (f: string) => readFileSync(join(ROOT, "src", f), "utf8");
    const openings = [
      ...src("conversation/lane-lines.ts").matchAll(/`Hi[^`]*`/g),
      ...src("conversation/context.ts").matchAll(/`Hi[^`]*`/g),
      ...src("llm/prompts/followup.ts").matchAll(/`Hi[^`]*`/g),
      ...src("llm/prompts/scheduler.ts").matchAll(/`Hi[^`]*`/g),
    ].map((m) => m[0]);
    expect(openings.length).toBeGreaterThanOrEqual(6);
    for (const line of openings) expect(line, line).toMatch(/Covered, .*AI scheduling line/);
    expect(src("eval/contracts.ts")).toContain("The first sentence discloses that Covered is an AI");
  });

  it("ends on taking the call yourself: the opening the winner heard, from the run", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("try");
    const take = within(s).getByRole("link", { name: "Take the call yourself" });
    expect(take.getAttribute("href")).toBe("/try");
    expect(within(s).queryByText("Opens once Covered has a public phone number.")).toBeNull();
    expect(within(s).getByRole("link", { name: "See a morning, start to finish" }).getAttribute("href")).toBe("/campaigns/cmp_demo_run/replay");
    const fig = within(s).getByRole("figure", { name: "What Minh heard first in the recorded run" });
    const turns = demoRun.events.flatMap((e) => (e.type === "attempt.turn" && e.attemptId === board.receipt!.attemptId ? [e] : []));
    const opening = turns.slice(0, turns.findIndex((t) => t.speaker === "person")).filter((t) => t.speaker === "agent");
    expect([...fig.querySelectorAll("li bdi")].map((b) => b.textContent!.replaceAll(NBSP, " "))).toEqual(opening.map((t) => t.text));
    expect(fig.textContent).toContain("You are Minh");
  });

  it("says who it is for without logos, ratings, testimonials or badges anywhere", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    expect(container.querySelectorAll("blockquote, [data-rating]")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/★|\brating|testimonial|trusted by|as seen|award/i);
  });

  it("names people from the run and guesses no pronoun", () => {
    const renamed = altered((events) => events.map((e) => (e.type === "campaign.created" ? { ...e, callout: { ...e.callout, firstName: "Quang" } } : e)));
    const { container } = render(<LandingSections run={renamed} />);
    expect(section("hear").textContent).toContain("Quang's reason stays with the agency");
    expect(section("hear").textContent).toContain("Quang, who called in sick");
    expect(ours(container)).not.toMatch(/\b(?:she|her|hers|he|him|his)\b/i);
  });

  // The landing claims no live call unless one exists: the word "live" is not in its own sections.
  it("claims no live call: 'live' appears nowhere in the sections", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    expect(container.textContent!.match(/\blive\b/gi)).toBeNull();
  });

  it("keeps times whole: a number never parts from its a.m. or p.m.", () => {
    render(<LandingSections run={demoRun} />);
    const out = screen.getByRole("table", { name: /^Not called, and why/ });
    expect(out.textContent).toContain(`8:00${NBSP}a.m.–12:00${NBSP}p.m.`);
    const hears = within(section("hear")).getByRole("heading", { level: 3, name: "Who hears what" }).nextElementSibling!;
    expect(hears.textContent).toContain(`8${NBSP}a.m.`);
    for (const el of [out, hears, screen.getByRole("table", { name: "Needs your OK first" })]) {
      expect(el.textContent).not.toMatch(/\d(?::\d\d)? [ap]\.m\./); // never a plain space between a time and its a.m./p.m.
    }
  });

  it("spells every time for people: no 24-hour clock, and no ISO date outside a <time datetime>", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const copy = container.cloneNode(true) as HTMLElement;
    // A dated record reads "Dec 13, 2026": <time datetime="2026-12-13">Dec 13, 2026</time>.
    const stamps = [...copy.querySelectorAll("time")].filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.getAttribute("datetime") ?? ""));
    expect(stamps).toHaveLength(REAL_CALLS.length + TEST_COUNTS.filter((t) => t.date).length + 1); // + the real-phones aside
    stamps.forEach((t) => expect(t.textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/));
    copy.querySelectorAll("pre, code").forEach((n) => n.remove());
    expect(copy.textContent).not.toMatch(/(?<![\d:])\b(?:0\d|1[3-9]|2[0-3]):[0-5]\d\b|\b\d{4}-\d{2}-\d{2}\b/);
  });
});

describe("firstWaveSize", () => {
  it("is the one source for the step name and the headline", () => {
    expect(firstWaveSize(demoRun)).toBe(3);
    expect(firstWaveSize(altered((events) => events.filter((e) => !(e.type === "attempt.dialing" && e.attemptId === "att_3"))))).toBe(2);
  });
});

describe("landing styles", () => {
  const css = readFileSync(join(__dirname, "..", "src", "landing", "sections.module.css"), "utf8");
  it("holds no raw colour, animates nothing it should not, and has no horizontal overflow rule it needs", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    expect(css).not.toMatch(/transition\s*:\s*all|transition-property\s*:\s*all/);
  });
});
