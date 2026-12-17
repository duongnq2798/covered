import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoRun } from "../src/runs/demo-run";
import { App } from "../src/app";
import { Hero } from "../src/landing/hero";
import { LandingSections } from "../src/landing/sections";
import { LiveLine } from "../src/status/live-line";
import { SiteFooter } from "../src/ui/site-footer";
import { SiteHeader } from "../src/ui/site-header";

// Owner, 2026-12-12: the web pages go on Vercel before Covered's server is deployed anywhere. A build made with
// VITE_STATIC_SITE=1 has no API behind it: it must never link to, call, or pretend to show what needs the server.
vi.mock("../src/pages/replay-page", () => ({ ReplayPage: ({ campaignId }: { campaignId: string }) => <h1>Replay of {campaignId}</h1> }));

const staticSite = () => vi.stubEnv("VITE_STATIC_SITE", "1");
afterEach(() => { vi.unstubAllEnvs(); window.history.pushState(null, "", "/"); });
const linkTexts = () => screen.queryAllByRole("link").map((a) => a.textContent);

describe("a build with no server behind it (the Vercel preview)", () => {
  it("the header and footer leave out Status and Staff sign-in; a normal build keeps them", () => {
    const { unmount } = render(<><SiteHeader /><SiteFooter /></>);
    expect(linkTexts()).toEqual(expect.arrayContaining(["Status", "Staff sign-in"]));
    unmount();
    staticSite();
    render(<><SiteHeader /><SiteFooter /></>);
    expect(linkTexts()).not.toContain("Status");
    expect(linkTexts()).not.toContain("Staff sign-in");
    expect(linkTexts()).toContain("Simulated run");
  });

  it("the landing does not send people to the status page, and says this preview has no server yet", () => {
    staticSite();
    const { container } = render(<LandingSections run={demoRun} />);
    expect(container.querySelector('a[href="/status"]')).toBeNull();
    expect(container.textContent).toContain("This preview has no server yet: service health and spend appear once it runs.");
  });

  it("the landing keeps taking the call yourself disabled, and still lists it as not on this site yet", () => {
    staticSite();
    const { container } = render(<LandingSections run={demoRun} />);
    expect(container.querySelector('a[href="/try"]')).toBeNull();
    const take = screen.getByRole("button", { name: /Take the call yourself/ });
    expect(take.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Opens once Covered has a public phone number.")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Limits" }).textContent).toContain("Not on this site yet: a recorded run of real calls, taking the call yourself, the rules page, the morning report and call logs.");
  });

  // Owner, 2026-12-12: the server runs elsewhere (VITE_TRY_ORIGIN), so the Vercel copy sends people there to take the call.
  describe("with Covered's server at another address", () => {
    const withServerAt = (origin: string) => { staticSite(); vi.stubEnv("VITE_TRY_ORIGIN", origin); };

    it("the hero and the closing section link to that server's Try it, and nothing is disabled", () => {
      withServerAt("https://covered.example");
      render(<><Hero run={demoRun} /><LandingSections run={demoRun} /></>);
      const takes = screen.getAllByRole("link", { name: /Take the call yourself/ });
      expect(takes).toHaveLength(2);
      for (const a of takes) expect(a.getAttribute("href")).toBe("https://covered.example/try");
      expect(screen.queryByRole("button", { name: /Take the call yourself/ })).toBeNull();
      expect(screen.queryByText("Opens once Covered has a public phone number.")).toBeNull();
    });

    it("the limits say where taking the call runs, instead of listing it as missing", () => {
      withServerAt("https://covered.example/");
      render(<LandingSections run={demoRun} />);
      const limits = screen.getByRole("list", { name: "Limits" }).textContent;
      expect(limits).toContain("Not on this site yet: a recorded run of real calls, the rules page, the morning report and call logs.");
      expect(limits).toContain("Taking the call yourself runs on Covered's server, at covered.example.");
    });

    it.each(["http://covered.example", "covered.example", "javascript:alert(1)", "https://covered.example/path"])("ignores an address that is not a plain https origin: %s", (origin) => {
      withServerAt(origin);
      render(<Hero run={demoRun} />);
      expect(screen.queryByRole("link", { name: /Take the call yourself/ })).toBeNull();
      expect(screen.getByRole("button", { name: /Take the call yourself/ }).getAttribute("aria-disabled")).toBe("true");
    });

    it("a page that needs the server offers the same page on it", () => {
      withServerAt("https://covered.example");
      window.history.pushState(null, "", "/try");
      render(<App />);
      expect(screen.getByRole("link", { name: "Open this page on Covered's server" }).getAttribute("href")).toBe("https://covered.example/try");
    });

    it("a normal build ignores it: its own server runs Try it", () => {
      vi.stubEnv("VITE_TRY_ORIGIN", "https://covered.example");
      render(<Hero run={demoRun} />);
      expect(screen.getByRole("link", { name: /Take the call yourself/ }).getAttribute("href")).toBe("/try");
    });
  });

  it("without a server address, a page that needs the server offers no link to one", () => {
    staticSite();
    window.history.pushState(null, "", "/try");
    render(<App />);
    expect(screen.queryByRole("link", { name: "Open this page on Covered's server" })).toBeNull();
  });

  it("the live line asks nothing of a server that is not there", async () => {
    staticSite();
    const fetchImpl = vi.fn<typeof fetch>();
    render(<LiveLine fetchImpl={fetchImpl} />);
    await act(async () => { window.dispatchEvent(new Event("load")); await new Promise((r) => setTimeout(r, 5)); });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(["/status", "/sign-in", "/board/cmp_x", `/invite/${"a".repeat(43)}`, "/campaigns/cmp_x/replay", "/try", `/try/${"a".repeat(22)}`, `/r/${"a".repeat(22)}`])("%s says it needs Covered's server and points to the simulated run", (path) => {
    staticSite();
    window.history.pushState(null, "", path);
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "This page needs Covered's server" })).toBeTruthy();
    expect(screen.getByText("This site is a preview of Covered's web pages, without its server. The status page, staff sign-in and live Boards come with the server.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Watch the simulated run" }).getAttribute("href")).toBe("/campaigns/cmp_demo_run/replay");
  });

  it("the recorded run still plays: it needs no server", async () => {
    staticSite();
    window.history.pushState(null, "", "/campaigns/cmp_demo_run/replay");
    render(<App />);
    expect(await screen.findByText("Replay of cmp_demo_run")).toBeTruthy();
    expect(screen.queryByText("This page needs Covered's server")).toBeNull();
  });
});
