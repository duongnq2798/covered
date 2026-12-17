import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { cx } from "../lib/format";
import { Link } from "../router";
import { hasServer } from "../site";
import { Mark } from "./glyph";
import s from "./site-footer.module.css";

/** The one cookie sentence (ruling M7): the footer, the landing and the sign-in screens say exactly this. */
export const PRIVACY_FACT = "No trackers · One cookie, only when staff sign in.";

/** Light footer on `--sunken`; the credit is text only (no third-party logo, spec §2.4). */
export function SiteFooter() {
  return (
    <footer className={s.footer}>
      <div className={cx("frame", s.grid)}>
        <div className={s.brand}>
          <span className={s.wordmark}><Mark /><span data-wordmark="">Covered</span></span>
          <p>Covered is a phone line for home-care agencies. A caregiver calls in sick; Covered phones the right replacements at once and books the first yes.</p>
        </div>
        <nav className={s.col} aria-label="Product">
          <h2>Product</h2>
          <ul>
            <li><a href="/#how-it-works">How it works</a></li>
            <li><Link href={paths.replay(DEMO_RUN_ID)}>Simulated run</Link></li>
          </ul>
        </nav>
        <nav className={s.col} aria-label="Proof">
          <h2>Proof</h2>
          <ul>
            {hasServer() ? (
              <>
                <li><Link href={paths.status()}>Status</Link></li>
                <li><Link href={paths.signIn()}>Staff sign-in</Link></li>
              </>
            ) : null}
            <li><a href="/fonts/OFL-geist.txt">Font licenses (SIL OFL)</a></li>
          </ul>
        </nav>
        <p className={s.facts}>Built on Twilio ConversationRelay · {PRIVACY_FACT}</p>
      </div>
    </footer>
  );
}
