const FLAG = "covered:chunk-reloaded";

interface Flag { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** A second failure inside this window follows a reload that did not help: show the designed error instead of looping. */
export const RELOAD_WINDOW_MS = 10_000;

/**
 * A page's code failed to load (offline, or a deploy replaced the files this page names). Reload to pick up the
 * current files; the time of the last reload in sessionStorage stops an immediate second failure from looping, and
 * expires, so a later deploy in the same tab can still recover. Storage that cannot be used means no reload.
 */
export function reloadOnceOnPreloadError(event: { preventDefault(): void }, storage: Flag, reload: () => void, online = true, now = Date.now()): void {
  // Offline, a reload only swaps the page for the browser's own error page: leave the designed error in place.
  if (!online) return;
  try {
    const last = Number(storage.getItem(FLAG));
    if (Number.isFinite(last) && last > 0 && now - last < RELOAD_WINDOW_MS) return;
    storage.setItem(FLAG, String(now));
  } catch {
    return;
  }
  event.preventDefault();
  reload();
}
