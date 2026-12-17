import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVE_CAMPAIGN_STATUSES } from "../../src/domain/types.js";

// Ruling B7: one source each. These guard against a second copy creeping back in.

const SRC = new URL("../../src/", import.meta.url);
function sources(dir: string): { path: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return sources(p);
    return p.endsWith(".ts") ? [{ path: p, text: readFileSync(p, "utf8") }] : [];
  });
}
const all = sources(SRC.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const definitions = (re: RegExp) => all.filter((f) => re.test(f.text)).map((f) => f.path.replace(/\\/g, "/").replace(/^.*\/src\//, "src/"));

describe("one source each (ruling B7)", () => {
  it("WEEKDAYS is defined once", () => {
    expect(definitions(/\b(const|let|var)\s+WEEKDAYS\b/)).toEqual(["src/rules/time.ts"]);
  });

  it("joinNames is defined once, in the shared reducer (importable by the web: no node-only imports)", () => {
    expect(definitions(/\b(const|function)\s+joinNames\b/)).toEqual(["src/shared/board-reducer.ts"]);
    const reducer = all.find((f) => f.path.replace(/\\/g, "/").endsWith("src/shared/board-reducer.ts"))!.text;
    expect(reducer).not.toMatch(/from\s+"node:/);
  });

  it("the campaign-status SQL list is built in one place, from ACTIVE_CAMPAIGN_STATUSES", () => {
    // Hand-written status lists in TypeScript SQL, and local list builders, are copies.
    expect(definitions(/'CREATED',\s*'RANKING'/)).toEqual([]);
    expect(definitions(/=>\s*`'\$\{\w+\}'`/)).toEqual(["src/domain/types.ts"]);
    // schema.sql cannot import; its partial index must still match the constant.
    const schema = readFileSync(new URL("../../db/schema.sql", import.meta.url), "utf8");
    const list = /campaigns_one_open_per_shift\s+ON campaigns\(shift_id\) WHERE status IN \(([^)]*)\)/.exec(schema)?.[1];
    expect(list?.split(",").map((s) => s.trim().replace(/'/g, ""))).toEqual([...ACTIVE_CAMPAIGN_STATUSES]);
  });
});
