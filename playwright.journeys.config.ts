import { defineConfig } from "@playwright/test";
import base from "./playwright.local-ci.config";
import { LOCAL_CI_APP_PORT } from "./qa/local-ci/env.mjs";

const NO_LIVEKIT_PORT = LOCAL_CI_APP_PORT + 2;
const SLOW_CAPABILITIES_PORT = LOCAL_CI_APP_PORT + 3;

// Launch journeys (Phase 1 safety net): real routes, production build, local
// Supabase stack. Same server, global setup and guard as e2e-local.
export default defineConfig({
  ...base,
  testDir: "./qa/journeys",
  // Runs side by side in its own step: playwright.sweep.config.ts.
  testIgnore: /site-visual-sweep\.spec\.ts/,
  webServer: undefined,
  reporter: [["list"], ["html", { outputFolder: "qa/report/journeys-html", open: "never" }]],
  outputDir: "qa/report/journeys-results",
  projects: [
    {
      name: "journeys",
      grepInvert: /s4\. with online sessions switch off|s5\. slow online switch/,
      use: { ...base.projects![0]!.use },
      webServer: base.webServer,
    },
    {
      name: "journeys-no-livekit",
      grep: /s4\. with online sessions switch off/,
      use: {
        ...base.projects![0]!.use,
        baseURL: `http://127.0.0.1:${NO_LIVEKIT_PORT}`,
      },
      webServer: {
        command: `node qa/local-ci/serve-build.mjs --port ${NO_LIVEKIT_PORT} --no-livekit`,
        url: `http://127.0.0.1:${NO_LIVEKIT_PORT}/`,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        stdout: "pipe",
        stderr: "pipe",
      },
    },
    {
      name: "journeys-slow-capabilities",
      grep: /s5\. slow online switch/,
      use: {
        ...base.projects![0]!.use,
        baseURL: `http://127.0.0.1:${SLOW_CAPABILITIES_PORT}`,
      },
      webServer: {
        command: `LOCAL_CI_CAPABILITIES_DELAY_MS=1500 node qa/local-ci/serve-build.mjs --port ${SLOW_CAPABILITIES_PORT}`,
        url: `http://127.0.0.1:${SLOW_CAPABILITIES_PORT}/`,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        stdout: "pipe",
        stderr: "pipe",
      },
    },
  ],
});
