import { matchPage, type PageRoute } from "@shared/routes";
import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from "react";
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { LandingPage } from "./pages/landing-page";
import { NeedsServerPage } from "./pages/needs-server-page";
import { NotFoundPage } from "./pages/not-found";
import { ServerPath, useFocusMainOnNavigate, usePathname } from "./router";
import { LiveLine } from "./status/live-line";
import { hasServer } from "./site";
import { PageFrame } from "./ui/page-frame";
import { ErrorBox, Skeleton } from "./ui/states";

/**
 * A route's page as its own chunk (route-level splitting), with `load()` to fetch that chunk ahead of the first render.
 * main.tsx and the prerenderer call it before rendering a prerendered page (/status, the recorded replay), so that render
 * draws the page itself, never the fallback, and hydrates the HTML as it was painted. Each mount picks once: a page that
 * mounted lazily stays the same component, so a later render never remounts it.
 */
function routePage<P extends object>(load: () => Promise<ComponentType<P>>) {
  let ready: ComponentType<P> | null = null;
  const fetchPage = () => load().then((page) => (ready = page));
  const Lazy = lazy(() => fetchPage().then((page) => ({ default: page })));
  function RoutePageComponent(props: P) {
    const [Page] = useState(() => ready ?? Lazy);
    return <Page {...props} />;
  }
  return Object.assign(RoutePageComponent, { load: fetchPage });
}

// The landing is prerendered and hydrates, so it stays in the entry chunk. Every other page is its own chunk.
const BoardPage = routePage(() => import("./pages/board-page").then((m) => m.BoardPage));
const ReplayPage = routePage(() => import("./pages/replay-page").then((m) => m.ReplayPage));
const StatusPage = routePage(() => import("./pages/status-page").then((m) => m.StatusPage));
const SignInPage = routePage(() => import("./pages/sign-in-page").then((m) => m.SignInPage));
const InvitePage = routePage(() => import("./pages/invite-page").then((m) => m.InvitePage));

const TryCardPage = routePage(() => import("./tryit/try-card-page").then((m) => m.TryCardPage));
const TryRunPage = routePage(() => import("./tryit/try-run-page").then((m) => m.TryRunPage));
const ReceiptPage = routePage(() => import("./tryit/receipt-page").then((m) => m.ReceiptPage));
// Docs, Privacy and Terms share one chunk: one layout, three texts.
const DocPage = routePage(() => import("./pages/doc-page").then((m) => m.DocPage));

const LOADERS: Record<Exclude<PageRoute["name"], "landing">, () => Promise<unknown>> = {
  board: BoardPage.load, replay: ReplayPage.load, status: StatusPage.load, signIn: SignInPage.load, invite: InvitePage.load,
  try: TryCardPage.load, tryRun: TryRunPage.load, receipt: ReceiptPage.load,
  docs: DocPage.load, privacy: DocPage.load, terms: DocPage.load,
};

/** Fetches the code of the page at `path`, if it has its own chunk. Never rejects: a chunk that fails is the RouteBoundary's to show. */
export async function preloadRoute(path: string): Promise<void> {
  const route = matchPage(path);
  if (!route || route.name === "landing" || (!hasServer() && needsServer(route))) return;
  await LOADERS[route.name]().catch(() => undefined);
}

export function App({ path }: { path?: string }) {
  const pathname = usePathname(path);
  useFocusMainOnNavigate(pathname);
  const route = matchPage(pathname);
  return <ServerPath.Provider value={path ?? "/"}><RoutePage route={route} /></ServerPath.Provider>;
}

/**
 * While a page's code loads: the page's frame, its one h1 (for assistive technology) and a skeleton that says what is coming.
 * A page with the staff chip gets the chip's slot already (empty: the chip's code is in the page's chunk), so the nav does not move.
 */
function PageFallback({ title, label, account = false }: { title: string; label: string; account?: boolean }) {
  return (
    <PageFrame loading account={account && hasServer() ? <span /> : undefined}>
      <div className="page-narrow">
        <h1 className="sr-only">{title}</h1>
        <Skeleton label={label} lines={6} />
      </div>
    </PageFrame>
  );
}

/**
 * A lazy page whose code cannot be fetched (offline, or a deploy replaced its files) would otherwise unmount the whole
 * tree. This keeps the frame and the page's one h1. React.lazy caches the failed import, so the only retry is a reload.
 */
class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <PageFrame>
        <div className="page-narrow">
          <h1 className="sr-only">This page did not load</h1>
          <ErrorBox title="This page did not load" hint="Check your connection, then reload." code="chunk_load" onRetry={() => window.location.reload()} reloadLabel="Reload" />
        </div>
      </PageFrame>
    );
  }
}

/** The h1 a document page shows while its code loads (the same words doc-page.tsx draws). */
const DOC_HEADINGS = { docs: "How Covered works", privacy: "Privacy", terms: "Terms of use" } as const;

/** Pages that cannot work without the API: in a build with none (site.ts), each says so instead of failing. */
function needsServer(route: PageRoute | null): boolean {
  if (!route || route.name === "landing" || route.name === "docs" || route.name === "privacy" || route.name === "terms") return false;
  return route.name !== "replay" || route.campaignId !== DEMO_RUN_ID;
}

function RoutePage({ route }: { route: PageRoute | null }) {
  if (!hasServer() && needsServer(route)) return <NeedsServerPage />;
  switch (route?.name) {
    case "landing":
      return <LandingPage liveLine={<LiveLine />} />;
    case "board":
      return (
        <RouteBoundary key={`board:${route.campaignId}`}>
          <Suspense fallback={<PageFallback title="The Board" label="Loading the Board" account />}>
            <BoardPage key={route.campaignId} campaignId={route.campaignId} />
          </Suspense>
        </RouteBoundary>
      );
    case "replay":
      return (
        <RouteBoundary key={`replay:${route.campaignId}`}>
          <Suspense fallback={<PageFallback title="Replay" label="Loading the replay" account />}>
            <ReplayPage key={route.campaignId} campaignId={route.campaignId} />
          </Suspense>
        </RouteBoundary>
      );
    case "status":
      return (
        <RouteBoundary key="status">
          <Suspense fallback={<PageFallback title="Status" label="Loading the status page" account />}>
            <StatusPage />
          </Suspense>
        </RouteBoundary>
      );
    case "signIn":
      return (
        <RouteBoundary key="signIn">
          <Suspense fallback={<PageFallback title="Sign in" label="Loading sign-in" />}>
            <SignInPage />
          </Suspense>
        </RouteBoundary>
      );
    case "invite":
      return (
        <RouteBoundary key={`invite:${route.token}`}>
          <Suspense fallback={<PageFallback title="Your invite" label="Loading your invite" />}>
            <InvitePage token={route.token} />
          </Suspense>
        </RouteBoundary>
      );
    case "try":
      return (
        <RouteBoundary key="try">
          <Suspense fallback={<PageFallback title="Try it" label="Loading Try it" />}>
            <TryCardPage />
          </Suspense>
        </RouteBoundary>
      );
    case "tryRun":
      return (
        <RouteBoundary key={`try:${route.runId}`}>
          <Suspense fallback={<PageFallback title="Your run" label="Loading your run" />}>
            <TryRunPage key={route.runId} runId={route.runId} />
          </Suspense>
        </RouteBoundary>
      );
    case "receipt":
      return (
        <RouteBoundary key={`receipt:${route.runId}`}>
          <Suspense fallback={<PageFallback title="Receipt" label="Loading the receipt" />}>
            <ReceiptPage key={route.runId} runId={route.runId} />
          </Suspense>
        </RouteBoundary>
      );
    case "docs":
    case "privacy":
    case "terms":
      return (
        <RouteBoundary key={route.name}>
          <Suspense fallback={<PageFallback title={DOC_HEADINGS[route.name]} label={`Loading ${DOC_HEADINGS[route.name]}`} />}>
            <DocPage name={route.name} />
          </Suspense>
        </RouteBoundary>
      );
    case undefined:
      return <NotFoundPage />;
    default: {
      const unreachable: never = route;
      return unreachable;
    }
  }
}
