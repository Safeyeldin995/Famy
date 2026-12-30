/**
 * Whole-journey Playwright fixtures (#1075). Reuses the local-ci stack; screenshots go to
 * qa/report/whole-journeys-screens/<journey>/NN-<name>.png
 */
export { test, expect, db, openAs, waitForHydration } from "../journeys/fixtures";

import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect as pwExpect } from "@playwright/test";

export const WJ_SCREEN_ROOT = path.resolve("qa/report/whole-journeys-screens");

export class JourneySteps {
  private n = 0;
  constructor(readonly journeyId: string) {}

  async snap(page: Page, label: string) {
    this.n += 1;
    const dir = path.join(WJ_SCREEN_ROOT, this.journeyId);
    fs.mkdirSync(dir, { recursive: true });
    const file = `${String(this.n).padStart(2, "0")}-${label}.png`;
    await page.screenshot({ path: path.join(dir, file), fullPage: true });
    return file;
  }

  get lastStep() {
    return this.n;
  }
}

/** Issue #1075: every journey runs at 390 px width. */
export async function assertJourneyViewport(page: Page, steps: JourneySteps) {
  const width = await page.evaluate(() => window.innerWidth);
  pwExpect(width, "Playwright viewport must be 390 px").toBe(390);
  await steps.snap(page, "viewport-390");
}

/** Annotate a product fault without fixing it in this pull request. */
export function productFault(issue: number, message: string): never {
  const err = new Error(`PRODUCT FAULT #${issue}: ${message}`);
  err.name = `Issue${issue}`;
  throw err;
}
