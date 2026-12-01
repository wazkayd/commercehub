import { defineConfig, devices } from "@playwright/test";
import { API_DIR, API_URL, WEB_DIR, WEB_PORT, WEB_URL, apiEnv } from "./env";

const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./tests",
  // The specs share one database and one stock of products, so they run one at a time, in order.
  workers: 1,
  fullyParallel: false,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [["github"], ["html", { open: "never" }]] : [["list"]],

  use: {
    baseURL: WEB_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Locally, set PW_CHANNEL=msedge (or chrome) to drive an installed browser instead of
    // downloading one. CI installs Playwright's own Chromium.
    channel: process.env.PW_CHANNEL || undefined,
  },

  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: process.env.PW_CHANNEL || undefined }, testIgnore: /mobile\.spec\.ts/ },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], channel: process.env.PW_CHANNEL || undefined },
      testMatch: /mobile\.spec\.ts/,
      dependencies: ["desktop"],
    },
  ],

  // The real API and a production build of the web app, on their own ports and database.
  webServer: [
    {
      name: "api",
      cwd: API_DIR,
      command: "node ../../e2e/scripts/prepare-db.mjs && npx tsx src/server.ts",
      url: `${API_URL}/health/ready`,
      env: apiEnv(),
      timeout: 180_000,
      reuseExistingServer: false,
      stdout: "pipe",
    },
    {
      name: "web",
      cwd: WEB_DIR,
      // A separate build directory, so this never disturbs a running `next dev` or a normal build.
      command: `npx next build && npx next start -p ${WEB_PORT}`,
      url: WEB_URL,
      // NODE_ENV is set explicitly: the test runner's own value ("test") breaks `next build`.
      env: { API_URL, NEXT_DIST_DIR: ".next-e2e", NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production" },
      timeout: 300_000,
      reuseExistingServer: false,
      stdout: "pipe",
    },
  ],
});
