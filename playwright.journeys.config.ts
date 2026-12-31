import { defineConfig } from "@playwright/test";
import base from "./playwright.local-ci.config";

// Launch journeys (Phase 1 safety net): real routes, production build, local
// Supabase stack. Same server, global setup and guard as e2e-local.
export default defineConfig({
  ...base,
  testDir: "./qa/journeys",
  // Runs side by side in its own step: playwright.sweep.config.ts.
  testIgnore: /site-visual-sweep\.spec\.ts|provider-earnings-visual\.spec\.ts/,
  reporter: [
    ["list"],
    ["html", { outputFolder: "qa/report/journeys-html", open: "never" }],
  ],
  outputDir: "qa/report/journeys-results",
});
