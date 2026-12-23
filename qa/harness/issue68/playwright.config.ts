import { defineConfig, devices } from "@playwright/test";

const PORT = 8100;
const BASE_URL = `http://127.0.0.1:${PORT}`;
// Chrome by default, as in the issue70 harness; set ISSUE68_BROWSER=msedge to run in Edge.
const useChromium = process.env.ISSUE68_BROWSER !== "msedge";
const useWebKit = process.env.ISSUE68_WEBKIT === "1";

export default defineConfig({
  testDir: "./tests",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: useChromium ? "chromium" : "msedge",
      testIgnore: useWebKit ? /family-members-mobile\.spec\.ts/ : undefined,
      use: useChromium
        ? { ...devices["Desktop Chrome"], channel: "chrome" }
        : {
            ...devices["Desktop Edge"],
            channel: "msedge",
          },
    },
    ...(useWebKit
      ? [
          {
            name: "webkit-mobile",
            testMatch: /family-members-mobile\.spec\.ts/,
            use: { ...devices["iPhone 12"] },
          },
        ]
      : []),
  ],
  webServer: {
    command: `node qa/harness/issue68/dev-server.mjs --port ${PORT} --strictPort`,
    // Run from the repo root, as before the move to qa/harness/.
    cwd: "../../..",
    url: `${BASE_URL}/__issue68/identity`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
