// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BUDGET_KB, overBudget, sizeReport, type Manifest } from "../scripts/check-size";

const MANIFEST: Manifest = {
  "index.html": { file: "assets/index-a.js", isEntry: true, imports: ["_vendor.js"], dynamicImports: ["src/replay.tsx"] },
  "_vendor.js": { file: "assets/vendor-b.js" },
  "src/replay.tsx": { file: "assets/replay-c.js", imports: ["_vendor.js"] },
  "src/fonts/geist.woff2": { file: "assets/geist-d.woff2" },
};
const SIZES: Record<string, number> = { "assets/index-a.js": 30, "assets/vendor-b.js": 60, "assets/replay-c.js": 12, "assets/geist-d.woff2": 25 };

describe("web:size", () => {
  it("counts the entry and its static imports as the first load, lazy chunks apart, fonts never", () => {
    expect(sizeReport(MANIFEST, (f) => SIZES[f]!)).toEqual({ firstLoadKb: 90, largestLazyKb: 12, allKb: 102 });
  });

  it("names every budget a build breaks", () => {
    expect(overBudget({ firstLoadKb: 90, largestLazyKb: 12, allKb: 102 })).toEqual([]);
    expect(overBudget({ firstLoadKb: 106, largestLazyKb: 20, allKb: 161 })).toEqual([
      "landing first load 106.0 kB > 105 kB",
      "a route's first load 126.0 kB > 125 kB",
      "all JS 161.0 kB > 160 kB",
    ]);
  });

  it("keeps the budgets the spec sets: never raised to pass", () => {
    expect(BUDGET_KB).toEqual({ landing: 105, otherRoute: 125, all: 160 });
  });

  // The real build splits Board and Replay over a shared lazy chunk: a route loads its own chunk AND the shared one.
  it("charges a route for the lazy chunks it shares with another route, and for nothing else", () => {
    const m: Manifest = {
      "index.html": { file: "assets/index.js", isEntry: true, dynamicImports: ["src/board.tsx", "src/replay.tsx", "src/status.tsx"] },
      "_view.js": { file: "assets/view.js", imports: ["index.html"] },
      "src/board.tsx": { file: "assets/board.js", imports: ["index.html", "_view.js"] },
      "src/replay.tsx": { file: "assets/replay.js", imports: ["index.html", "_view.js"] },
      "src/status.tsx": { file: "assets/status.js", imports: ["index.html"] },
    };
    const kb: Record<string, number> = { "assets/index.js": 90, "assets/view.js": 4, "assets/board.js": 5, "assets/replay.js": 2, "assets/status.js": 1 };
    // Board = 5 + the shared 4, not 5 alone; the sum of every file is still counted once in allKb.
    expect(sizeReport(m, (f) => kb[f]!)).toEqual({ firstLoadKb: 90, largestLazyKb: 9, allKb: 102 });
  });

  // A route that itself imports a chunk on demand (a chart, a map) can be asked for that chunk too: its worst case counts it.
  it("charges a route for the chunks it can load on demand, however deep, once each", () => {
    const m: Manifest = {
      "index.html": { file: "assets/index.js", isEntry: true, dynamicImports: ["src/board.tsx"] },
      "src/board.tsx": { file: "assets/board.js", imports: ["index.html"], dynamicImports: ["src/chart.tsx"] },
      "src/chart.tsx": { file: "assets/chart.js", imports: ["index.html", "_d3.js"], dynamicImports: ["src/export.tsx", "src/board.tsx"] },
      "_d3.js": { file: "assets/d3.js", imports: ["index.html"] },
      "src/export.tsx": { file: "assets/export.js", imports: ["_d3.js"] },
    };
    const kb: Record<string, number> = { "assets/index.js": 90, "assets/board.js": 5, "assets/chart.js": 7, "assets/d3.js": 20, "assets/export.js": 3 };
    // board 5 + chart 7 + d3 20 + export 3 = 35 (d3 shared by chart and export, counted once; the cycle back to board is harmless).
    expect(sizeReport(m, (f) => kb[f]!)).toEqual({ firstLoadKb: 90, largestLazyKb: 35, allKb: 125 });
  });

  it("fails loudly on a manifest with no entry", () => {
    expect(() => sizeReport({ "a.js": { file: "assets/a.js" } }, () => 1)).toThrow(/no entry/);
  });
});
