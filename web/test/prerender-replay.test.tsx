import { act } from "@testing-library/react";
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { render } from "../src/entry-server";
import { demoRun } from "../src/runs/demo-run";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.pushState(null, "", "/");
});

// Lighthouse: the replay painted its Board only after HTML → entry → route chunk → a render that waited a tick for the
// bundled run (LCP ~2.0 s). The recorded run ships with the app, so its first frame is the page: prerendered, labelled
// as the simulated run it is, and hydrated.
describe("prerendering the recorded run's replay", () => {
  const path = paths.replay(DEMO_RUN_ID);

  it("renders the run's first second: its label, the slider and the shift, with no skeleton and nothing live", async () => {
    const html = await render(path);
    expect(html).toContain(demoRun.label);
    expect(html).toContain('aria-label="Position in the run"');
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain("Mrs. Alvarez");
    expect(html).not.toContain("Loading the replay");
    expect(html).not.toMatch(/Updating live|Booked:/); // a recording, at its first second: not live, not yet booked
    expect(html).toContain("<footer"); // the page is whole, so its footer is in place
    expect(html).toMatch(/<a [^>]*aria-current="page"[^>]*>Simulated run<\/a>/);
  });

  // Technical details remembers being open for the session (spec §3.5). The server cannot know that, so the stored
  // state is restored after hydration: no mismatch, and the panel ends up open.
  it("hydrates without a mismatch when Technical details was left open, then opens it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ session: null }), { headers: { "content-type": "application/json" } })));
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    sessionStorage.setItem("covered.technicalDetailsOpen", "1");
    window.history.pushState(null, "", path);
    const root = document.createElement("div");
    root.innerHTML = await render(path);
    expect((root.querySelector("details[data-technical]") as HTMLDetailsElement).open).toBe(false); // the server paints it closed
    document.body.append(root);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable = vi.fn();
    let handle!: ReturnType<typeof hydrateRoot>;
    try {
      await act(async () => { handle = hydrateRoot(root, <StrictMode><App path={path} /></StrictMode>, { onRecoverableError: recoverable }); });
      expect(recoverable).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      expect((root.querySelector("details[data-technical]") as HTMLDetailsElement).open).toBe(true);
      await act(async () => { handle.unmount(); });
    } finally {
      root.remove();
      sessionStorage.clear();
    }
  });

  it("hydrates what the server rendered without a mismatch", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ session: null }), { headers: { "content-type": "application/json" } })));
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    window.history.pushState(null, "", path);
    const root = document.createElement("div");
    root.innerHTML = await render(path);
    document.body.append(root);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable = vi.fn();
    let handle!: ReturnType<typeof hydrateRoot>;
    await act(async () => { handle = hydrateRoot(root, <StrictMode><App path={path} /></StrictMode>, { onRecoverableError: recoverable }); });
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(root.querySelector("[role='slider'], input[type='range']")).not.toBeNull();
    expect(document.title).toBe("Replay · Simulated run · Covered"); // the title prerender-pages.test pins on its HTML
    await act(async () => { handle.unmount(); });
    root.remove();
  });
});
