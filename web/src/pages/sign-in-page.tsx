import { paths, safeNext } from "@shared/routes";
import { useState } from "react";
import { useDocumentTitle } from "../lib/use-document-title";
import { navigate, Link } from "../router";
import { passkeysSupported, signIn, type CeremonyOutcome } from "../staff/ceremony";
import s from "../staff/staff.module.css";
import { useFocusHeadingOnChange } from "../staff/use-focus-heading";
import { browserFetch, useStaffSession } from "../staff/use-staff-session";
import { Avatar } from "../ui/avatar";
import { PageFrame } from "../ui/page-frame";
import { PillButton } from "../ui/pill";
import { ErrorBox, Skeleton } from "../ui/states";
import { UntrustedText } from "../ui/untrusted-text";
import { OwnerPanel } from "./owner-panel";

export const PASSKEY_SENTENCE = "A passkey is the same lock you use to open your phone or computer: your face, your fingerprint or your screen lock. There is no password to remember and nothing is sent to you.";
const ROLE_WORD = { owner: "Owner", scheduler: "Scheduler" } as const;
type Phase = "ready" | "waiting" | CeremonyOutcome["kind"];

export function SignInPage({ fetchImpl, ceremony = { signIn, supported: passkeysSupported } }: {
  fetchImpl?: typeof fetch; ceremony?: { signIn: () => Promise<CeremonyOutcome>; supported: () => boolean };
}) {
  useDocumentTitle("Sign in");
  const { state, set, reload } = useStaffSession(fetchImpl);
  const [phase, setPhase] = useState<Phase>("ready");
  const [refusal, setRefusal] = useState<Extract<CeremonyOutcome, { kind: "refused" }> | null>(null);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const next = typeof window === "undefined" ? null : safeNext(new URLSearchParams(window.location.search).get("next"));

  const screen = state.kind === "checking" ? "checking"
    : state.kind === "unreachable" || phase === "network" ? "unreachable"
    : state.kind === "signed_in" ? "signed_in"
    : state.kind === "off" ? "off"
    : !ceremony.supported() || phase === "unsupported" ? "unsupported" : "ready";
  const arm = useFocusHeadingOnChange(screen);

  const start = async () => {
    if (phase === "waiting") return;
    arm();
    setPhase("waiting");
    const out = await ceremony.signIn();
    setRefusal(out.kind === "refused" ? out : null);
    if (out.kind === "signed_in") {
      set({ kind: "signed_in", session: out.session });
      if (next) navigate(next);
    }
    setPhase(out.kind);
  };
  const signOut = async () => {
    arm();
    setSignOutFailed(false);
    const res = await (fetchImpl ?? browserFetch)("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", credentials: "same-origin" }).catch(() => null);
    if (!res || !res.ok) return setSignOutFailed(true);
    setPhase("ready");
    reload();
  };

  let body;
  if (state.kind === "checking") {
    body = <><h1>Sign in</h1><Skeleton label="Checking your sign-in" lines={3} /></>;
  } else if (state.kind === "unreachable" || phase === "network") {
    body = <><h1>Sign in</h1><ErrorBox title="Couldn't reach Covered" hint="Try again, and if it keeps failing, ask your agency owner." code="auth_unreachable" onRetry={() => { setPhase("ready"); reload(); }} /></>;
  } else if (state.kind === "signed_in") {
    body = (
      <>
        <h1>You're signed in, <UntrustedText text={state.session.name} max={40} /></h1>
        <p className={s.who}><Avatar name={state.session.name} tone="good" /><span><UntrustedText text={state.session.name} max={40} /><br /><span className={s.note}>{ROLE_WORD[state.session.role]}</span></span></p>
        {next ? <Link href={next}>Go back to where you were</Link> : <Link href={paths.landing()}>Go to the home page</Link>}
        <PillButton type="button" variant="secondary" glyph="arrow" onClick={signOut}>Sign out</PillButton>
        <p role="status" aria-live="polite" className={s.note}>{signOutFailed ? "Couldn't sign you out. You are still signed in. Try again." : ""}</p>
        {state.session.role === "owner" ? <OwnerPanel fetchImpl={fetchImpl} onSignedOut={() => { setSignOutFailed(false); reload(); }} /> : null}
      </>
    );
  } else if (state.kind === "off") {
    body = <><h1>Sign-in is off on this server</h1><p className={s.what}>This copy of Covered runs without staff accounts. Nothing here needs a sign-in.</p></>;
  } else if (!ceremony.supported() || phase === "unsupported") {
    body = (
      <>
        <h1>This browser can't use passkeys</h1>
        <p className={s.what}>Open this page in a current Chrome, Safari, Edge or Firefox, or on your phone. {PASSKEY_SENTENCE}</p>
      </>
    );
  } else {
    const waiting = phase === "waiting";
    body = (
      <>
        <h1>Sign in</h1>
        <p className={s.what}>{PASSKEY_SENTENCE}</p>
        <PillButton type="button" glyph="arrow" onClick={start} aria-disabled={waiting ? "true" : undefined}>
          {waiting ? "Waiting for your passkey…" : "Sign in with your passkey"}
        </PillButton>
        <p role="status" aria-live="polite" className={s.note}>
          {phase === "cancelled" ? "Sign-in was cancelled. Nothing changed."
            : phase === "refused" && refusal?.error === "passkey_unknown" ? "Covered doesn't know this passkey; ask your agency owner for a new invite."
            : phase === "refused" ? (refusal?.message ?? "")
            : ""}
        </p>
        <p className={s.note}>New here? Ask your agency owner for an invite.</p>
      </>
    );
  }
  return <PageFrame><div className={s.page}>{body}</div></PageFrame>;
}
