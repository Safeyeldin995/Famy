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

export type RecordedKnownFault = { issue: number; message: string; picture?: string };

export class JourneySteps {
  private n = 0;
  readonly recordedFaults: RecordedKnownFault[] = [];
  constructor(readonly journeyId: string) {}

  recordKnownFault(issue: number, message: string, picture?: string) {
    this.recordedFaults.push({ issue, message, picture });
  }

  /** Call at journey end: fails only when known faults were recorded during the run. */
  assertJourneyEnd() {
    if (this.recordedFaults.length === 0) return;
    const lines = this.recordedFaults.map(
      (f) => `#${f.issue}: ${f.message}${f.picture ? ` (picture: ${f.picture})` : ""}`,
    );
    const err = new Error(`Known product faults at journey end:\n${lines.join("\n")}`);
    err.name = "KnownFaults";
    throw err;
  }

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

function knownFaultsText(steps: JourneySteps): string | null {
  if (steps.recordedFaults.length === 0) return null;
  return steps.recordedFaults
    .map((f) => `#${f.issue}: ${f.message}${f.picture ? ` (picture: ${f.picture})` : ""}`)
    .join("\n");
}

/** Playwright and Supabase often throw plain objects; keep a readable message in CI. */
export function journeyErrorFromUnknown(bodyError: unknown): Error {
  if (bodyError instanceof Error) return bodyError;
  if (bodyError && typeof bodyError === "object") {
    const record = bodyError as Record<string, unknown>;
    if (typeof record.message === "string" && record.message.length > 0) {
      const err = new Error(record.message);
      if (typeof record.stack === "string") err.stack = record.stack;
      return err;
    }
    try {
      return new Error(JSON.stringify(bodyError));
    } catch {
      /* fall through */
    }
  }
  return new Error(String(bodyError));
}

/**
 * Always closes contexts. If the journey body threw, rethrow that error with known faults appended.
 * If the body succeeded but faults were recorded, throw KnownFaults.
 */
export async function finishWholeJourney(
  steps: JourneySteps,
  contexts: Array<{ close(): Promise<void> } | undefined>,
  bodyError?: unknown,
): Promise<void> {
  const faults = knownFaultsText(steps);
  try {
    for (const ctx of contexts) {
      if (ctx) await ctx.close();
    }
  } finally {
    // contexts closed even when assertions below throw
  }
  if (bodyError) {
    const err = journeyErrorFromUnknown(bodyError);
    if (faults) err.message = `${err.message}\n\nKnown product faults:\n${faults}`;
    throw err;
  }
  if (faults) {
    const err = new Error(`Known product faults at journey end:\n${faults}`);
    err.name = "KnownFaults";
    throw err;
  }
}

/** Hard stop for an unexpected fault (not a tracked open issue). */
export function productFault(issue: number, message: string): never {
  const err = new Error(`PRODUCT FAULT #${issue}: ${message}`);
  err.name = `Issue${issue}`;
  throw err;
}
