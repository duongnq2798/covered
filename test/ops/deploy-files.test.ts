import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("CI workflow", () => {
  it("typechecks, tests and builds on every push and pull request", () => {
    const ci = read(".github/workflows/ci.yml");
    expect(ci).toMatch(/^on:\n {2}push:\n {4}branches: \["\*\*"\]\n {2}pull_request:/m);
    expect(ci).toContain("node-version: 24");
    expect(ci).toContain("run: npm ci");
    expect(ci).toContain("run: npm run typecheck");
    expect(ci).toContain("run: npm test");
    expect(ci).toContain("run: npm run build");
  });

  it("runs the web gates after the build: size, Playwright with axe and screens, Lighthouse", () => {
    const ci = read(".github/workflows/ci.yml");
    const order = ["run: npm run build", "run: npm run web:size", "run: npx playwright install --with-deps chromium", "run: npm run e2e", "run: npm run lhci"];
    const at = order.map((step) => ci.indexOf(step));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    expect(ci).toContain("if: always()\n        uses: actions/upload-artifact@v4");
  });

  it("keeps test output out of git and names the Node floor the Lighthouse CLI needs", () => {
    const ignored = read(".gitignore").split("\n");
    for (const entry of ["test-results/", "playwright-report/", "reports/"]) expect(ignored).toContain(entry);
    const pkg = JSON.parse(read("package.json")) as { engines: { node: string }; scripts: Record<string, string> };
    expect(pkg.engines.node).toBe(">=22.19");
    expect(pkg.scripts).toMatchObject({
      "web:size": "tsx web/scripts/check-size.ts",
      e2e: "playwright test -c web/playwright.config.ts",
      "e2e:server": "tsx scripts/e2e-server.ts",
      lhci: "lhci autorun --config=web/lighthouserc.json",
    });
  });
});

describe("container image", () => {
  it("builds on Node 24 and starts the compiled server with the database on the volume", () => {
    const docker = read("Dockerfile");
    expect(docker).toMatch(/^FROM node:24-bookworm-slim AS build$/m);
    expect(docker).toContain("RUN npm run build && npm prune --omit=dev");
    expect(docker).toContain("ENV COVERED_GIT_SHA=${GIT_SHA}");
    expect(docker).toContain("DB_PATH=/data/covered.db");
    expect(docker).toContain('CMD ["node", "dist/src/main.js"]');
  });

  it("never copies secrets or local data into the image", () => {
    const ignore = read(".dockerignore").split("\n");
    for (const entry of [".env", "data", "node_modules", ".git", "dist"]) expect(ignore).toContain(entry);
  });
});

// Owner, 2026-12-12: the server runs on the owner's VPS (Fly was deleted). These are the files running there.
describe("the VPS deploy (deploy/vps)", () => {
  it("runs one app container that restarts, keeps SQLite on a volume and checks /healthz", () => {
    const compose = read("deploy/vps/compose.yml");
    expect(compose).toMatch(/^name: covered$/m);
    expect(compose).toContain("container_name: covered-app");
    expect(compose).toContain("restart: unless-stopped");
    expect(compose).toContain("DB_PATH: /data/covered.db");
    expect(compose).toContain("- covered_data:/data");
    expect(compose).toContain("fetch('http://127.0.0.1:8080/healthz')");
    expect(compose).toMatch(/PUBLIC_BASE_URL: https:\/\//);
  });

  it("keeps secrets out of the file, publishes only Caddy's ports and caps what it can take from the shared machine", () => {
    const compose = read("deploy/vps/compose.yml");
    expect(compose).toContain("env_file: .env");
    expect(compose).not.toMatch(/ANTHROPIC_API_KEY|SESSION_SECRET|TWILIO_AUTH_TOKEN/);
    expect(compose.match(/^ {4}ports:$/gm)).toHaveLength(1);
    expect(compose).toContain('- "443:443"');
    expect(compose).toContain("mem_limit: 512m");
  });

  it("Caddy forwards everything to the app by its container name, one proxy hop, as the server trusts", () => {
    // By container name, not the service name: another project on the same network also had a service named app (2026-12-17).
    const caddy = read("deploy/vps/Caddyfile");
    expect(caddy).toContain("reverse_proxy covered-app:8080");
    expect(read("deploy/vps/compose.yml")).toContain("container_name: covered-app");
  });
});

describe("the public copy (owner, 2026-12-13)", () => {
  // Read from the file, not from git: the same test runs in the public copy, which has no research/ to list.
  const attributes = () => read(".gitattributes").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

  it("git archive, which builds it, leaves out the competition research and the promo-code request", () => {
    expect(attributes()).toEqual(expect.arrayContaining(["research export-ignore", "research/** export-ignore", "docs/PROMO_CODE_REQUEST.md export-ignore"]));
  });

  it("leaves out the Track 2 entry's design and the shared schedule, nothing else, and keeps the license", () => {
    expect(attributes()).toEqual(expect.arrayContaining(["docs/superpowers/specs/2026-12-14-scam-drill-design.md export-ignore", "docs/superpowers/notes/2026-12-14-schedule-to-submission.md export-ignore"]));
    expect(attributes().filter((l) => l.includes("export-ignore"))).toHaveLength(5);
    expect(read("LICENSE")).toMatch(/^MIT License\n\nCopyright \(c\) 2026 /);
    expect(JSON.parse(read("package.json")).license).toBe("MIT");
  });
});
