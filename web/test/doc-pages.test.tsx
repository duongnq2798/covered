import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { matchPage, pageFile, paths } from "@shared/routes";
import { DOC_TITLES, DocPage, type DocName } from "../src/pages/doc-page";
import { plainLanguageViolations } from "../src/words/plain-language";

const NAMES: DocName[] = ["docs", "privacy", "terms"];

describe("Docs, Privacy and Terms", () => {
  it("each has its own address, file and tab title", () => {
    expect([paths.docs(), paths.privacy(), paths.terms()]).toEqual(["/docs", "/privacy", "/terms"]);
    for (const n of NAMES) expect(pageFile(matchPage(`/${n}`))).toBe(`${n}.html`);
    expect(DOC_TITLES).toEqual({ docs: "Docs · Covered", privacy: "Privacy · Covered", terms: "Terms · Covered" });
  });

  it.each(NAMES)("%s: one h1, a contents list that links every section, and the day it was checked", (name) => {
    const { container } = render(<DocPage name={name} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const toc = screen.getByRole("navigation", { name: "On this page" });
    const links = within(toc).getAllByRole("link");
    expect(links.length).toBeGreaterThan(2);
    for (const a of links) expect(container.querySelector(a.getAttribute("href")!)).not.toBeNull();
    expect(container.querySelector('time[datetime="2026-12-17"]')?.textContent).toBe("Dec 17, 2026");
  });

  it.each(NAMES)("%s: plain words outside the marked engineer terms", (name) => {
    const { container } = render(<DocPage name={name} />);
    for (const el of container.querySelectorAll("[data-technical]")) el.remove();
    expect(plainLanguageViolations(container.textContent ?? "")).toEqual([]);
  });

  it("privacy says what the code keeps: 7 days, the erased number, no recording, the one cookie", () => {
    render(<DocPage name="privacy" />);
    const text = document.body.textContent ?? "";
    for (const fact of ["deleted 7 days after it starts", "the number is overwritten", "does not record the call", "__Host-covered_staff", "anyone with the link can read them"]) {
      expect(text, fact).toContain(fact);
    }
  });
});
