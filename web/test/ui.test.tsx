import { foldEvents, type BoardState, type LaneState } from "@shared/board-reducer";
import type { CampaignStatus } from "@shared/events";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { demoRun } from "../src/runs/demo-run";
import { Glyph, type GlyphName } from "../src/ui/glyph";
import { MonoTimer, timerReading } from "../src/ui/mono-timer";
import { PageFrame } from "../src/ui/page-frame";
import { DisabledPill, PillLink } from "../src/ui/pill";
import { ProofLine } from "../src/ui/proof-line";
import { CAMPAIGN_STATUS, GROUP_GLYPH, LANE_STATE, laneStateLook, QUIET_GROUP, REASON_WORD, SAID_YES, type StateLook } from "../src/ui/state-words";
import { EmptyState, ErrorBox, Skeleton } from "../src/ui/states";
import { StatusChip } from "../src/ui/status-chip";
import { cleanUntrusted, UntrustedText } from "../src/ui/untrusted-text";

const filled = foldEvents(demoRun.events);
const opened = (b: BoardState) => Date.parse(b.openedAt!);

describe("cleanUntrusted", () => {
  it("removes controls, bidi overrides and invisible characters, and collapses whitespace", () => {
    expect(cleanUntrusted("  Yes,\tI\u0000 can\n\ndo it  ")).toBe("Yes, I can do it");
    expect(cleanUntrusted("abc\u202Edef\u2066x\u2069\u200Bz\uFEFF")).toBe("abcdefxz");
    expect(cleanUntrusted("e\u0301")).toBe("\u00E9");
  });

  it("truncates on grapheme boundaries with an ellipsis", () => {
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    expect(cleanUntrusted(`${family}${family}${family}`, 2)).toBe(`${family}\u2026`);
    const cut = cleanUntrusted("x".repeat(5000), 160);
    expect([...cut].length).toBe(160);
    expect(cut.endsWith("\u2026")).toBe(true);
    expect(cleanUntrusted("short", 160)).toBe("short");
  });
});

describe("UntrustedText", () => {
  it("renders hostile text as one isolated text node in its voice, never as markup or a link", () => {
    const { container } = render(<UntrustedText voice="human" text={'<img src=x onerror="alert(1)"> <a href="https://evil.example">call me</a>'} />);
    const bdi = container.querySelector("bdi")!;
    expect(bdi.className).toBe("voice-human");
    expect(bdi.childNodes).toHaveLength(1);
    expect(bdi.firstChild!.nodeType).toBe(Node.TEXT_NODE);
    expect(container.querySelector("img, a")).toBeNull();
    expect(bdi.textContent).toContain("<img src=x");
  });

  it("keeps <script>, javascript: URLs and right-to-left overrides inert", () => {
    const { container } = render(
      <>
        <UntrustedText voice="human" text={"<script>alert(1)</script>"} />
        <UntrustedText voice="human" text={"javascript:alert(1) \u202Eevil.exe"} />
      </>,
    );
    expect(container.querySelector("script, a")).toBeNull();
    const [a, b] = [...container.querySelectorAll("bdi")];
    expect(a!.textContent).toBe("<script>alert(1)</script>");
    expect(b!.textContent).toBe("javascript:alert(1) evil.exe");
    expect(container.innerHTML).not.toContain("\u202E");
    expect(b!.childNodes).toHaveLength(1);
  });
});

describe("ProofLine", () => {
  it("states the proof in one sentence at every width and links to how it works, with the arrow drawn as an icon", () => {
    const { container } = render(<ProofLine />);
    // "Recorded" would read as call audio in a phone product, and "logged" is system talk: one plain sentence instead.
    expect(container.querySelector("[data-proof]")!.firstElementChild!.textContent).toBe("Every step here is written down");
    expect(container.textContent).not.toMatch(/recorded|logged/i);
    const link = screen.getByRole("link", { name: "how it works" });
    expect(link.getAttribute("href")).toBe("/#how-it-works");
    expect(link.querySelector("svg")).not.toBeNull();
    expect(container.textContent).not.toMatch(/[\u2190-\u21FF]/);
  });
});

describe("PageFrame", () => {
  it("puts a skip link, the proof line, the header, one main and the footer in that order", () => {
    const { container } = render(<PageFrame><h1>Page</h1></PageFrame>);
    expect(screen.getByRole("link", { name: "Skip to content" }).getAttribute("href")).toBe("#main");
    expect(container.querySelectorAll("main#main")).toHaveLength(1);
    const order = [...container.querySelectorAll("a.skip-link, p[data-proof], header, main, footer")].map((e) => e.tagName.toLowerCase());
    expect(order).toEqual(["a", "p", "header", "main", "footer"]);
    const footer = container.querySelector("footer")!;
    expect(footer.textContent).toContain("Built on Twilio ConversationRelay");
    expect(footer.textContent).toContain("No trackers · One cookie, only when staff sign in.");
    expect(footer.querySelector("[data-wordmark]")!.textContent).toBe("Covered");
    expect(footer.querySelector("img")).toBeNull(); // no third-party logos
  });

  it("leaves the footer out while the page is loading, so the content that arrives never pushes it (CLS 0)", () => {
    const { container, rerender } = render(<PageFrame loading><h1>Page</h1></PageFrame>);
    expect(container.querySelector("footer")).toBeNull();
    rerender(<PageFrame><h1>Page</h1></PageFrame>);
    expect(container.querySelector("footer")).not.toBeNull();
  });
});

describe("state words", () => {
  it("gives every lane state and campaign status a word, a glyph and a tone (colour is never the only signal)", () => {
    const laneWords = Object.values(LANE_STATE).map((s) => s.word);
    expect(Object.keys(LANE_STATE)).toHaveLength(20);
    // The only shared words are the two ruled pairs (spec §3.2); any other collision is a mistake.
    expect(LANE_STATE.dialing.word).toBe("Ringing…");
    expect(LANE_STATE.ringing.word).toBe("Ringing…");
    expect(LANE_STATE.no_answer.word).toBe("No answer");
    expect(LANE_STATE.no_response.word).toBe("No answer");
    expect(new Set(laneWords).size).toBe(laneWords.length - 2);
    expect(Object.keys(CAMPAIGN_STATUS)).toHaveLength(10);
    for (const [status, look] of Object.entries(CAMPAIGN_STATUS)) {
      const { container, unmount } = render(<StatusChip status={status as CampaignStatus} />);
      const chip = container.querySelector("[data-tone]")!;
      expect(chip.textContent).toBe(look.word);
      expect(chip.getAttribute("data-tone")).toBe(look.tone);
      expect(chip.querySelector("svg")).not.toBeNull();
      unmount();
    }
    expect(LANE_STATE.won).toEqual({ word: "Covered", glyph: "check", tone: "good" });
  });

  it("covers the talk limit with the clock glyph, and the glyph renders (ruling P3)", () => {
    expect(LANE_STATE.talk_limit).toEqual({ word: "Call ran long", glyph: "clock", tone: "quiet" });
    const { container } = render(<Glyph name="clock" />);
    expect(container.querySelector("svg[data-glyph='clock'] circle, svg[data-glyph='clock'] path")).not.toBeNull();
  });

  it("draws every glyph any state refers to", () => {
    const names = new Set<GlyphName>([...Object.values(LANE_STATE), ...Object.values(CAMPAIGN_STATUS)].map((l) => l.glyph));
    for (const name of names) {
      const { container, unmount } = render(<Glyph name={name} />);
      expect(container.querySelector("svg *"), name).not.toBeNull();
      unmount();
    }
  });

  it("is exhaustive over the engine unions at compile time (ruling P9)", () => {
    const full: Record<LaneState, StateLook> = LANE_STATE;
    expect(full).toBe(LANE_STATE);
    // @ts-expect-error a map that misses a lane state must not compile
    const missing: Record<LaneState, StateLook> = { dialing: LANE_STATE.dialing };
    // @ts-expect-error a map that misses a campaign status must not compile
    const missingStatus: Record<CampaignStatus, StateLook> = { CREATED: CAMPAIGN_STATUS.CREATED };
    expect([missing, missingStatus]).toHaveLength(2);
    expect(Object.keys(REASON_WORD).sort()).toEqual(["family", "other", "sick", "transport"]);
  });
});

describe("the mono timer", () => {
  it("counts the time open, then freezes into 'Covered in' with the receipt's time to fill", () => {
    const open = foldEvents(demoRun.events.filter((e) => e.type !== "shift.filled"));
    expect(timerReading(open, new Date(opened(open) + 38_000))).toEqual({ label: "Open for", ms: 38_000, frozen: false });
    const fill = filled.receipt!.timeToFillMs!;
    expect(timerReading(filled, new Date(opened(filled) + 999_000))).toEqual({ label: "Covered in", ms: fill, frozen: true });
    render(<MonoTimer board={filled} now={new Date()} />);
    const time = document.querySelector("time")!;
    expect(time.className).toContain("voice-machine");
    expect(time.textContent).toBe(`0:${String(Math.floor(fill / 1000)).padStart(2, "0")}`);
    expect(time.getAttribute("datetime")).toBe(`PT${Math.floor(fill / 1000)}S`);
    expect(screen.getByText("Covered in")).toBeTruthy();
  });

  it("names how a closed campaign ended", () => {
    const base = foldEvents(demoRun.events.slice(0, 3));
    const at = new Date(opened(base) + 5_000).toISOString();
    expect(timerReading({ ...base, status: "CANCELLED", closedAt: at }, new Date(opened(base) + 60_000))).toEqual({ label: "Called off after", ms: 5_000, frozen: true });
    expect(timerReading({ ...base, status: "UNFILLED", closedAt: at }, new Date())).toMatchObject({ label: "Not covered after", frozen: true });
    expect(timerReading({ ...base, status: "HANDED_OFF", closedAt: at }, new Date())).toMatchObject({ label: "Handed to a person after", frozen: true });
  });
});

describe("designed states", () => {
  it("draws loading, empty and error states with their words", () => {
    const retry = vi.fn();
    const { container } = render(
      <>
        <Skeleton label="Loading the Board" lines={3} />
        <EmptyState title="No campaign here" action={<a href="/">Start</a>}>Nothing has happened yet.</EmptyState>
        <ErrorBox title="Couldn't load the Board" hint="Check your connection, then try again." code="stream_failed" onRetry={retry} />
      </>,
    );
    expect(container.querySelector("[aria-busy='true']")!.getAttribute("aria-label")).toBe("Loading the Board");
    expect(screen.getByRole("heading", { name: "No campaign here" })).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("stream_failed")).toBeTruthy();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("says why a disabled action is disabled", () => {
    render(<><DisabledPill reason="Opens when the phone line is live.">Take the call yourself</DisabledPill><PillLink href="/status">Status</PillLink></>);
    const off = screen.getByRole("button", { name: /Take the call yourself/ });
    expect(off.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(off.getAttribute("aria-describedby")!)!.textContent).toBe("Opens when the phone line is live.");
    expect(screen.getByRole("link", { name: "Status" }).querySelector("svg")).not.toBeNull();
  });
});

// Reduced motion (Task 2 open item): animating primitives own a 120 ms opacity-only variant that keeps every word and colour.
describe("reduced motion in the animating primitives", () => {
  const css = (f: string) => readFileSync(join(import.meta.dirname, "..", "src", "ui", f), "utf8");
  const block = (text: string, query: string) => {
    const i = text.indexOf(`@media (prefers-reduced-motion: ${query})`);
    expect(i, query).toBeGreaterThan(-1);
    let depth = 0, j = text.indexOf("{", i);
    const start = j;
    for (; j < text.length; j++) { if (text[j] === "{") depth++; else if (text[j] === "}" && --depth === 0) break; }
    return text.slice(start, j);
  };

  it("pill: movement only under no-preference; under reduce the arrow crossfades by opacity", () => {
    const pill = css("pill.module.css");
    expect(block(pill, "no-preference")).toContain("translateX");
    const reduce = block(pill, "reduce");
    expect(reduce).toContain("opacity");
    expect(reduce).not.toMatch(/transform|translate|scale/);
    expect(pill.replace(block(pill, "no-preference"), "")).not.toMatch(/translate|scale\(/);
  });

  it("skeleton: the breathing runs only under no-preference; under reduce the bars stay put and the label stays", () => {
    const states = css("states.module.css");
    expect(block(states, "no-preference")).toContain("animation");
    expect(states.replace(block(states, "no-preference"), "")).not.toMatch(/animation\s*:/);
    render(<Skeleton label="Loading the Board" />);
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
  });
});

// Fix round 1.
describe("cleanUntrusted: every invisible range is stripped", () => {
  const ranges: [string, number][] = [
    ["soft hyphen U+00AD", 0xad], ["arabic letter mark U+061C", 0x61c], ["mongolian vowel separator U+180E", 0x180e],
    ["zero width space U+200B", 0x200b], ["left-to-right mark U+200E", 0x200e], ["right-to-left override U+202E", 0x202e],
    ["word joiner U+2060", 0x2060], ["invisible times U+2062", 0x2062], ["isolate U+2067", 0x2067],
    ["deprecated format U+206A", 0x206a], ["deprecated format U+206F", 0x206f], ["hangul filler U+3164", 0x3164],
    ["BOM U+FEFF", 0xfeff], ["tag character U+E0041", 0xe0041], ["tag character U+E007F", 0xe007f],
  ];
  it.each(ranges)("%s is gone and the visible text is intact", (_name, cp) => {
    expect(cleanUntrusted(`ab${String.fromCodePoint(cp)}cd`)).toBe("abcd");
  });

  it("keeps ZWJ sequences and variation selectors (emoji need them; selectors are left alone)", () => {
    const family = "\u{1F468}\u200D\u{1F469}";
    expect(cleanUntrusted(family)).toBe(family);
    expect(cleanUntrusted("\u2764\uFE0F")).toBe("\u2764\uFE0F");
  });

  it("has no invisible character typed into its own source", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "src", "ui", "untrusted-text.tsx"), "utf8");
    const bad = [...src].filter((ch) => {
      const c = ch.codePointAt(0)!;
      return c === 0xad || c === 0x61c || c === 0x180e || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e)
        || (c >= 0x2060 && c <= 0x206f) || c === 0x3164 || c === 0xfeff || (c >= 0xe0000 && c <= 0xe007f);
    });
    expect(bad).toEqual([]);
  });

  it("returns nothing when there is no room", () => {
    expect(cleanUntrusted("hello", 0)).toBe("");
    expect(cleanUntrusted("hello", -3)).toBe("");
  });
});

describe("quiet lane states differ in shape by meaning group", () => {
  it("puts every quiet state in exactly one group, and no two groups share a glyph", () => {
    const quiet = Object.entries(LANE_STATE).filter(([, l]) => l.tone === "quiet").map(([k]) => k).sort();
    expect(Object.keys(QUIET_GROUP).sort()).toEqual(quiet);
    const groups = new Set(Object.values(QUIET_GROUP));
    expect([...groups].sort()).toEqual(Object.keys(GROUP_GLYPH).sort());
    expect(new Set(Object.values(GROUP_GLYPH)).size).toBe(Object.keys(GROUP_GLYPH).length);
    for (const [state, group] of Object.entries(QUIET_GROUP)) {
      expect(LANE_STATE[state as keyof typeof LANE_STATE].glyph, state).toBe(GROUP_GLYPH[group]);
    }
    expect(LANE_STATE.talk_limit.glyph).toBe("clock");
  });
});

describe("minor fixes", () => {
  it("the skeleton announces its loading text through a hidden text node", () => {
    render(<Skeleton label="Loading the Board" />);
    const region = screen.getByRole("status");
    expect(region.querySelector(".sr-only")!.textContent).toBe("Loading the Board");
  });

  it("the timer never shows negative time", () => {
    const open = foldEvents(demoRun.events.filter((e) => e.type !== "shift.filled"));
    expect(timerReading(open, new Date(opened(open) - 5_000))).toEqual({ label: "Open for", ms: 0, frozen: false });
    const base = foldEvents(demoRun.events.slice(0, 3));
    const early = new Date(opened(base) - 9_000).toISOString();
    expect(timerReading({ ...base, status: "CANCELLED", closedAt: early }, new Date()).ms).toBe(0);
    expect(timerReading({ ...filled, receipt: { ...filled.receipt!, timeToFillMs: -4 } }, new Date()).ms).toBe(0);
  });
});

describe("laneStateLook", () => {
  it("is the one place a yes without a booking is told apart from a booking", () => {
    expect(laneStateLook("won", false)).toBe(SAID_YES);
    expect(SAID_YES).toEqual({ word: "Said yes", glyph: "talk", tone: "wait" });
    expect(laneStateLook("won", true)).toBe(LANE_STATE.won);
    expect(laneStateLook("declined", false)).toBe(LANE_STATE.declined);
    expect(laneStateLook("declined", true)).toBe(LANE_STATE.declined);
  });
});
