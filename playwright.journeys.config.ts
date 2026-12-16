import { defineConfig } from "@playwright/test";
import base from "./playwright.local-ci.config";

// Launch journeys (Phase 1 safety net): real routes, production build, local
// Supabase stack. Same server, global setup and guard as e2e-local.
export default defineConfig({
  ...base,
  testDir: "./qa/journeys",
  reporter: [
    ["list"],
    ["html", { outputFolder: "qa/report/journeys-html", open: "never" }],
  ],
  outputDir: "qa/report/journeys-results",
});
