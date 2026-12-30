import { defineConfig } from "@playwright/test";
import base from "./playwright.journeys.config";

// The customer and provider visual sweep. It only reads, so unlike the journeys its
// tests (one per width and language) run side by side; `--shard` splits them further.
export default defineConfig({
  ...base,
  testIgnore: undefined,
  testMatch: /(site-visual-sweep|provider-earnings-visual)\.spec\.ts/,
  fullyParallel: true,
  workers: 3,
  reporter: [
    ["list"],
    ["html", { outputFolder: "qa/report/sweep-html", open: "never" }],
  ],
  outputDir: "qa/report/journeys-results/sweep",
});
