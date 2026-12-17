import { matchPage } from "@shared/routes";
import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

const NAVIGATE = "covered:navigate";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(NAVIGATE, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(NAVIGATE, onChange);
  };
}

/** The path being prerendered (and hydrated), given once by <App>: every reader agrees with it, the header's nav included. */
export const ServerPath = createContext("/");

/** The current pathname. On the server and during hydration it is the prerendered path (`serverPath`, else <App>'s). */
export function usePathname(serverPath?: string): string {
  const rendered = useContext(ServerPath);
  return useSyncExternalStore(subscribe, () => window.location.pathname, () => serverPath ?? rendered);
}

// After an in-app page change focus moves to <main> (WCAG 2.4.3). A lazy page mounts its own <main> later, so the claim
// stays open until a settled (non-loading) frame has taken it.
let focusClaim = false;

function focusMain(): HTMLElement | null {
  const main = document.getElementById("main");
  main?.focus({ preventScroll: true });
  return main;
}

/** Called by a frame when it mounts: takes the pending focus move, if any. A loading frame keeps the claim open. */
export function takeNavigationFocus(loading: boolean): void {
  if (!focusClaim) return;
  focusMain();
  if (!loading) focusClaim = false;
}

/** Call once, in the app root. Moves focus to <main> when the pathname changes after the first render; a hash change or the first load does not. */
export function useFocusMainOnNavigate(pathname: string): void {
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    focusClaim = true;
    const main = focusMain();
    if (main && !main.hasAttribute("data-loading")) focusClaim = false;
  }, [pathname]);
}

export function navigate(href: string): void {
  window.history.pushState(null, "", href);
  window.dispatchEvent(new Event(NAVIGATE));
  try { window.scrollTo(0, 0); } catch { /* not every test DOM implements scrolling */ }
}

/** Plain left clicks on links to our own pages stay in the app; everything else is the browser's. */
export function isClientNavigable(e: MouseEvent<HTMLAnchorElement>, href: string): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const target = e.currentTarget.getAttribute("target");
  if (target && target !== "_self") return false;
  if (!href.startsWith("/") || href.startsWith("//") || href.includes("#")) return false;
  return matchPage(href.split("?")[0]!) !== null;
}

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...rest}
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented && isClientNavigable(e, href)) {
          e.preventDefault();
          navigate(href);
        }
      }}
    />
  );
}
