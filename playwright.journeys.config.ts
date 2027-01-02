import { defineConfig } from "@playwright/test";
import base from "./playwright.local-ci.config";
import { LOCAL_CI_APP_PORT } from "./qa/local-ci/env.mjs";

const NO_LIVEKIT_PORT = LOCAL_CI_APP_PORT + 2;
const mainWebServer = base.webServer!;

// Launch journeys (Phase 1 safety net): real routes, production build, local
// Supabase stack. Same server, global setup and guard as e2e-local.
export default defineConfig({
  ...base,
  testDir: "./qa/journeys",
  // Runs side by side in its own step: playwright.sweep.config.ts.
  testIgnore: /site-visual-sweep\.spec\.ts|provider-earnings-visual\.spec\.ts/,
  reporter: [["list"], ["html", { outputFolder: "qa/report/journeys-html", open: "never" }]],
  outputDir: "qa/report/journeys-results",
  webServer: [
    mainWebServer,
    {
      command: `node qa/local-ci/serve-build.mjs --port ${NO_LIVEKIT_PORT} --no-livekit`,
      url: `http://127.0.0.1:${NO_LIVEKIT_PORT}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
  projects: [
    {
      name: "journeys",
      grepInvert: /s4\. with online sessions switch off/,
      use: { ...base.projects![0]!.use },
    },
    {
      name: "journeys-no-livekit",
      grep: /s4\. with online sessions switch off/,
      use: {
        ...base.projects![0]!.use,
        baseURL: `http://127.0.0.1:${NO_LIVEKIT_PORT}`,
      },
    },
  ],
});