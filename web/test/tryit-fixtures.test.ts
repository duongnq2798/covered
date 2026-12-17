// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fixtureText } from "../scripts/write-tryit-fixtures";
import { MOMENTS, tryitBoard } from "./tryit-fixtures";

// The happy-dom tests read frozen Boards (web/test/fixtures/tryit-*.json). Each must still be exactly what the engine
// folds at that moment of a fresh run, so a change to the engine shows up here instead of leaving a stale fixture.
describe("the /try/:runId Board fixtures", () => {
  it.each(MOMENTS)("tryit-%s.json equals a fresh run (regenerate: npx tsx web/scripts/write-tryit-fixtures.ts)", async (m) => {
    // A checkout with core.autocrlf may give the file CRLF line ends; the committed bytes are LF.
    const file = readFileSync(new URL(`./fixtures/tryit-${m}.json`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(file).toBe(fixtureText(await tryitBoard(m)));
  }, 20_000);
});
