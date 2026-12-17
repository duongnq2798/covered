import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { App, preloadRoute } from "./app";

/**
 * Prerendering only (ruling W11): a page's HTML at build time, so its words and LCP arrive without JavaScript. The tree
 * is the one main.tsx hydrates (P18): same StrictMode wrapper, same App, same path, and the page's chunk loaded first,
 * as main.tsx loads it before hydrating.
 */
export async function render(path: string): Promise<string> {
  await preloadRoute(path);
  return renderToString(<StrictMode><App path={path} /></StrictMode>);
}
