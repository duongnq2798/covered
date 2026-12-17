import type { InviteInfo } from "@shared/auth-api";
import { paths } from "@shared/routes";
import { useEffect, useState } from "react";
import { clockTime } from "../lib/format";
import { useDocumentTitle } from "../lib/use-document-title";
import { Link } from "../router";
import { enroll, passkeysSupported, type CeremonyOutcome } from "../staff/ceremony";
import s from "../staff/staff.module.css";
import { useFocusHeadingOnChange } from "../staff/use-focus-heading";
import { browserFetch } from "../staff/use-staff-session";
import { PageFrame } from "../ui/page-frame";
import { PillButton } from "../ui/pill";
import { ErrorBox, Skeleton } from "../ui/states";
import { Glyph } from "../ui/glyph";
import { UntrustedText } from "../ui/untrusted-text";

type Load = { kind: "loading" } | { kind: "open"; invite: InviteInfo } | { kind: "dead"; title: string } | { kind: "network" };
const DEAD: Record<string, string> = {
  invite_expired: "This invite link has expired",
  invite_used: "This invite link has already been used",
  invite_unknown: "This invite link isn't one Covered made",
};

export function InvitePage({ token, fetchImpl = browserFetch, ceremony = { enroll, supported: passkeysSupported } }: {
  token: string; fetchImpl?: typeof fetch; ceremony?: { enroll: (t: string) => Promise<CeremonyOutcome>; supported: () => boolean };
}) {
  useDocumentTitle("Your invite");
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [outcome, setOutcome] = useState<CeremonyOutcome | "waiting" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    fetchImpl(`/api/auth/invite/${encodeURIComponent(token)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as (InviteInfo & { error?: string }) | null;
        if (gone) return;
        if (res.ok && body && typeof body.name === "string") return setLoad({ kind: "open", invite: body });
        if (body?.error && DEAD[body.error]) return setLoad({ kind: "dead", title: DEAD[body.error]! });
        setLoad({ kind: "network" });
      })
      .catch(() => { if (!gone) setLoad({ kind: "network" }); });
    return () => { gone = true; };
  }, [token, fetchImpl, attempt]);

  const said = outcome && outcome !== "waiting" ? outcome : null;
  const screen = said?.kind === "refused" && DEAD[said.error] ? "dead"
    : said?.kind === "signed_in" ? "signed_in"
    : load.kind === "loading" ? "loading"
    : load.kind === "network" || said?.kind === "network" ? "network"
    : load.kind === "dead" ? "dead"
    : !ceremony.supported() || said?.kind === "unsupported" ? "unsupported" : "open";
  const arm = useFocusHeadingOnChange(screen);
  // The token is spent once the passkey exists: reloading must not show "already used" to someone who just signed in.
  useEffect(() => { if (said?.kind === "signed_in") window.history.replaceState(null, "", paths.signIn()); }, [said?.kind]);

  const create = async () => {
    if (outcome === "waiting") return;
    arm();
    setOutcome("waiting");
    setOutcome(await ceremony.enroll(token));
  };

  let body;
  // A refused recovery invite is 410 invite_expired (Task 5): the same plain page as an expired invite.
  if (said?.kind === "refused" && DEAD[said.error]) {
    body = <Dead title={DEAD[said.error]!} />;
  } else if (said?.kind === "signed_in") {
    body = (
      <>
        <h1>You're signed in, <UntrustedText text={said.session.name} max={40} /></h1>
        <p className={s.what}>Your passkey is saved on this device. Next time, open Covered and choose “Sign in with your passkey”.</p>
        <Link href={paths.landing()}>Go to the home page</Link>
      </>
    );
  } else if (load.kind === "loading") {
    body = <><h1>Your invite</h1><Skeleton label="Checking this invite" lines={3} /></>;
  } else if (load.kind === "network" || said?.kind === "network") {
    body = <><h1>Your invite</h1><ErrorBox title="Couldn't reach Covered" hint="The link still works: try again, and if it keeps failing, ask your agency owner." code="invite_unreachable" onRetry={() => { setOutcome(null); setLoad({ kind: "loading" }); setAttempt((n) => n + 1); }} /></>;
  } else if (load.kind === "dead") {
    body = <Dead title={load.title} />;
  } else if (!ceremony.supported() || said?.kind === "unsupported") {
    body = <><h1>This browser can't use passkeys</h1><p className={s.what}>Open this same link in a current Chrome, Safari, Edge or Firefox, or on your phone. It works until {clockTime(load.invite.expiresAt, Intl.DateTimeFormat().resolvedOptions().timeZone)}.</p></>;
  } else {
    const waiting = outcome === "waiting";
    // Spec §3.6: a single card. Who invited you, three short ticks, one button, "Works once, expires …" in small print.
    body = (
      <div className={s.card} data-card="">
        <p className={s.note}>{load.invite.invitedBy ? <><UntrustedText text={load.invite.invitedBy} max={40} />{" invited you to Covered"}</> : "Your agency invited you to Covered"}</p>
        <h1>{load.invite.recovery ? "A new passkey for " : "Welcome, "}<UntrustedText text={load.invite.name} max={40} /></h1>
        <ul className={s.ticks} aria-label="Before you start">
          {inviteTicks(load.invite.role).map((t) => <li key={t}><Glyph name="check" size={18} />{t}</li>)}
        </ul>
        <PillButton type="button" glyph="arrow" onClick={create} aria-disabled={waiting ? "true" : undefined}>
          {waiting ? "Waiting for your passkey…" : "Create your passkey"}
        </PillButton>
        <p role="status" aria-live="polite" className={s.note}>
          {said?.kind === "cancelled" ? "Cancelled. Nothing was saved; the link still works."
            : said?.kind === "refused" ? said.message
            : said?.kind === "already_registered" ? "This device already has a passkey for Covered." : ""}
        </p>
        {said?.kind === "already_registered" ? <Link href={paths.signIn()}>Sign in with your passkey</Link> : null}
        <p className={s.small}>{`Works once, expires ${clockTime(load.invite.expiresAt, Intl.DateTimeFormat().resolvedOptions().timeZone)}`}</p>
      </div>
    );
  }
  return <PageFrame><div className={s.page}>{body}</div></PageFrame>;
}

/** The three ticks (spec §3.6): what a passkey is, that nothing comes to your phone, what you will be able to do. */
export function inviteTicks(role: "owner" | "scheduler"): [string, string, string] {
  return [
    "A passkey is the lock you already use: your face, fingerprint or screen lock.",
    "Nothing is sent to your phone or email, and there is no password.",
    role === "owner" ? "You'll watch call-outs get covered, confirm bookings and invite your staff." : "You'll watch call-outs get covered and confirm bookings.",
  ];
}

/** Every error card (spec §3.6): one sentence, one action, whom to ask. */
function Dead({ title }: { title: string }) {
  return (
    <div className={s.card} data-card="">
      <h1>{title}</h1>
      <p className={s.what}>Ask your agency owner for a new invite.</p>
      <Link href={paths.signIn()}>I already have a passkey: sign in</Link>
    </div>
  );
}
