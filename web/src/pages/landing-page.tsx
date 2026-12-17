import type { ReactNode } from "react";
import { Hero } from "../landing/hero";
import { LandingSections } from "../landing/sections";
import { demoRun } from "../runs/demo-run";
import { LANDING_TITLE, useDocumentTitle } from "../lib/use-document-title";
import { PageFrame } from "../ui/page-frame";

export function LandingPage({ liveLine }: { liveLine?: ReactNode }) {
  useDocumentTitle(LANDING_TITLE); // coming back from another page restores it
  return (
    <PageFrame>
      <Hero run={demoRun} liveLine={liveLine} />
      <LandingSections run={demoRun} />
    </PageFrame>
  );
}
