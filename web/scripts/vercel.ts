import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEMO_RUN_ID } from "../../src/shared/recorded-run.js";
import { PAGE_DEFS, pageFile, type PageRoute } from "../../src/shared/routes.js";
import { SECURITY_HEADERS } from "../../src/web/static.js";

/**
 * The web pages alone on Vercel (owner, 2026-12-12), before Covered's server runs anywhere. Vercel cannot host the server
 * (ConversationRelay needs a WebSocket server; campaigns run on in-process timers), so this deploys static files only:
 * built here with VITE_STATIC_SITE=1 (web/src/site.ts), never the source, never .env.
 *
 *   npm run web:vercel            builds dist/vercel (and restores the normal dist/web build afterwards)
 *   vercel deploy dist/vercel --prod --yes --project covered --create-if-missing
 */

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
/** Where Covered's server runs (the owner's VPS, 2026-12-12): the static pages send "Take the call yourself" there. */
export const SERVER_ORIGIN = process.env.COVERED_SERVER_ORIGIN ?? "https://77-216-230-5.sslip.io";
const OUT = join(ROOT, "dist", "vercel");

interface Header { key: string; value: string }
export interface VercelConfig {
  $schema: string;
  buildCommand: null;
  framework: null;
  cleanUrls: false;
  trailingSlash: false;
  headers: { source: string; headers: Header[] }[];
  rewrites: { source: string; destination: string }[];
}

const header = (o: Record<string, string>): Header[] => Object.entries(o).map(([key, value]) => ({ key, value }));

/** Each page's URL pattern and the file the Fastify server sends for it (src/web/static.ts), from the one route table. */
function rewrites(): VercelConfig["rewrites"] {
  const out: VercelConfig["rewrites"] = [];
  for (const def of PAGE_DEFS) {
    if (def.name === "landing") continue; // "/" is index.html already
    const key = def.param?.key === "token" ? "token" : "id"; // campaignId and runId are both ":id"
    const route = (param: string) => (def.param ? { name: def.name, [def.param.key]: param } : { name: def.name }) as PageRoute;
    // The recorded run has its own prerendered file, so its exact URL comes before the pattern.
    if (def.name === "replay") out.push({ source: def.path(DEMO_RUN_ID), destination: `/${pageFile(route(DEMO_RUN_ID))}` });
    out.push({ source: def.path(`:${key}`), destination: `/${pageFile(route(`:${key}`))}` });
  }
  return out;
}

export function vercelConfig(): VercelConfig {
  return {
    $schema: "https://openapi.vercel.sh/vercel.json",
    buildCommand: null,
    framework: null,
    cleanUrls: false,
    trailingSlash: false,
    headers: [
      // The same headers the server sends: its page headers, and the two its onSend hook adds to every response.
      { source: "/(.*)", headers: header({ ...SECURITY_HEADERS, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }) },
      { source: "/assets/(.*)", headers: header({ "cache-control": "public, max-age=31536000, immutable" }) },
      { source: "/fonts/(.*)", headers: header({ "cache-control": "public, max-age=86400" }) },
    ],
    rewrites: rewrites(),
  };
}

function run(cmd: string, env: NodeJS.ProcessEnv = process.env): void {
  const r = spawnSync(cmd, { cwd: ROOT, env, stdio: "inherit", shell: true });
  if (r.status !== 0) throw new Error(`${cmd} failed (exit ${r.status})`);
}

function main(): void {
  run("npm run web:build", { ...process.env, VITE_STATIC_SITE: "1", VITE_TRY_ORIGIN: SERVER_ORIGIN });
  rmSync(OUT, { recursive: true, force: true });
  cpSync(join(ROOT, "dist", "web"), OUT, { recursive: true });
  // An unknown URL: Vercel sends 404.html with status 404; the app shell draws the site's own not-found page.
  copyFileSync(join(OUT, "app.html"), join(OUT, "404.html"));
  writeFileSync(join(OUT, "vercel.json"), `${JSON.stringify(vercelConfig(), null, 2)}\n`);
  if (existsSync(join(OUT, ".vite"))) rmSync(join(OUT, ".vite"), { recursive: true }); // the build manifest is not a page
  // dist/web is what the Fastify server serves: put the normal build (with its server links) back.
  run("npm run web:build");
  console.log(`dist/vercel ready: vercel deploy dist/vercel --prod --yes --project covered --create-if-missing`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
