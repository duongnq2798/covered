import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { ReactNode } from "react";
import { cx } from "../lib/format";
import { Link, usePathname } from "../router";
import { hasServer } from "../site";
import { DemoVideo } from "./demo-video";
import { Mark } from "./glyph";
import s from "./site-header.module.css";

/** The account chip's signed-out label (staff-chip.tsx): the header holds its width, so both must be this one string. */
export const STAFF_SIGN_IN = "Staff sign-in";

export function SiteHeader({ account, videoId }: { account?: ReactNode; videoId?: string | null }) {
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
            <li className={s.hideNarrow}><a href="/#calls">The calls</a></li>
            <li className={s.hideNarrow}><a href="/#tests">The tests</a></li>
            <li><Link href={paths.replay(DEMO_RUN_ID)} aria-current={current(paths.replay(DEMO_RUN_ID))}>Simulated run</Link></li>
            <li className={s.hideNarrow}><Link href={paths.docs()} aria-current={current(paths.docs())}>Docs</Link></li>
            {hasServer() ? <li className={s.hideNarrow}><Link href={paths.status()} aria-current={current(paths.status())}>Status</Link></li> : null}
          </ul>
          {/* Drawn only once the demo video exists (site.ts DEMO_VIDEO_ID). */}
          <DemoVideo look="link" label="Watch demo" videoId={videoId} />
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
