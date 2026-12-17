// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { matchPage, PAGE_DEFS, pageFile, paths } from "@shared/routes";
import { buildPages, fontPreloads, missingClasses, placeRouteHead, ROUTE_PAGES, routeHead, withTitle } from "../scripts/prerender";

const TEMPLATE = '<html><head><!--preload--></head><body><div id="root"><!--app--></div><script type="module" src="/assets/index-1.js"></script></body></html>';

describe("routeHead", () => {
  // Lighthouse: a lazy page's chunk was found only once the entry ran (HTML → entry → chunk). Its HTML now asks for it at once.
  const manifest = {
    "index.html": { file: "assets/index-1.js", css: ["assets/index-1.css"], isEntry: true },
    "src/pages/status-page.tsx": { file: "assets/status-page-2.js", imports: ["index.html", "_staff-chip-3.js"], css: ["assets/status-page-2.css"] },
    "_staff-chip-3.js": { file: "assets/staff-chip-3.js", imports: ["index.html", "_session-4.js"] },
    "_session-4.js": { file: "assets/session-4.js", imports: ["index.html"], css: ["assets/session-4.css"] },
  };
  it("preloads the page's chunk and every chunk it imports, and links their stylesheets, never the entry's", () => {
    const head = routeHead(manifest, "src/pages/status-page.tsx");
    expect(head.match(/<link [^>]+>/g)).toEqual([
      '<link rel="modulepreload" href="/assets/status-page-2.js" />',
      '<link rel="modulepreload" href="/assets/staff-chip-3.js" />',
      '<link rel="modulepreload" href="/assets/session-4.js" />',
      '<link rel="stylesheet" href="/assets/status-page-2.css" />',
      '<link rel="stylesheet" href="/assets/session-4.css" />',
    ]);
  });
  it("writes the file the server sends for every page that has its own chunk", () => {
    const written = new Set(["index.html", "app.html", ...ROUTE_PAGES.map((r) => r.file)]);
    for (const d of PAGE_DEFS) for (const id of ["cmp_1", DEMO_RUN_ID]) {
      const path = d.path(d.param?.key === "token" ? "t".repeat(43) : id);
      expect(written.has(pageFile(matchPage(path))), path).toBe(true);
    }
    expect(pageFile(matchPage(paths.replay(DEMO_RUN_ID)))).toBe("replay-recorded.html");
    expect(pageFile(null)).toBe("app.html");
    // The titles the pages set once hydrated (prerender.test, prerender-replay.test): the HTML must not wear the landing's.
    expect(ROUTE_PAGES.filter((r) => r.prerender).map((r) => [r.file, r.prerender!.title])).toEqual([
      ["status.html", "Status · Covered"], ["replay-recorded.html", "Replay · Simulated run · Covered"],
      ["docs.html", "Docs · Covered"], ["privacy.html", "Privacy · Covered"], ["terms.html", "Terms · Covered"],
    ]);
  });
  it("refuses a page the manifest does not know", () => {
    expect(() => routeHead(manifest, "src/pages/nope.tsx")).toThrow(/nope/);
  });
});

describe("placeRouteHead", () => {
  it("puts the module preloads early and the page's stylesheets after the entry's, keeping the client's cascade order", () => {
    const template = '<head><!--preload--><script type="module" src="/assets/index-1.js"></script><link rel="stylesheet" crossorigin href="/assets/index-1.css"></head><body><div id="root"><!--app--></div></body>';
    const head = '<link rel="modulepreload" href="/assets/page-2.js" />\n    <link rel="stylesheet" href="/assets/page-2.css" />';
    const html = buildPages(placeRouteHead(template, head), "", "").landing;
    const at = (s: string) => html.indexOf(s);
    expect(at("page-2.js")).toBeLessThan(at("index-1.js"));
    expect(at("index-1.css")).toBeLessThan(at("page-2.css"));
    expect(at("page-2.css")).toBeLessThan(at("</head>"));
    expect(html).not.toContain("<!--");
    expect(placeRouteHead(template, "")).toBe(template);
  });
});

describe("withTitle", () => {
  it("gives a prerendered page its own tab title, escaped", () => {
    expect(withTitle("<head><title>Covered: landing</title></head>", "Status · Covered")).toBe("<head><title>Status · Covered</title></head>");
    expect(withTitle("<title>x</title>", "A & <B>")).toBe("<title>A &amp; &lt;B></title>");
    expect(() => withTitle("<head></head>", "x")).toThrow(/<title>/);
  });
});

describe("buildPages and fontPreloads", () => {
  const EVERY = ["schibsted-grotesk-latin-700-normal-A.woff2", "instrument-sans-latin-400-normal-B.woff2", "instrument-sans-latin-600-normal-D.woff2"];

  it("puts the markup in the landing only, and the font preloads in both", () => {
    const pre = fontPreloads(["index-1.js", "schibsted-grotesk-latin-700-normal-AbC.woff2", "instrument-sans-latin-400-normal-XyZ.woff2", "instrument-sans-latin-600-normal-Sx.woff2", "dm-mono-latin-400-normal-Q.woff2"]);
    expect(pre.match(/rel="preload"/g)).toHaveLength(3);
    expect(pre).toContain('<link rel="preload" href="/assets/schibsted-grotesk-latin-700-normal-AbC.woff2" as="font" type="font/woff2" crossorigin />');
    expect(pre).toContain('<link rel="preload" href="/assets/instrument-sans-latin-400-normal-XyZ.woff2" as="font" type="font/woff2" crossorigin />');
    expect(pre).toContain('<link rel="preload" href="/assets/instrument-sans-latin-600-normal-Sx.woff2" as="font" type="font/woff2" crossorigin />');
    expect(pre).not.toContain("dm-mono");
    const { landing, shell } = buildPages(TEMPLATE, "<h1>Hi</h1>", pre);
    expect(landing).toContain('<div id="root"><h1>Hi</h1></div>');
    expect(shell).toContain('<div id="root"></div>');
    for (const page of [landing, shell]) {
      expect(page).toContain("schibsted-grotesk-latin-700-normal-AbC.woff2");
      expect(page).not.toContain("<!--");
    }
  });

  it("finds CSS-module classes the client CSS lacks", () => {
    expect(missingClasses('<p class="_a_x1 night _b_x1"><i class="_c_x1">', "._a_x1{}._b_x1-z{}")).toEqual(["_b_x1", "_c_x1"]);
    expect(missingClasses('<p class="_a_x1">', "@media (min-width:40rem){._a_x1:hover{color:red}}")).toEqual([]);
  });

  it("refuses a template that was already prerendered, and a missing first-paint font", () => {
    expect(() => buildPages('<div id="root"><h1>old</h1></div>', "x", "")).toThrow(/<!--app-->/);
    expect(() => fontPreloads(["schibsted-grotesk-latin-700-normal-AbC.woff2"])).toThrow(/instrument-sans-latin-400-normal/);
    expect(() => fontPreloads(EVERY.slice(0, 2))).toThrow(/instrument-sans-latin-600-normal/);
  });

  it("adds a page's own first-paint fonts after the three every page preloads", () => {
    const pre = fontPreloads([...EVERY, "dm-mono-latin-400-normal-C.woff2"], ["dm-mono-latin-400-normal"]);
    expect(pre.match(/href="[^"]+"/g)).toEqual([...EVERY.map((f) => `href="/assets/${f}"`), 'href="/assets/dm-mono-latin-400-normal-C.woff2"']);
    expect(() => fontPreloads(EVERY, ["dm-mono-latin-400-normal"])).toThrow(/dm-mono/);
  });

  it("does not match a font by a prefix of another family's file", () => {
    expect(() => fontPreloads(["schibsted-grotesk-latin-700-normal-A.woff2", "instrument-sans-latin-400-normal.woff2.map", "instrument-sans-latin-600-normal-D.woff2"])).toThrow(/instrument-sans-latin-400-normal/);
  });

  it("adds no inline script or style element (the page's CSP allows none)", () => {
    const { landing, shell } = buildPages(TEMPLATE, "<h1>Hi</h1>", fontPreloads(EVERY));
    for (const page of [landing, shell]) {
      expect(page.match(/<script\b[^>]*>/g)!.every((tag) => /\ssrc="/.test(tag))).toBe(true);
      expect(page).not.toMatch(/<style\b/);
    }
  });
});
