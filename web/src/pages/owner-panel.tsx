import type { CreatedInvite, StaffListResponse } from "@shared/auth-api";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import s from "../staff/staff.module.css";
import { browserFetch } from "../staff/use-staff-session";
import { Avatar } from "../ui/avatar";
import { PillButton } from "../ui/pill";
import { UntrustedText } from "../ui/untrusted-text";

// Every name here was typed by a person: it reaches the screen only through UntrustedText.
type Made = { for: string; invite: CreatedInvite } | { error: string } | null;

/** Owners make invite links (ruling B8) and new sign-in links for someone who lost their device (spec §3.6 recovery). */
export function OwnerPanel({ fetchImpl = browserFetch, onSignedOut }: { fetchImpl?: typeof fetch; /** The server says this session is gone (401): the page shows its signed-out state. */ onSignedOut?: () => void }) {
  const nameId = useId();
  const [staff, setStaff] = useState<StaffListResponse["staff"] | "failed" | null>(null);
  const [made, setMade] = useState<Made>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [signedOut, setSignedOut] = useState(false);
  const goneRef = useRef(onSignedOut); // the caller's callback may be a new function every render: it must not restart the fetch
  goneRef.current = onSignedOut;
  const sessionEnded = () => { setSignedOut(true); goneRef.current?.(); };
  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        const res = await fetchImpl("/api/auth/staff", { credentials: "same-origin" });
        if (gone) return;
        if (res.status === 401) return sessionEnded();
        const body = (await res.json().catch(() => null)) as Partial<StaffListResponse> | null;
        setStaff(res.ok && body && Array.isArray(body.staff) ? body.staff : "failed");
      } catch {
        if (!gone) setStaff("failed");
      }
    })();
    return () => { gone = true; };
  }, [fetchImpl, refresh]);

  const make = async (body: { name: string; role: string } | { staffId: string }, label: string) => {
    setCopied(null);
    try {
      const res = await fetchImpl("/api/auth/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
      if (res.status === 401) return sessionEnded();
      const json = await res.json().catch(() => ({}));
      setMade(res.ok ? { for: label, invite: json as CreatedInvite } : { error: (json as { message?: string }).message ?? "Covered couldn't make the link." });
      setRefresh((n) => n + 1);
    } catch {
      setMade({ error: "Couldn't reach Covered. Try again." });
    }
  };
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    if (name) void make({ name, role: String(f.get("role") ?? "scheduler") }, name);
  };
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); setCopied("yes"); } catch { setCopied("no"); }
  };

  if (signedOut) return null;
  return (
    <section className={s.panel} aria-labelledby={`${nameId}-h`}>
      <h2 id={`${nameId}-h`}>Invite someone</h2>
      <form onSubmit={onSubmit} className={s.field}>
        <label htmlFor={nameId}>First name</label>
        <input id={nameId} name="name" required maxLength={60} autoComplete="off" />
        <fieldset className={s.roles}>
          <legend>They can</legend>
          <label><input type="radio" name="role" value="scheduler" defaultChecked /> Watch and confirm shifts</label>
          <label><input type="radio" name="role" value="owner" /> Also invite people</label>
        </fieldset>
        <PillButton type="submit" glyph="arrow">Make an invite link</PillButton>
      </form>
      <div role="status" aria-live="polite">
        {made && "invite" in made ? <p>A link for <UntrustedText text={made.for} max={40} /> is ready below. It works once, for 24 hours. Send it to <UntrustedText text={made.for} max={40} /> yourself.</p>
          : made ? <p>{made.error}</p> : null}
      </div>
      {made && "invite" in made ? (
        <div className={s.field}>
          {/* A secret link, not words: a read-only field keeps it out of the live region and out of the plain-words scan (src/words/plain-language.ts). */}
          <label htmlFor={`${nameId}-link`}>Invite link</label>
          <input id={`${nameId}-link`} className={s.link} data-copy-value="" readOnly value={made.invite.url} onFocus={(e) => e.currentTarget.select()} />
          <PillButton type="button" variant="secondary" glyph="arrow" onClick={() => copy(made.invite.url)}>Copy link</PillButton>
          {copied === "yes" ? <p className={s.note}>Copied.</p> : copied === "no" ? <p className={s.note}>Select the link above and copy it.</p> : null}
        </div>
      ) : null}
      <h2>People who can sign in</h2>
      {staff === null ? <p className={s.note}>Loading…</p> : staff === "failed" ? (
        <div role="alert">
          <p>Couldn't load the list. Try again.</p>
          <PillButton type="button" variant="secondary" onClick={() => { setStaff(null); setRefresh((n) => n + 1); }}>Try again</PillButton>
        </div>
      ) : (
        <ul className={s.people}>
          {staff.map((p) => (
            <li key={p.id}>
              <Avatar name={p.name} size="sm" />
              <UntrustedText text={p.name} max={40} />
              <span className={s.note}>{p.role === "owner" ? "Owner" : "Scheduler"} · {p.passkeys === 1 ? "1 passkey" : `${p.passkeys} passkeys`}</span>
              <PillButton type="button" variant="secondary" glyph="arrow" onClick={() => make({ staffId: p.id }, p.name)}>New sign-in link for <UntrustedText text={p.name} max={40} /></PillButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
