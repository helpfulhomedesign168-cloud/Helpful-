import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/smoke",
  timeout: 120_000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: process.env.SMOKE_BASE_URL,
    headless: true,
    viewport: { width: 1440, height: 1000 },
    launchOptions: process.env.SMOKE_BROWSER_PATH
      ? { executablePath: process.env.SMOKE_BROWSER_PATH }
      : {},
    trace: "retain-on-failure",
  },
  reporter: [["list"], ["json", { outputFile: "test-results/smoke-report.json" }]],
});
