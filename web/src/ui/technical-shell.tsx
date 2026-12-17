import { useEffect, useState, type ReactNode } from "react";
import s from "../board/panels.module.css";

const readOpen = (key: string): boolean => {
  try { return sessionStorage.getItem(key) === "1"; } catch { return false; }
};

/**
 * The "Technical details" disclosure shared by the Board and the receipt: closed by default, `data-technical` so the
 * plain-language rules allow ids and tool names inside it, and it remembers being open for the session under the
 * caller's key. Every first render is closed (server and hydration agree); the stored state is restored after mount.
 * `forceOpen` opens it (a link into one of its rows).
 */
export function TechnicalShell({ storageKey, forceOpen = false, children }: { storageKey: string; forceOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (readOpen(storageKey)) setOpen(true); }, [storageKey]);
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  return (
    <details className={s.technical} data-technical="" open={open}
      onToggle={(e) => {
        const o = e.currentTarget.open;
        setOpen(o);
        try { sessionStorage.setItem(storageKey, o ? "1" : "0"); } catch { /* storage off: the page forgets */ }
      }}>
      <summary>Technical details</summary>
      <div className={s.technicalBody}>{children}</div>
    </details>
  );
}
