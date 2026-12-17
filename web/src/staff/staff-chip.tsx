import { paths } from "@shared/routes";
import { Link, usePathname } from "../router";
import { Avatar } from "../ui/avatar";
import { STAFF_SIGN_IN } from "../ui/site-header";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./staff.module.css";
import { useStaffSession } from "./use-staff-session";

/** The header's signed-in chip (spec §3.6). Its box is always the same size, so the header never moves when it fills in. */
export function StaffChip({ fetchImpl }: { fetchImpl?: typeof fetch }) {
  const { state } = useStaffSession(fetchImpl);
  const here = usePathname();
  return (
    <span className={s.chip} data-state={state.kind}>
      {state.kind === "signed_in" ? (
        <Link href={paths.signIn()} aria-label={`Signed in as ${cleanUntrusted(state.session.name, 40)}`} className={s.chipLink}>
          <Avatar name={state.session.name} size="sm" tone="good" />
          <span className={s.chipName}><UntrustedText text={state.session.name} max={20} /></span>
        </Link>
      ) : state.kind === "signed_out" || state.kind === "unreachable" ? (
        <Link href={paths.signIn(here)} className={s.chipLink}>{STAFF_SIGN_IN}</Link>
      ) : null}
    </span>
  );
}
