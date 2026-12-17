import { useEffect, type ReactNode } from "react";
import { takeNavigationFocus } from "../router";
import { ProofLine } from "./proof-line";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/**
 * Every page: skip link, proof line, header, one main, footer. A loading frame has no footer yet: the content that arrives
 * would push it down, and a footer moving in view is a layout shift (Lighthouse measured CLS 0.55 on the replay).
 */
export function PageFrame({ children, loading = false, account }: { children: ReactNode; loading?: boolean; account?: ReactNode }) {
  useEffect(() => { takeNavigationFocus(loading); }, [loading]);
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <ProofLine />
      <SiteHeader account={account} />
      <main id="main" tabIndex={-1} data-loading={loading ? "" : undefined}>{children}</main>
      {loading ? null : <SiteFooter />}
    </>
  );
}
