import { paths } from "@shared/routes";

/**
 * False in a build made with VITE_STATIC_SITE=1: the web pages alone, with no API behind them (the Vercel preview, owner
 * 2026-12-12). Such a build never links to, calls, or pretends to show what needs Covered's server. Read at call time,
 * so a test can switch it.
 */
export function hasServer(): boolean {
  return import.meta.env.VITE_STATIC_SITE !== "1";
}

/**
 * Where Covered's server runs, for a build without one (owner, 2026-12-12: the Vercel copy sends people to the server to
 * take the call). VITE_TRY_ORIGIN must be a plain https origin, a trailing slash allowed; anything else counts as none.
 * A build with its own server ignores it.
 */
export function serverOrigin(): string | null {
  if (hasServer()) return null;
  const raw = import.meta.env.VITE_TRY_ORIGIN;
  if (typeof raw !== "string" || raw === "") return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Where "Take the call yourself" goes: this site's Try it, the server's elsewhere, or nowhere yet (null). */
export function tryHref(): string | null {
  if (hasServer()) return paths.try();
  const origin = serverOrigin();
  return origin ? `${origin}${paths.try()}` : null;
}
