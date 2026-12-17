import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

/** The slice of Vite's build manifest this check reads. */
export type Manifest = Record<string, { file: string; isEntry?: boolean; imports?: string[]; dynamicImports?: string[] }>;

/** First-load JS budgets in gzip kB (Global Constraints; ruling W20). Gates: never raised to pass. */
export const BUDGET_KB = { landing: 105, otherRoute: 125, all: 160 } as const;

export interface SizeReport {
  /** The entry chunk and everything it imports statically: what every route loads first (one router, ruling W1). */
  firstLoadKb: number;
  /** The most any one lazily loaded route adds to the first load: its own chunk plus the lazy chunks it imports (Board and Replay share one). */
  largestLazyKb: number;
  /** Every JavaScript file in the build. */
  allKb: number;
}

export function sizeReport(manifest: Manifest, gzipKb: (file: string) => number): SizeReport {
  const entry = Object.keys(manifest).find((k) => manifest[k]!.isEntry);
  if (!entry) throw new Error("the Vite manifest has no entry");
  /** `key` and every chunk it imports statically, minus `skip`; with `onDemand`, also every chunk those can load on demand, however deep. */
  const closure = (key: string, skip: ReadonlySet<string> = new Set(), onDemand = false): Set<string> => {
    const seen = new Set<string>();
    const walk = (k: string) => {
      if (seen.has(k) || skip.has(k)) return;
      seen.add(k);
      for (const i of manifest[k]?.imports ?? []) walk(i);
      if (onDemand) for (const i of manifest[k]?.dynamicImports ?? []) walk(i);
    };
    walk(key);
    return seen;
  };
  const first = closure(entry);
  const js = (k: string) => manifest[k]!.file.endsWith(".js");
  const kb = (keys: Iterable<string>) => [...keys].filter(js).reduce((sum, k) => sum + gzipKb(manifest[k]!.file), 0);
  // A lazy route's worst case: its own chunk, the lazy chunks it imports (a shared view chunk counts for each route that uses it) and anything it can fetch on demand.
  const lazyRoutes = Object.keys(manifest).filter((k) => !first.has(k) && (manifest[entry]!.dynamicImports ?? []).includes(k));
  return {
    firstLoadKb: kb(first),
    largestLazyKb: Math.max(0, ...lazyRoutes.map((k) => kb(closure(k, first, true)))),
    allKb: kb(Object.keys(manifest)),
  };
}

export function overBudget(r: SizeReport): string[] {
  const out: string[] = [];
  if (r.firstLoadKb > BUDGET_KB.landing) out.push(`landing first load ${r.firstLoadKb.toFixed(1)} kB > ${BUDGET_KB.landing} kB`);
  if (r.firstLoadKb + r.largestLazyKb > BUDGET_KB.otherRoute) out.push(`a route's first load ${(r.firstLoadKb + r.largestLazyKb).toFixed(1)} kB > ${BUDGET_KB.otherRoute} kB`);
  if (r.allKb > BUDGET_KB.all) out.push(`all JS ${r.allKb.toFixed(1)} kB > ${BUDGET_KB.all} kB`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dist = fileURLToPath(new URL("../../dist/web/", import.meta.url));
  const manifest = JSON.parse(readFileSync(join(dist, ".vite", "manifest.json"), "utf8")) as Manifest;
  const r = sizeReport(manifest, (file) => gzipSync(readFileSync(join(dist, file)), { level: 9 }).length / 1000);
  console.log(`web:size first load ${r.firstLoadKb.toFixed(1)} kB, largest lazy route adds ${r.largestLazyKb.toFixed(1)} kB (a route loads ${(r.firstLoadKb + r.largestLazyKb).toFixed(1)} kB), all JS ${r.allKb.toFixed(1)} kB (gzip)`);
  const over = overBudget(r);
  if (over.length) {
    console.error(over.join("\n"));
    process.exit(1);
  }
}
