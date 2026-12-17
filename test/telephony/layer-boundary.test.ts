import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Spec §6.1: telephony knows nothing of coordination, domain or rules.
// outbound.ts is the one composition point: it reads the board (Repo) and spoken-time words to answer Twilio's TwiML fetch.
const COMPOSITION = new Set(["outbound.ts"]);
const FORBIDDEN = /from\s+["'](?:\.\.\/)+(?:coordination|domain|rules)\//;

describe("telephony layer boundary", () => {
  it("imports nothing from src/coordination, src/domain or src/rules", () => {
    const dir = join(process.cwd(), "src", "telephony");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !COMPOSITION.has(f));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter((f) => FORBIDDEN.test(readFileSync(join(dir, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});
