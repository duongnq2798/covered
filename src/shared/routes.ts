// Page routes, shared by the server's SPA fallback (src/web/static.ts) and the web router, so they cannot disagree.

export type PageRoute =
  | { name: "landing" }
  | { name: "board"; campaignId: string }
  | { name: "replay"; campaignId: string }
  | { name: "status" }
  | { name: "signIn" }
  | { name: "invite"; token: string }
  | { name: "try" }
  | { name: "tryRun"; runId: string }
  | { name: "receipt"; runId: string }
  | { name: "docs" }
  | { name: "privacy" }
  | { name: "terms" };

/** Engine campaign ids are `cmp_<uuid>`; the recorded landing run is `cmp_demo_run`. Nothing else may reach a page. */
export const CAMPAIGN_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** Invite tokens: 32 random bytes, base64url (src/staff/tokens.ts). */
export const INVITE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Try it run ids: 16 random bytes, base64url (22 characters). */
export const RUN_ID = /^[A-Za-z0-9_-]{22}$/;

interface PageDef {
  readonly name: PageRoute["name"];
  /** Matches the normalized path; group 1 is the route's one parameter, when it has one. */
  readonly pattern: RegExp;
  /** The path of this page (the parameter is ignored by routes without one). */
  readonly path: (param: string) => string;
  readonly param?: { readonly key: "campaignId" | "token" | "runId"; readonly valid: RegExp };
}

/** The one definition of every page: matchPage, paths and the server fallback's tests all derive from it. */
export const PAGE_DEFS: readonly PageDef[] = [
  { name: "landing", pattern: /^\/$/, path: () => "/" },
  { name: "status", pattern: /^\/status$/, path: () => "/status" },
  { name: "signIn", pattern: /^\/sign-in$/, path: () => "/sign-in" },
  { name: "board", pattern: /^\/board\/([^/]+)$/, path: (id) => `/board/${id}`, param: { key: "campaignId", valid: CAMPAIGN_ID } },
  { name: "replay", pattern: /^\/campaigns\/([^/]+)\/replay$/, path: (id) => `/campaigns/${id}/replay`, param: { key: "campaignId", valid: CAMPAIGN_ID } },
  { name: "invite", pattern: /^\/invite\/([^/]+)$/, path: (t) => `/invite/${t}`, param: { key: "token", valid: INVITE_TOKEN } },
  { name: "try", pattern: /^\/try$/, path: () => "/try" },
  { name: "tryRun", pattern: /^\/try\/([^/]+)$/, path: (id) => `/try/${id}`, param: { key: "runId", valid: RUN_ID } },
  { name: "receipt", pattern: /^\/r\/([^/]+)$/, path: (id) => `/r/${id}`, param: { key: "runId", valid: RUN_ID } },
  { name: "docs", pattern: /^\/docs$/, path: () => "/docs" },
  { name: "privacy", pattern: /^\/privacy$/, path: () => "/privacy" },
  { name: "terms", pattern: /^\/terms$/, path: () => "/terms" },
];

export function matchPage(pathname: string): PageRoute | null {
  const p = pathname === "" ? "/" : pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  for (const def of PAGE_DEFS) {
    const m = def.pattern.exec(p);
    if (!m) continue;
    if (!def.param) return { name: def.name } as PageRoute;
    if (def.param.valid.test(m[1]!)) return { name: def.name, [def.param.key]: m[1]! } as PageRoute;
  }
  return null;
}

const pathOf = (name: PageRoute["name"]) => PAGE_DEFS.find((d) => d.name === name)!.path;

/** Where sign-in may send someone back to: a page of this site that is not sign-in itself; anything else is null. */
export function safeNext(raw: string | null): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  const route = matchPage(raw.split(/[?#]/)[0]!);
  return route && route.name !== "signIn" ? raw : null;
}

export const paths = {
  landing: (): string => pathOf("landing")(""),
  board: (campaignId: string): string => pathOf("board")(campaignId),
  replay: (campaignId: string): string => pathOf("replay")(campaignId),
  status: (): string => pathOf("status")(""),
  signIn: (next?: string): string => (next ? `${pathOf("signIn")("")}?next=${encodeURIComponent(next)}` : pathOf("signIn")("")),
  invite: (token: string): string => pathOf("invite")(token),
  try: (): string => pathOf("try")(""),
  tryRun: (runId: string): string => pathOf("tryRun")(runId),
  receipt: (runId: string): string => pathOf("receipt")(runId),
  docs: (): string => pathOf("docs")(""),
  privacy: (): string => pathOf("privacy")(""),
  terms: (): string => pathOf("terms")(""),
};

/** The recorded run's id (same as recorded-run.ts's DEMO_RUN_ID; this file imports nothing). */
const RECORDED_RUN = "cmp_demo_run";

/**
 * The HTML file the server sends for a page (web/scripts/prerender.ts writes each one). "/", /status and the recorded
 * replay are prerendered; every page that has its own chunk preloads it (<link rel="modulepreload">); an unknown path
 * gets app.html, the bare shell.
 */
export function pageFile(route: PageRoute | null): string {
  if (!route) return "app.html";
  switch (route.name) {
    case "landing": return "index.html";
    case "replay": return route.campaignId === RECORDED_RUN ? "replay-recorded.html" : "replay.html";
    case "signIn": return "sign-in.html";
    case "board": case "status": case "invite": case "try": case "docs": case "privacy": case "terms": return `${route.name}.html`;
    case "tryRun": return "try-run.html";
    case "receipt": return "receipt.html";
    default: { const unreachable: never = route; return unreachable; }
  }
}
