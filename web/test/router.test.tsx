import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app";
import { Link, navigate } from "../src/router";

afterEach(() => window.history.replaceState(null, "", "/"));

describe("the router", () => {
  it("shows the designed not-found page for an unknown address", () => {
    window.history.replaceState(null, "", "/nope");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nothing here");
    expect(screen.getByRole("link", { name: "Go to the start" }).getAttribute("href")).toBe("/");
  });

  it("renders the path it is given while prerendering", () => {
    // The prerenderer (Task 15) renders on the server side of useSyncExternalStore, where `path` decides the page.
    const html = renderToString(<App path="/definitely/not/a/page" />);
    expect(html).toContain("Nothing here");
  });

  it("navigates on the client for page links and leaves everything else to the browser", () => {
    window.history.replaceState(null, "", "/nope");
    const leftToBrowser: string[] = [];
    render(
      // Records what the link left alone, then stops the test DOM from really following it (no network in tests).
      <div onClick={(e) => { if (!e.defaultPrevented) leftToBrowser.push((e.target as HTMLElement).textContent ?? ""); e.preventDefault(); }}>
        <Link href="/status">status</Link>
        <Link href="/api/status">raw</Link>
        <Link href="/status" target="_blank">new tab</Link>
        <Link href="/status#top">anchor</Link>
      </div>,
    );
    fireEvent.click(screen.getByText("status"), { button: 0 });
    expect(window.location.pathname).toBe("/status");
    window.history.replaceState(null, "", "/nope");
    fireEvent.click(screen.getByText("raw"), { button: 0 });
    fireEvent.click(screen.getByText("new tab"), { button: 0 });
    fireEvent.click(screen.getByText("anchor"), { button: 0 });
    fireEvent.click(screen.getByText("status"), { button: 0, ctrlKey: true });
    expect(leftToBrowser).toEqual(["raw", "new tab", "anchor", "status"]);
    expect(window.location.pathname).toBe("/nope");
  });

  it("re-renders the app when navigate() is called", () => {
    window.history.replaceState(null, "", "/nope");
    render(<App />);
    act(() => navigate("/also-nope"));
    expect(window.location.pathname).toBe("/also-nope");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nothing here");
  });

  it("moves focus to main after an in-app page change, but not on first load or a hash change", () => {
    window.history.replaceState(null, "", "/nope");
    render(<App />);
    expect(document.activeElement).toBe(document.body);
    act(() => navigate("/also-nope"));
    expect(document.activeElement).toBe(document.getElementById("main"));
    (document.activeElement as HTMLElement).blur();
    act(() => { window.history.pushState(null, "", "/also-nope#top"); window.dispatchEvent(new Event("covered:navigate")); });
    expect(document.activeElement).toBe(document.body);
  });

  it("marks the header link of the current page with aria-current, and no other", () => {
    const current = () => screen.getAllByRole("navigation", { name: "Main" })[0]!.querySelectorAll("[aria-current='page']");
    window.history.replaceState(null, "", "/status");
    render(<App />);
    expect([...current()].map((a) => a.textContent)).toEqual(["Status"]);
    act(() => navigate("/campaigns/cmp_demo_run/replay"));
    expect([...current()].map((a) => a.textContent)).toEqual(["Simulated run"]);
    act(() => navigate("/nope"));
    expect(current()).toHaveLength(0);
  });
});
