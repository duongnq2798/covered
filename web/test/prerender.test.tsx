import { act } from "@testing-library/react";
import type { StatusReport } from "@shared/api";
import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { render } from "../src/entry-server";

const loaded = vi.hoisted(() => ({ board: 0, replay: 0 }));
vi.mock("../src/pages/board-page", () => { loaded.board++; return { BoardPage: () => null }; });
vi.mock("../src/pages/replay-page", () => { loaded.replay++; return { ReplayPage: () => null }; });

const EMPTY: StatusReport = {
  version: "test", lastRealCallAt: null, lastSelfCheck: null, latencyP50Ms24h: null, latencyTurns24h: 0,
  spendToday: { day: "2026-12-10", twilioUsd: 0, llmUsd: 0, totalUsd: 0, ceilingUsd: null }, spendMetered: false,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("prerendering /", () => {
  it("renders the landing's words without JavaScript, and never touches a lazy route", async () => {
    const html = await render("/");
    expect(html).toMatch(/<h1[^>]*>Every <span[^>]*>call-out<\/span> leaves a receipt\.<\/h1>/);
    expect(html).toContain("1. Three phones ring at once.");
    expect(html).toContain("4. When a call goes wrong.");
    expect(html).toContain("What is real today.");
    expect(html).toContain('data-warm="off"');
    expect(html.match(/<h1/g)).toHaveLength(1);
    // The header and the proof line link to sections the prerendered page holds.
    for (const id of ["calls", "tests"]) {
      expect(html).toContain(`href="/#${id}"`);
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).not.toMatch(/<script|<style/);
    expect(loaded).toEqual({ board: 0, replay: 0 });
  });

  it("hydrates the tree the server rendered without a mismatch, and stops its clock when unmounted", async () => {
    const fetchStub = vi.fn(async () => new Response(JSON.stringify(EMPTY), { headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchStub);
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    const root = document.createElement("div");
    root.innerHTML = await render("/");
    document.body.append(root);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable = vi.fn();
    let handle!: ReturnType<typeof hydrateRoot>;
    await act(async () => { handle = hydrateRoot(root, <StrictMode><App path="/" /></StrictMode>, { onRecoverableError: recoverable }); });
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(root.querySelectorAll("h1")).toHaveLength(1);
    await act(async () => { handle.unmount(); });
    root.remove();
    expect(errors).not.toHaveBeenCalled();
  });
});

// Lighthouse: /status painted its words only after HTML → entry → route chunk → render (LCP ~2.0 s). Its loading state is
// fixed words (the five terms and the latency hint), so it is prerendered and hydrated, like the landing.
describe("prerendering /status", () => {
  it("renders the page's heading, its five terms and the latency hint, and claims no value it has not read", async () => {
    const html = await render("/status");
    expect(html.match(/<h1/g)).toHaveLength(1);
    for (const term of ["Last real call", "Daily self-check", "Server reply time (median, 24 h)", "Spend today", "Version"]) expect(html).toContain(term);
    expect(html).toContain("From the caller&#x27;s words reaching Covered to its first reply text");
    expect(html).toContain('aria-busy="true"'); // still loading: no value is drawn until the server answers
    expect(html).not.toMatch(/None yet|Not run yet|Not metered yet/);
    expect(html).toContain("data-sizer"); // the chip's slot is in the painted header
    expect(html).toMatch(/<a [^>]*aria-current="page"[^>]*>Status<\/a>/); // the nav marks its own page before any script
    expect(loaded).toEqual({ board: 0, replay: 0 });
  });

  it("hydrates the page the server rendered without a mismatch, then fills in the values", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(EMPTY), { headers: { "content-type": "application/json" } })));
    window.history.pushState(null, "", "/status");
    const root = document.createElement("div");
    root.innerHTML = await render("/status");
    document.body.append(root);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable = vi.fn();
    let handle!: ReturnType<typeof hydrateRoot>;
    await act(async () => { handle = hydrateRoot(root, <StrictMode><App path="/status" /></StrictMode>, { onRecoverableError: recoverable }); });
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    await act(async () => {});
    expect(root.textContent).toContain("Not run yet");
    expect(document.title).toBe("Status · Covered"); // the title prerender-pages.test pins on its HTML
    await act(async () => { handle.unmount(); });
    root.remove();
    window.history.pushState(null, "", "/");
  });
});
