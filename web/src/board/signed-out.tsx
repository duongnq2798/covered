import { paths } from "@shared/routes";
import { PillLink } from "../ui/pill";
import { EmptyState } from "../ui/states";
import s from "./board.module.css";

/** The Board's outline with nothing in it: no names, no calls, no numbers, so it leaks nothing and reads as "a Board is here". */
function Ghost() {
  return (
    <div className={s.ghost} data-ghost="" aria-hidden="true">
      <div className={s.ghostShift} />
      {[0, 1, 2].map((i) => <div key={i} className={s.ghostRow} data-ghost-row="" />)}
    </div>
  );
}

/** Nobody is signed in (spec §3.5 gallery, §3.6): one sentence, one action, whom to ask. */
export function SignedOutBoard({ what, next }: { what: "Board" | "replay"; next: string }) {
  return (
    <div className={s.signedOut}>
      <Ghost />
      <div className={s.signedOutCard} data-card="">
        <EmptyState title={`Sign in to see this ${what}`} level={1}
          action={<PillLink href={paths.signIn(next)} glyph="arrow">Sign in with your passkey</PillLink>}>
          Only this agency's staff can open it; ask your agency owner for an invite.
        </EmptyState>
      </div>
    </div>
  );
}

/** Someone is signed in, but for another agency: said plainly, with no sign-in prompt (signing in again would not help). */
export function NotYours({ what }: { what: "Board" | "replay" }) {
  return (
    <div className="page-narrow">
      <EmptyState title={`This ${what} belongs to another agency`} level={1}>
        You are signed in, but this account can't see another agency's calls. Ask the owner of that agency to invite you.
      </EmptyState>
    </div>
  );
}
