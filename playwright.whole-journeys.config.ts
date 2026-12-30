import { defineConfig, devices } from "@playwright/test";
// viewport 390 px per issue #1075
import base from "./playwright.local-ci.config";

/**
 * Issue #1075: end-to-end journeys from sign-up to earnings on real routes at 390 px,
 * Arabic. Same local Supabase stack and production build as the other launch journeys.
 */
export default defineConfig({
  ...base,
  testDir: "./qa/whole-journeys",
  timeout: 600_000,
  reporter: [["list"], ["html", { outputFolder: "qa/report/whole-journeys-html", open: "never" }]],
  outputDir: "qa/report/whole-journeys-results",
  use: {
    ...base.use,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
