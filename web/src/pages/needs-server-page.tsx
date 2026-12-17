import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { useDocumentTitle } from "../lib/use-document-title";
import { usePathname } from "../router";
import { serverOrigin } from "../site";
import { PageFrame } from "../ui/page-frame";
import { PillLink } from "../ui/pill";

/**
 * A page that needs the API, in a build that has none (site.ts): says so, and offers what works without it. When the
 * build knows where Covered's server runs, it also offers the same page there.
 */
export function NeedsServerPage() {
  useDocumentTitle("Needs the server · Covered");
  const pathname = usePathname();
  const origin = serverOrigin();
  return (
    <PageFrame>
      <div className="page-narrow">
        <h1>This page needs Covered's server</h1>
        <p>This site is a preview of Covered's web pages, without its server. The status page, staff sign-in and live Boards come with the server.</p>
        {origin ? <p><PillLink href={`${origin}${pathname}`} glyph="arrow">Open this page on Covered's server</PillLink></p> : null}
        <p><PillLink href={paths.replay(DEMO_RUN_ID)} glyph="arrow" variant={origin ? "secondary" : "primary"}>Watch the simulated run</PillLink></p>
      </div>
    </PageFrame>
  );
}
