import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 4173);

// npm run e2e: against scripts/e2e-server.ts (a SIM database and the built app); run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  outputDir: "../test-results",
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 45_000,
  reporter: [["list"], ["html", { outputFolder: "../playwright-report", open: "never" }]],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx tsx scripts/e2e-server.ts",
    cwd: "..",
    url: `http://127.0.0.1:${port}/api/status`,
    reuseExistingServer: false,
    timeout: 90_000,
    env: { E2E_PORT: String(port), NODE_NO_WARNINGS: "1" },
  },
});
