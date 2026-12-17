import { startTransition, StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { App, preloadRoute } from "./app";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import { reloadOnceOnPreloadError } from "./chunk-reload";

// Vite raises this when a lazy chunk or its stylesheet cannot be fetched: one reload per session, then the designed error.
window.addEventListener("vite:preloadError", (e) => {
  try { reloadOnceOnPreloadError(e, window.sessionStorage, () => window.location.reload(), navigator.onLine); } catch { /* storage blocked: the boundary shows the error */ }
});

const root = document.getElementById("root")!;
const path = window.location.pathname;
// The path the prerenderer rendered: hydration starts from it (usePathname's server snapshot).
const app = <StrictMode><App path={path} /></StrictMode>;
// "/", /status and the recorded replay are prerendered and hydrate; every other route starts from an empty shell.
// A prerendered page's chunk was preloaded by its HTML (<link rel="modulepreload">); it is loaded before hydrating, so the
// first render is the page as painted, never its loading fallback.
// Hydrating in a transition lets React yield every few milliseconds: no long task on a slow phone (Lighthouse TBT).
if (root.firstElementChild) void preloadRoute(path).then(() => startTransition(() => { hydrateRoot(root, app); }));
else createRoot(root).render(app);
