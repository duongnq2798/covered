import { foldEvents } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import type { RecordedRun } from "@shared/recorded-run";
import { render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { callPath, firstWaveSize } from "../src/landing/call-path";
import { LandingSections } from "../src/landing/sections";
import { clockTime } from "../src/lib/format";
import { demoRun } from "../src/runs/demo-run";
import { PRIVACY_FACT } from "../src/ui/site-footer";
import { plainLanguageViolations } from "../src/words/plain-language";
import { SUGGESTION_STATUS } from "../src/words/vocabulary";

const NBSP = String.fromCharCode(0xa0);
const board = foldEvents(demoRun.events);
const at = (iso: string) => clockTime(iso, demoRun.tz, { seconds: true });

/** The same run with some events rewritten: the copy has to follow the data, not the words in the source. */
function altered(change: (events: CampaignEvent[]) => CampaignEvent[], over: Partial<RecordedRun> = {}): RecordedRun {
  return { ...demoRun, ...over, events: change(structuredClone(demoRun.events)) };
}
/** Everything from the booking on moves `ms` later: the fill takes longer, nothing else changes. */
const slowFill = (ms: number) => altered((events) => events.map((e) => (e.id >= 25 ? { ...e, at: new Date(Date.parse(e.at) + ms).toISOString() } : e)));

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

describe("LandingSections: the §3.4 loop", () => {
  it("runs in the spec's order, with the four stops linked from the intro", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    expect([...container.querySelectorAll("section")].map((s) => s.id)).toEqual(
      ["morning", "how-it-works", "hears", "chooses", "calls", "books", "proof", "why-covered", "built-for", "limits", "start"],
    );
    expect(screen.getByRole("heading", { level: 2, name: "Taking the message is the easy part. Covered does the rest." })).toBeTruthy();
    const stops = within(screen.getByRole("list", { name: "What Covered does" })).getAllByRole("link");
    expect(stops.map((a) => a.getAttribute("href"))).toEqual(["#hears", "#chooses", "#calls", "#books"]);
    expect(within(stops[0]!.closest("li")!).getByText("Most phone lines stop here.")).toBeTruthy();
    for (const n of ["01 Hears", "02 Chooses", "03 Calls", "04 Books and tells"]) expect(screen.getByText(n, { selector: ".eyebrow" })).toBeTruthy();
  });

  // Review round 1, ruling 5: spec §3.4 item 1 is one line with four numbered stops; the quotes live in the stops themselves.
  it("keeps the intro to one line of four stops: no vignettes, no quotes", () => {
    render(<LandingSections run={demoRun} />);
    const intro = section("how-it-works");
    const stops = within(screen.getByRole("list", { name: "What Covered does" })).getAllByRole("listitem");
    expect(stops).toHaveLength(4);
    expect(intro.querySelectorAll("figure, q, [data-vignette], [data-chip]")).toHaveLength(0);
  });

  // Polish round, item 1: a compact strip, each step a number, a title and one plain line; no step carries a pill.
  it("gives every stop one plain line, taken from its own section's heading, and no pills", () => {
    render(<LandingSections run={demoRun} />);
    const stops = within(screen.getByRole("list", { name: "What Covered does" })).getAllByRole("listitem");
    const lines = stops.map((li) => li.querySelectorAll("p"));
    for (const ps of lines) expect(ps).toHaveLength(1);
    expect(lines.map((ps) => ps[0]!.textContent)).toEqual(["Most phone lines stop here.", "It checks everyone against your rules.", "It calls three people at once.", "The first yes is booked."]);
    for (const [i, id] of [[1, "chooses"], [2, "calls"], [3, "books"]] as const) {
      expect(section(id).querySelector("h2")!.textContent).toContain(lines[i]![0]!.textContent);
    }
    const css = readFileSync(join(__dirname, "..", "src", "landing", "sections.module.css"), "utf8");
    expect(css).not.toMatch(/\.marker\s*\{/);
  });

  it("says Lan's reply at most once below the hero (the hero says it too)", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const reply = board.callerHears!.text;
    expect(container.textContent!.split(reply).length - 1).toBeLessThanOrEqual(1);
    // Numbers are joined to their units with no-break spaces (L5), so compare with plain ones.
    expect(container.textContent!.replaceAll(" ", " ").split(board.followups.find((f) => f.kind === "family")!.line).length - 1).toBe(1);
  });

  it("opens with the morning: a photo and cards drawn from the run, labelled as an illustration", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    const m = section("morning");
    expect(within(m).getByText("At 5:02 a.m.", { selector: ".eyebrow" })).toBeTruthy();
    expect(within(m).getByRole("heading", { level: 2, name: "One call, and the morning is handled." })).toBeTruthy();
    const cards = within(m).getByRole("list", { name: "This run, card by card" });
    const items = within(cards).getAllByRole("listitem").filter((li) => li.parentElement === cards);
    expect(items).toHaveLength(3);
    expect(items[0]!.textContent).toContain("Lan can't make it");
    expect(items[0]!.textContent).toContain("Mrs. Alvarez");
    expect(items[1]!.textContent).toContain("Called three people at once");
    for (const name of ["Minh", "Grace", "Rosa"]) expect(items[1]!.textContent).toContain(name);
    expect(items[2]!.textContent).toContain(`Covered in 18${NBSP}seconds`);
    expect(items[2]!.textContent).toContain("Sofia will hear who is coming.");
    expect(m.querySelector("figcaption")!.textContent).toBe("Photo: an illustration from Pexels, not someone in this run. The cards come from the simulated run below: no phone rang.");
    rerender(<LandingSections run={unbooked} />);
    expect(within(section("morning")).getByRole("list", { name: "This run, card by card" }).children).toHaveLength(2);
    expect(section("morning").textContent).not.toMatch(/Covered in|will hear/);
  });

  it("01 shows only what the run recorded (ruling B20), not the end of the story", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("hears");
    expect(s.textContent).toContain("Called in sick");
    expect(s.textContent).toContain(`5:02${NBSP}a.m.`);
    expect(s.textContent).not.toContain(board.callerHears!.text); // Lan's reply comes after the booking: 04 tells it
    expect(s.querySelector(".voice-human")).toBeNull(); // the run holds no words Lan said
  });

  it("02 lists the people chosen, every person not called as a sentence, and who needs your OK", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("chooses");
    expect(within(s).getByRole("heading", { name: "Why these people" })).toBeTruthy();
    expect(within(s).getByText("worked with Mrs. Alvarez 6×", { exact: false })).toBeTruthy();
    const notCalled = within(s).getByRole("list", { name: "Not called under your rules" });
    expect(within(notCalled).getAllByRole("listitem")).toHaveLength(board.excluded.length);
    expect(within(s).getByRole("heading", { name: `Not called (${board.excluded.length})` })).toBeTruthy();
    expect(within(s).getByText("Tuan: would reach 42 hours")).toBeTruthy();
    // Polish round, item 2: a rule's times and dates are spelled like every other time on the page.
    expect(s.textContent!.replaceAll("\u00A0", " ")).toContain("Don't offer Rosa shifts 6:00 a.m.–12:00 p.m. until March 1, 2027."); // run text is cleaned: no-break spaces become spaces
    expect(s.textContent).not.toContain(board.proposals[0]!.sentence);
  });

  it("02 says what is true about the suggested rule, in the Board's own sentence: nothing here turns it on (review I3)", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("chooses");
    expect(s.textContent).not.toMatch(/until you confirm/);
    const p = within(s).getByText(/^Suggested after Rosa's call\./);
    expect(p.textContent!.replaceAll("\u00A0", " ")).toBe(`Suggested after Rosa's call. ${SUGGESTION_STATUS} Don't offer Rosa shifts 6:00 a.m.–12:00 p.m. until March 1, 2027.`);
  });

  it("02 never drops a person and follows the run's counts", () => {
    const more = altered((events) => events.map((e) => (e.type === "campaign.ranked"
      ? { ...e, excluded: [...e.excluded, ...e.excluded.map((x, i) => ({ ...x, caregiverId: `${x.caregiverId}_b${i}`, firstName: `${x.firstName}${i}` }))] }
      : e)));
    const { rerender } = render(<LandingSections run={more} />);
    expect(within(screen.getByRole("list", { name: "Not called under your rules" })).getAllByRole("listitem")).toHaveLength(16);
    rerender(<LandingSections run={altered((events) => events.map((e) => (e.type === "campaign.ranked" ? { ...e, excluded: [] } : e)))} />);
    expect(screen.getByText("Nobody was ruled out in this run.")).toBeTruthy();
  });

  it("03 shows each call's words in order and the winner's call; 'Covered' only with the booking", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    const calls = within(section("calls")).getByRole("list", { name: "The calls in this run" });
    expect(within(calls).getAllByRole("listitem", { name: /'s call$/ })).toHaveLength(3);
    expect(within(section("calls")).getByRole("heading", { name: "What Minh heard and said" })).toBeTruthy();
    rerender(<LandingSections run={unbooked} />);
    const minh = within(section("calls")).getByRole("listitem", { name: "Minh's call" });
    expect(minh.textContent).toContain("Said yes");
    expect(minh.textContent).not.toMatch(/Covered\b/);
  });

  // Review round 1, ruling 3: the quote on a call is the person's decisive line (C2), not their last words.
  it("03 quotes each person's decisive line in their own voice, never a goodbye said after it", () => {
    const bye = altered((events) => [...events, {
      ...events.find((e) => e.type === "attempt.turn" && e.speaker === "person" && e.attemptId === "att_1")!,
      id: events.length + 1, at: "2026-12-10T10:02:29.000Z", text: "Thanks, bye!",
    } as CampaignEvent]);
    const { rerender } = render(<LandingSections run={demoRun} />);
    const said = () => within(section("calls")).getByRole("listitem", { name: "Minh's call" }).querySelector("q .voice-human")?.textContent;
    expect(said()).toBe("Yes, I can take it.");
    expect(within(section("calls")).getByRole("listitem", { name: "Rosa's call" }).querySelector("q .voice-human")!.textContent).toBe("Sorry, I can't. I can't do mornings now.");
    expect(within(section("calls")).getByRole("listitem", { name: "Grace's call" }).querySelector("q")).toBeNull(); // a voicemail: nobody spoke
    rerender(<LandingSections run={bye} />);
    expect(said()).toBe("Yes, I can take it.");
  });

  it("04 books and says who will hear back, as planned, never as done (ruling B21)", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    const tells = within(section("books")).getByRole("list", { name: "Who hears back" });
    expect(within(tells).getAllByRole("heading").map((h) => h.textContent)).toEqual(["The family", "The others", "Lan"]);
    expect(tells.textContent).toContain("Covered will tell Sofia:");
    expect(tells.textContent).toContain("Covered will call Lan back:");
    expect(tells.textContent).toContain("Grace: Left a message");
    const ours = tells.cloneNode(true) as HTMLElement; // our words only: the run's planned lines are <bdi>s
    ours.querySelectorAll("bdi").forEach((n) => n.remove());
    expect(ours.textContent).not.toMatch(/\b(?:told|thanked|called back)\b/i);
    // Review round 1, ruling 7: no receipt card, no roster strip: the hero's end frame already shows the booking.
    expect(section("books").querySelector("[data-roster-state], [role='img']")).toBeNull();
    expect(section("books").textContent).not.toContain("Minh is covering Mrs. Alvarez8");
    rerender(<LandingSections run={unbooked} />);
    expect(within(section("books")).getByText("Nothing was booked in this run.")).toBeTruthy();
    expect(section("books").textContent).not.toContain("Covered will");
  });

  it("puts the one big number on the dark band, from the receipt, and follows the data", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    expect(section("proof").classList.contains("ember")).toBe(true);
    expect(section("limits").classList.contains("ember")).toBe(true);
    expect(document.querySelectorAll(".ember")).toHaveLength(2);
    expect(section("proof").querySelector("[data-proof]")!.textContent).toBe("Covered in 18 seconds");
    // A simulated duration never stands unlabelled (2a), and no fact repeats another (review round 1, ruling 7).
    expect(section("proof").textContent).toContain("On the simulated run's clock");
    expect([...section("proof").querySelectorAll("ul > li")].map((li) => li.textContent)).toEqual(["3 people called", "25 people checked against your rules"]);
    rerender(<LandingSections run={slowFill(42_000)} />);
    expect(section("proof").querySelector("[data-proof]")!.textContent).toBe("Covered in 1 minute");
    rerender(<LandingSections run={unbooked} />);
    expect(section("proof").querySelector("[data-proof]")).toBeNull();
    // With no booking, no duration appears anywhere outside the disclosures: nothing is typed by hand.
    const rest = document.body.cloneNode(true) as HTMLElement;
    rest.querySelectorAll("[data-engineers]").forEach((n) => n.remove());
    expect(rest.textContent).not.toMatch(/\b\d+\s(?:seconds?|minutes?)\b/i);
  });

  it("compares fairly: a real table, Covered's column marked, every Covered cell proved by the run", () => {
    render(<LandingSections run={demoRun} />);
    const table = within(section("why-covered")).getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["What has to happen", "Answering service", "Scheduling software", "Covered"]);
    const ours = table.querySelectorAll("td[data-ours]");
    expect(ours).toHaveLength(5);
    const have = new Set(demoRun.events.map((e) => e.type));
    for (const td of ours) expect(have.has(td.getAttribute("data-proof") as never)).toBe(true);
    // Spec §3.5 gallery: Covered's column is raised and filled, not just tinted.
    const css = readFileSync(join(__dirname, "..", "src", "landing", "sections.module.css"), "utf8");
    expect(css).toMatch(/\.compare \[data-ours\]\s*\{[^}]*background:\s*var\(--sunrise\)/);
    expect(css).toMatch(/\.compare thead \[data-ours\]\s*\{[^}]*box-shadow:\s*0 calc\(-1 \* var\(--space-3\)\)/);
    expect(css).not.toMatch(/\.compare\s*\{[^}]*overflow:\s*hidden/);
    // On phones each cell's column name is drawn, not read twice: the generated label has empty alt text (review Minor 2).
    expect(css).toMatch(/td::before\s*\{[^}]*content:\s*attr\(data-label\)\s*\/\s*""/);
  });

  // Review round 1, ruling 1: the table says what Covered is built to do; in a simulated run no ✓ stands without saying so.
  it.each([["sim"], ["live"]] as const)("captions the comparison from the run's source (%s), so a tick never claims a call this run did not make", (source) => {
    render(<LandingSections run={altered((events) => events, { source })} />);
    const table = within(section("why-covered")).getByRole("table");
    const caption = table.querySelector("caption")!;
    expect(caption.classList.contains("sr-only")).toBe(false);
    expect(caption.textContent).toContain("What Covered is built to do.");
    expect(caption.textContent).toMatch(/A typical setup\. Tools vary\./i);
    const ticks = table.querySelectorAll("td[data-ours] svg[data-glyph='check']");
    expect(ticks.length).toBeGreaterThan(0);
    if (source === "sim") expect(caption.textContent).toContain("The run on this page is simulated: no phone rang.");
    else {
      expect(caption.textContent).toContain("The run on this page is a recording of real calls.");
      expect(caption.textContent).not.toMatch(/simulated|no phone rang/);
    }
    expect(section("why-covered").textContent).not.toContain("this run holds"); // the ticks are what the engine is built to do
  });

  // Review round 1, ruling 2: the other columns describe a typical setup, never in absolutes.
  it("describes the other kinds of tool without absolutes", () => {
    render(<LandingSections run={demoRun} />);
    const cells = [...section("why-covered").querySelectorAll("td:not([data-ours])")].map((td) => td.textContent!);
    expect(cells.length).toBe(10);
    for (const cell of cells) expect(cell, cell).toMatch(/^(?:Usually|Often)\b|in many setups/);
    expect(section("why-covered").textContent).not.toMatch(/Not part of the job|\bnever\b(?! twice)|\balways\b/i);
  });

  it("says who it is built for, with no logos, ratings, testimonials or badges anywhere", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    expect(within(section("built-for")).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Agency owners", "Schedulers", "Caregivers", "Families"]);
    expect(container.querySelectorAll("blockquote, [data-rating]")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/★|\brating|testimonial|trusted by|as seen|award/i);
  });

  // Owner ruling 2026-12-12: photos are allowed, as illustrations only. Each sits in a figure that says so, and no photo
  // is a logo, a quote or a face put beside a claim.
  it("shows photos only as labelled illustrations, sized and lazy, from this site", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const imgs = [...container.querySelectorAll("img")];
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      const fig = img.closest("figure[data-illustration]");
      expect(fig, img.getAttribute("src") ?? "").not.toBeNull();
      expect(fig!.querySelector("figcaption")!.textContent).toMatch(/illustration/i);
      expect(img.getAttribute("alt")!.length).toBeGreaterThan(10);
      expect(Number(img.getAttribute("width"))).toBeGreaterThan(0);
      expect(Number(img.getAttribute("height"))).toBeGreaterThan(0);
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("src")).not.toMatch(/^https?:/);
    }
    expect(container.querySelectorAll("picture")).toHaveLength(0);
  });

  it("the built-for photos name a role, never a person, and say none of them use Covered", () => {
    render(<LandingSections run={demoRun} />);
    const mosaic = within(section("built-for")).getByRole("figure");
    expect(within(mosaic).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Caregiver", "Client", "Scheduler", "Caregiver", "Family", "A visit"]);
    expect(mosaic.querySelector("figcaption")!.textContent).toBe("Photos from Pexels, for illustration. None of these people use Covered.");
  });

  it("keeps the limits: what Covered won't do, how Twilio powers it, and what this page is", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("limits");
    expect(s.textContent).toContain("It never books anyone your rules exclude. You can step in at any point.");
    // Spec §3.5 gallery: an equal-row list with ✕ marks in ink, never red (red means "needs you").
    const wont = within(s).getByRole("list", { name: "What Covered won't do" });
    expect(within(wont).getAllByRole("listitem")).toHaveLength(3);
    expect(wont.querySelectorAll("li > [class*='cross'] svg[data-glyph='cross']")).toHaveLength(3); // a CSS-module class: hashed in tests
    const css = readFileSync(join(__dirname, "..", "src", "landing", "sections.module.css"), "utf8");
    expect(css).toMatch(/\.wont\s*\{[^}]*grid-auto-rows:\s*1fr/);
    expect(css).toMatch(/\.cross\s*\{[^}]*color:\s*var\(--ink\)/);
    expect(css).not.toMatch(/\.(?:wont|cross)[^{]*\{[^}]*var\(--alert/);
    expect(within(s).getByRole("heading", { name: "How Twilio powers it" })).toBeTruthy();
    expect(s.textContent).toContain("Calls three people at once");
    const limits = within(s).getByRole("list", { name: "Limits" });
    expect(limits.textContent).toContain("no phone rang");
    expect(limits.textContent).toContain("No run on this site was recorded from real calls: the one run here is simulated.");
    expect(limits.textContent!.match(/simulated/g)).toHaveLength(1); // said once, not three times (review Minor 8)
    // With a server the call can be taken (Try it, text mode), so the sentence no longer lists it.
    expect(limits.textContent).toContain("Not on this site yet: a recorded run of real calls, the rules page, the morning report and call logs.");
    expect(limits.textContent).not.toContain("taking the call yourself");
    const take = within(section("start")).getByRole("link", { name: "Take the call yourself" });
    expect(take.getAttribute("href")).toBe("/try");
    expect(within(section("start")).queryByText("Opens once Covered has a public phone number.")).toBeNull();
    expect(limits.textContent).toContain("Every name, time and quote on this page comes from the engine's event log, exported by a script, never typed by hand.");
  });

  it("does not call a live recording simulated, and does not call a simulation real", () => {
    render(<LandingSections run={altered((events) => events, { source: "live", label: "Recorded run" })} />);
    expect(screen.getByRole("list", { name: "Limits" }).textContent).not.toMatch(/simulated|no phone rang/);
  });

  // Ruling D14: the limits list follows the run's source and never contradicts itself, for either source.
  it.each([["sim"], ["live"]] as const)("keeps the limits list consistent with a %s run", (source) => {
    const { container } = render(<LandingSections run={altered((events) => events, { source })} />);
    const limits = screen.getByRole("list", { name: "Limits" }).textContent!;
    const saysNoRealRun = /No run on this site was recorded from real calls|Not on this site yet: a recorded run of real calls/.test(limits);
    const saysRealRun = limits.includes("The run above is a recording of real calls.");
    expect(saysNoRealRun && saysRealRun, "both 'no real run' and 'a real run'").toBe(false);
    expect(saysRealRun).toBe(source === "live");
    expect(saysNoRealRun).toBe(source === "sim");
    expect(within(section("proof")).getByText(source === "sim" ? "Simulated run" : "Real calls")).toBeTruthy();
    if (source === "live") expect(container.textContent).not.toMatch(/simulated|no phone rang/i);
    else expect(container.textContent).not.toMatch(/recording of real calls|Real calls/);
  });

  it("says the cookie fact in the footer's exact words (ruling M7)", () => {
    render(<LandingSections run={demoRun} />);
    expect(screen.getByRole("list", { name: "Limits" }).textContent).toContain(PRIVACY_FACT);
  });

  it("promises the AI disclosure the engine actually speaks: every opening line names the AI scheduling line", () => {
    render(<LandingSections run={demoRun} />);
    const wont = within(section("limits")).getByRole("list", { name: "What Covered won't do" }).textContent!;
    expect(wont).toContain("It never hides that it is an AI: every call opens by saying it is Covered, the AI scheduling line.");
    const src = (f: string) => readFileSync(join(__dirname, "..", "..", "src", f), "utf8");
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

  // Review round 1, ruling 6: one disclosure with a distinct name, at the end of the loop, one sub-heading per stop.
  it("spells every rule time and date for people: no 24-hour clock, no ISO date outside the engineers' box", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const copy = container.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[data-engineers]").forEach((d) => d.remove());
    expect(copy.textContent).not.toMatch(/(?<![\d:])\b(?:0\d|1[3-9]|2[0-3]):[0-5]\d\b|\b\d{4}-\d{2}-\d{2}\b/);
  });

  // Polish round, item 3: the disclosure looks like a control: a turning arrow glyph beside its words.
  it("draws the engineers' disclosure as a control with a glyph", () => {
    render(<LandingSections run={demoRun} />);
    const summary = section("books").querySelector("[data-engineers] > summary")!;
    expect(summary.querySelector("svg[data-glyph='arrow'][aria-hidden='true']")).not.toBeNull();
    expect(summary.textContent).toBe("For engineers: how each step is checked");
  });

  it("keeps every engineer word inside the one For engineers disclosure, at the end of the loop", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const copy = container.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[data-engineers]").forEach((d) => d.remove());
    expect(plainLanguageViolations(copy.textContent ?? "")).toEqual([]);
    const all = container.querySelectorAll("details");
    expect(all).toHaveLength(1);
    const box = section("books").querySelector(":scope > .frame > [data-engineers]")!;
    expect(box).toBe(all[0]);
    expect(box.hasAttribute("open")).toBe(false);
    expect(box.querySelector("summary")!.textContent).toBe("For engineers: how each step is checked");
    const heads = [...box.querySelectorAll("h3")].map((h) => h.textContent);
    expect(heads.slice(0, 4)).toEqual(["01 Hears", "02 Chooses", "03 Calls", "04 Books and tells"]);
    expect(box.textContent).toContain("ConversationRelay"); // the call path's parts moved here from the limits band
  });

  it("names people from the run, guesses no pronoun, and claims no live call", () => {
    const renamed = altered((events) => events.map((e) => (e.type === "campaign.created" ? { ...e, callout: { ...e.callout, firstName: "Quang" } } : e)));
    const { container } = render(<LandingSections run={renamed} />);
    expect(section("hears").textContent).toContain("Quang");
    // Our own words, without the run's text (every piece of run text is a <bdi>): no guessed pronoun.
    const ours = container.cloneNode(true) as HTMLElement;
    ours.querySelectorAll("bdi").forEach((n) => n.remove());
    expect(ours.textContent).not.toMatch(/\b(?:she|her|hers|he|him|his)\b/i);
    expect(container.textContent).not.toMatch(/\blive\b/i);
  });

  it("draws the scissors only for a turn the recorded run says was interrupted", () => {
    const run = altered((events) => events.map((e) => (e.type === "attempt.turn" && e.attemptId === "att_1" && e.speaker === "agent" && e.id === 14 ? { ...e, interrupted: true } : e)));
    const { container } = render(<LandingSections run={run} />);
    expect(container.querySelectorAll("[data-glyph='scissors']")).toHaveLength(1);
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
