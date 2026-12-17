import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { ReactNode } from "react";
import { cx } from "../lib/format";
import { Link, usePathname } from "../router";
import { hasServer } from "../site";
import { Mark } from "./glyph";
import s from "./site-header.module.css";

/** The account chip's signed-out label (staff-chip.tsx): the header holds its width, so both must be this one string. */
export const STAFF_SIGN_IN = "Staff sign-in";

export function SiteHeader({ account }: { account?: ReactNode }) {
  const pathname = usePathname();
  const current = (href: string) => (pathname === href ? "page" : undefined);
  return (
    <header className={s.header}>
      <div className={cx("frame", s.row)}>
        <Link href="/" className={s.brand} aria-label="Covered, home">
          <Mark />
          <span aria-hidden="true">Covered</span>
        </Link>
        <nav className={s.nav} aria-label="Main">
          <ul>
            <li className={s.hideNarrow}><a href="/#how-it-works">How it works</a></li>
            <li><Link href={paths.replay(DEMO_RUN_ID)} aria-current={current(paths.replay(DEMO_RUN_ID))}>Simulated run</Link></li>
            {hasServer() ? <li><Link href={paths.status()} aria-current={current(paths.status())}>Status</Link></li> : null}
          </ul>
        </nav>
        {account ? (
          // The chip's slot is never narrower than its signed-out label: an invisible copy holds that width while the chip
          // is still checking, and in a loading frame before the chip's code exists, so the nav never moves (Lighthouse CLS 0).
          <div className={s.account} data-account="">
            <span className={s.sizer} data-sizer="" aria-hidden="true">{STAFF_SIGN_IN}</span>
            {account}
          </div>
        ) : null}
      </div>
    </header>
  );
}
