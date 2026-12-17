import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { REPO_URL } from "../landing/evidence";
import { cx } from "../lib/format";
import { Link } from "../router";
import { hasServer } from "../site";
import { Mark } from "./glyph";
import s from "./site-footer.module.css";

/** The one cookie sentence (ruling M7): the footer, the landing and the sign-in screens say exactly this. */
export const PRIVACY_FACT = "No trackers · One cookie, only when staff sign in.";

/** The licences of the self-hosted fonts, as web/scripts/fonts.ts copies them into /fonts. */
const FONT_LICENCES = ["schibsted-grotesk", "instrument-sans", "dm-mono"] as const;

/** The letter close, on the one dark band: a sign-off, the links, and what this site does with your visit. */
export function SiteFooter() {
  return (
    <footer className={cx("deep", s.footer)}>
      <div className={cx("frame", s.grid)}>
        <div className={s.letter}>
          <span className={s.wordmark}><Mark /><span data-wordmark="">Covered</span></span>
          <p className={s.sign}>Thanks for reading the receipts.</p>
          <p>Covered is a phone line for home-care agencies. A caregiver calls in sick; Covered phones the right replacements at once, books the first yes and writes down every step.</p>
        </div>
        <nav className={s.col} aria-label="Product">
          <h2>Product</h2>
          <ul>
            <li><a href="/#calls">The calls</a></li>
            <li><a href="/#tests">The tests</a></li>
            <li><Link href={paths.replay(DEMO_RUN_ID)}>Simulated run</Link></li>
            <li><Link href={paths.docs()}>Docs</Link></li>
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
            <li><a href={REPO_URL}>Code on GitHub (MIT)</a></li>
          </ul>
        </nav>
        <nav className={s.col} aria-label="Policies">
          <h2>Policies</h2>
          <ul>
            <li><Link href={paths.privacy()}>Privacy</Link></li>
            <li><Link href={paths.terms()}>Terms</Link></li>
          </ul>
        </nav>
        <p className={s.facts}>
          {`Twilio Voice AI Hackathon, Track 1 · Built on Twilio ConversationRelay · ${PRIVACY_FACT} Font licenses (SIL OFL): `}
          {FONT_LICENCES.map((f, i) => <span key={f}>{i > 0 ? ", " : ""}<a href={`/fonts/OFL-${f}.txt`}>{f.replaceAll("-", " ")}</a></span>)}
          {". Logos in “Built with” are their owners’ marks."}
        </p>
      </div>
    </footer>
  );
}
