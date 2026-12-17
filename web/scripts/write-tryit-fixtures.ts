import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MOMENTS, tryitBoard } from "../test/tryit-fixtures.ts";

// npx tsx web/scripts/write-tryit-fixtures.ts — runs the real Try it engine to each named moment and freezes its Board
// as web/test/fixtures/tryit-<moment>.json (web/test/tryit-fixtures.test.ts checks they still equal a fresh run).

const DIR = fileURLToPath(new URL("../test/fixtures/", import.meta.url));

/** The file's bytes: two-space JSON, LF, one trailing newline. */
export const fixtureText = (board: unknown): string => `${JSON.stringify(board, null, 2)}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(DIR, { recursive: true });
  for (const m of MOMENTS) {
    writeFileSync(join(DIR, `tryit-${m}.json`), fixtureText(await tryitBoard(m)));
    console.log(`wrote tryit-${m}.json`);
  }
  process.exit(0); // the rig's in-memory db and engine leave nothing to wait for
}
