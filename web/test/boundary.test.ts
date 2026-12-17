// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WEB_SRC = fileURLToPath(new URL("../src/", import.meta.url));
const SHARED = fileURLToPath(new URL("../../src/shared/", import.meta.url));
const DOMAIN_TYPES = fileURLToPath(new URL("../../src/domain/types.ts", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

interface Import { spec: string; typeOnly: boolean }
const IMPORT = /(?:^|[\s;{}])(?:import|export)(?![\w$.])\s*(type\s+)?(?:[^'";]*?from\s*)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|import\.meta\.glob(?:Eager)?\(\s*\[?\s*["']([^"']+)["']/g;
function imports(src: string): Import[] {
  return [...src.matchAll(IMPORT)].map((m) => ({ spec: (m[2] ?? m[3] ?? m[4])!, typeOnly: Boolean(m[1]) }));
}
const inside = (file: string, dir: string) => !relative(dir, file).startsWith("..") && !relative(dir, file).includes(`..${sep}`);
const resolveTs = (from: string, spec: string) => resolve(dirname(from), spec.replace(/\.js$/, ".ts"));

const PACKAGES = new Set(["react", "react-dom/client", "react/jsx-runtime"]);

/** Does `@shared/<rest>` name a file that really lives inside src/shared? Rejects `..` segments and anything that resolves outside. */
function sharedSpecOk(spec: string): boolean {
  const rest = spec.slice("@shared/".length);
  if (rest.split(/[\\/]/).includes("..")) return false;
  const target = resolve(SHARED, rest);
  const rel = relative(SHARED, target);
  if (rel.startsWith("..") || isAbsolute(rel)) return false;
  return existsSync(`${target}.ts`);
}

describe("the web bundle never pulls in server code", () => {
  it("web/src imports only its own files, @shared modules and React", () => {
    const bad: string[] = [];
    for (const file of walk(WEB_SRC)) {
      for (const { spec } of imports(readFileSync(file, "utf8"))) {
        const where = `${relative(WEB_SRC, file)} → ${spec}`;
        if (spec.startsWith("@shared/")) {
          if (!sharedSpecOk(spec)) bad.push(where);
        } else if (spec.startsWith(".")) {
          if (!inside(resolve(dirname(file), spec), WEB_SRC)) bad.push(where);
        } else if (!(PACKAGES.has(spec) || (spec === "react-dom/server" && file.endsWith("entry-server.tsx")) || (spec === "@simplewebauthn/browser" && relative(WEB_SRC, file).split(sep).join("/") === "staff/ceremony.ts"))) {
          bad.push(where);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("src/shared imports only src/shared, plus types from src/domain/types.ts", () => {
    const bad: string[] = [];
    for (const file of walk(SHARED)) {
      for (const { spec, typeOnly } of imports(readFileSync(file, "utf8"))) {
        const where = `${relative(SHARED, file)} → ${spec}`;
        if (!spec.startsWith(".")) { bad.push(where); continue; }
        const target = resolveTs(file, spec);
        if (inside(target, SHARED)) continue;
        if (target === DOMAIN_TYPES && typeOnly) continue;
        bad.push(where);
      }
    }
    expect(bad).toEqual([]);
  });

  it("keeps @shared specifiers inside src/shared", () => {
    expect(sharedSpecOk("@shared/events")).toBe(true);
    expect(sharedSpecOk("@shared/./events")).toBe(true);
    expect(sharedSpecOk("@shared/../coordination/campaign")).toBe(false);
    expect(sharedSpecOk("@shared/a/../events")).toBe(false);
    expect(sharedSpecOk("@shared/missing")).toBe(false);
  });

  it("sees imports written without whitespace, and glob imports", () => {
    expect(imports(`import{a}from"x";export{b}from"y";const g = import.meta.glob("../../src/**");`).map((i) => i.spec)).toEqual(["x", "y", "../../src/**"]);
    expect(imports(`const m = import.meta.globEager(["./a/*.ts"]);`).map((i) => i.spec)).toEqual(["./a/*.ts"]);
    expect(imports(`import{a}from"x"`)).toEqual([{ spec: "x", typeOnly: false }]);
    expect(imports(`export{a}from"y"`)).toEqual([{ spec: "y", typeOnly: false }]);
    expect(imports(`import.meta.glob("../../src/**")`)).toEqual([{ spec: "../../src/**", typeOnly: false }]);
  });

  it("finds the imports it is meant to police", () => {
    expect(imports(`import type { A } from "../domain/types.js";\nimport { b } from "./x.js";\nimport "./s.css";\nconst L = import("./lazy");`)).toEqual([
      { spec: "../domain/types.js", typeOnly: true }, { spec: "./x.js", typeOnly: false },
      { spec: "./s.css", typeOnly: false }, { spec: "./lazy", typeOnly: false },
    ]);
  });
});
