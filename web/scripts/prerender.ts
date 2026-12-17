import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEMO_RUN_ID } from "../../src/shared/recorded-run.js";
import { paths } from "../../src/shared/routes.js";
import { FIRST_PAINT_FONTS } from "./fonts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Preload links for the faces every first screen uses (ruling W12), plus a page's own, from the hashed asset names. */
export function fontPreloads(assetNames: string[], extra: readonly string[] = []): string {
  return [...FIRST_PAINT_FONTS, ...extra].map((name) => {
    const file = assetNames.find((a) => a.startsWith(`${name}-`) && a.endsWith(".woff2"));
    if (!file) throw new Error(`first-paint font ${name} is not in dist/web/assets`);
    return `<link rel="preload" href="/assets/${file}" as="font" type="font/woff2" crossorigin />`;
  }).join("\n    ");
}

/** CSS-module classes in the prerendered markup that the client CSS does not define (the SSR and client builds must agree). */
export function missingClasses(markup: string, css: string): string[] {
  const defined = new Set([...css.matchAll(/\.(_[A-Za-z0-9_-]+)/g)].map((m) => m[1]!));
  const used = new Set([...markup.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1]!.split(" ")).filter((c) => c.startsWith("_")));
  return [...used].filter((c) => !defined.has(c)).sort();
}

/** File names (in dist/web/assets) of the stylesheets index.html links: the ones the prerendered markup is painted with. */
export function linkedStylesheets(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)]
    .map((m) => /\bhref="\/assets\/([^"]+)"/.exec(m[0])?.[1])
    .filter((f): f is string => !!f);
}

/** Copy and class names that belong to the Board's own components and must stay out of the landing's entry chunk. */
// "Needs you" is not listed: the landing ships "Needs your OK first", which contains it (preflight D6).
const BOARD_ONLY_COPY = ["Tool calls", "Technical details", "Who we're calling", "Escalates to the scheduler in", "Auto-book the first yes", "Covered before the deadline", "Sign in with your passkey", "Make an invite link", "Create your passkey", "Waiting for your passkey"];
const BOARD_ONLY_CLASS = /\._(?:tools|elapsed|speaker|countdown|ticker|timeline|rank)_/;

/** What the entry script or stylesheet carries that only the Board needs (route splitting must keep it in the Board's chunk). */
export function forbiddenInEntry(js: string, css: string): string[] {
  const found = BOARD_ONLY_COPY.filter((t) => js.includes(t));
  const cls = BOARD_ONLY_CLASS.exec(css);
  return cls ? [...found, cls[0]] : found;
}

/** landing = index.html with the prerendered markup; shell = the same page with an empty root (every other route). */
export function buildPages(template: string, markup: string, preloads: string): { landing: string; shell: string } {
  for (const marker of ["<!--app-->", "<!--preload-->"]) {
    if (!template.includes(marker)) throw new Error(`dist/web/index.html has no ${marker}: run the client build again before prerendering`);
  }
  const head = template.replace("<!--preload-->", () => preloads);
  return { landing: head.replace("<!--app-->", () => markup), shell: head.replace("<!--app-->", "") };
}

export interface ManifestChunk { file: string; imports?: string[]; css?: string[]; isEntry?: boolean }
export type Manifest = Record<string, ManifestChunk>;

/**
 * The head links that let a page's own chunk load beside the entry instead of after it (Lighthouse: HTML → entry → chunk
 * → render was a 2 s LCP): a modulepreload for the page's chunk and every chunk it imports, and their stylesheets, so a
 * prerendered page paints styled. The entry is left out: the template already loads it.
 */
export function routeHead(manifest: Manifest, key: string): string {
  if (!manifest[key]) throw new Error(`the Vite manifest has no ${key}: was the page renamed?`);
  const js: string[] = [];
  const css: string[] = [];
  const visit = (k: string) => {
    const chunk = manifest[k];
    if (!chunk || chunk.isEntry || js.includes(chunk.file)) return;
    js.push(chunk.file);
    for (const c of chunk.css ?? []) if (!css.includes(c)) css.push(c);
    for (const i of chunk.imports ?? []) visit(i);
  };
  visit(key);
  return [...js.map((f) => `<link rel="modulepreload" href="/${f}" />`), ...css.map((f) => `<link rel="stylesheet" href="/${f}" />`)].join("\n    ");
}

/**
 * Puts a page's routeHead into its HTML: the module preloads with the font preloads, early; the stylesheets last in the
 * head, after the entry's, so the cascade is the one the client sees when Vite appends them on a page change.
 */
export function placeRouteHead(html: string, head: string): string {
  const links = head.split("\n").map((l) => l.trim()).filter(Boolean);
  const styles = links.filter((l) => /\brel="stylesheet"/.test(l));
  const early = links.filter((l) => !styles.includes(l));
  if (!html.includes("<!--preload-->") || !html.includes("</head>")) throw new Error("the template has no <!--preload--> or </head>");
  return html
    .replace("<!--preload-->", () => [...early, "<!--preload-->"].join("\n    "))
    .replace("</head>", () => `${styles.map((l) => `  ${l}\n  `).join("")}</head>`);
}

/** The page with its own tab title (the one its useDocumentTitle sets), so a prerendered page never wears the landing's. */
export function withTitle(html: string, title: string): string {
  const tag = /<title>[^<]*<\/title>/;
  if (!tag.test(html)) throw new Error("the template has no <title>");
  const text = title.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return html.replace(tag, () => `<title>${text}</title>`);
}

/** Every page with its own chunk, by the HTML file static.ts sends for it (pageFile in src/shared/routes.ts), and what each prerenders. */
export const ROUTE_PAGES: readonly { file: string; chunk: string; prerender?: { path: string; title: string; fonts?: readonly string[] } }[] = [
  // Its loading state is fixed words (the five terms and the latency hint), never a value it has not read.
  { file: "status.html", chunk: "src/pages/status-page.tsx", prerender: { path: paths.status(), title: "Status · Covered" } },
  // The recorded run ships with the app: its first second is the same for everyone, so it is honest HTML.
  { file: "replay-recorded.html", chunk: "src/pages/replay-page.tsx", prerender: { path: paths.replay(DEMO_RUN_ID), title: "Replay · Simulated run · Covered", fonts: ["dm-mono-latin-400-normal"] } },
  { file: "replay.html", chunk: "src/pages/replay-page.tsx" },
  { file: "board.html", chunk: "src/pages/board-page.tsx" },
  { file: "sign-in.html", chunk: "src/pages/sign-in-page.tsx" },
  { file: "invite.html", chunk: "src/pages/invite-page.tsx" },
  { file: "try.html", chunk: "src/tryit/try-card-page.tsx" },
  { file: "try-run.html", chunk: "src/tryit/try-run-page.tsx" },
  { file: "receipt.html", chunk: "src/tryit/receipt-page.tsx" },
  // Fixed words, the same for everyone: honest HTML that reads without JavaScript.
  { file: "docs.html", chunk: "src/pages/doc-page.tsx", prerender: { path: paths.docs(), title: "Docs · Covered" } },
  { file: "privacy.html", chunk: "src/pages/doc-page.tsx", prerender: { path: paths.privacy(), title: "Privacy · Covered" } },
  { file: "terms.html", chunk: "src/pages/doc-page.tsx", prerender: { path: paths.terms(), title: "Terms · Covered" } },
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dist = join(ROOT, "dist", "web");
  const ssr = join(ROOT, "dist", "web-ssr");
  const entry = readdirSync(ssr).find((f) => /^entry-server\.m?js$/.test(f));
  if (!entry) throw new Error("dist/web-ssr/entry-server.js is missing: run the server build first");
  const { render } = (await import(pathToFileURL(join(ssr, entry)).href)) as { render: (path: string) => Promise<string> };
  const assets = readdirSync(join(dist, "assets"));
  const manifest = JSON.parse(readFileSync(join(dist, ".vite", "manifest.json"), "utf8")) as Manifest;
  const template = readFileSync(join(dist, "index.html"), "utf8");
  const sheet = (a: string) => readFileSync(join(dist, "assets", a), "utf8");
  const entryCss = linkedStylesheets(template).map(sheet).join(" ");
  const entryFile = /<script\b[^>]*\bsrc="\/assets\/([^"]+)"/.exec(template)?.[1];
  if (!entryFile) throw new Error("dist/web/index.html names no entry script");
  const leaked = forbiddenInEntry(readFileSync(join(dist, "assets", entryFile), "utf8"), entryCss);
  if (leaked.length) throw new Error(`Board-only code is in the landing's entry chunk: ${leaked.join(", ")}`);

  /** One page's HTML: its prerendered markup (none for a shell) and its head links. */
  const page = async (pre: { path: string; title?: string; fonts?: readonly string[] } | null, routeLinks: string): Promise<string> => {
    // The replay's first frame sets its times in DM Mono: found only once the CSS applied, it swapped in late (a relayout).
    const fonts = fontPreloads(assets, pre?.fonts);
    const path = pre?.path ?? null;
    const markup = path === null ? "" : await render(path);
    // The markup and the CSS must come from one build: a class the CSS lacks would paint unstyled until hydration.
    const css = [entryCss, ...linkedStylesheets(routeLinks).map(sheet)].join(" ");
    const missing = missingClasses(markup, css);
    if (missing.length) throw new Error(`prerendered classes of ${path} missing from its CSS: ${missing.join(", ")}`);
    const built = buildPages(placeRouteHead(template, routeLinks), markup, fonts).landing;
    const html = pre?.title ? withTitle(built, pre.title) : built;
    // The page's CSP allows no inline script or style element.
    if (/<script\b(?![^>]*\ssrc=)/i.test(html) || /<style\b/i.test(html)) throw new Error(`${path ?? "a shell"} holds an inline script or style element, which the CSP refuses`);
    return html;
  };

  const out: [string, string][] = [["index.html", await page({ path: "/", fonts: ["dm-mono-latin-400-normal"] }, "")], ["app.html", await page(null, "")]];
  for (const r of ROUTE_PAGES) out.push([r.file, await page(r.prerender ?? null, routeHead(manifest, r.chunk))]);
  for (const [file, html] of out) writeFileSync(join(dist, file), html);
  console.log(`prerender: ${out.map(([file, html]) => `${file} ${Math.round(html.length / 1024)} kB`).join(", ")}`);
}
