import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BODY_FONT_SCALE_CAP,
  COMPACT_FONT_SCALE_CAP,
  maxFontSizeMultiplierForText,
} from "../a11y";

const textPath = join(import.meta.dirname, "../Text.tsx");

describe("Text font scale cap", () => {
  it("lets body text follow large system text up to 1.3 (#746)", () => {
    expect(BODY_FONT_SCALE_CAP).toBe(1.3);
    expect(maxFontSizeMultiplierForText({ size: "md" })).toBe(1.3);
  });

  it("caps headings and bold at 1.2", () => {
    expect(COMPACT_FONT_SCALE_CAP).toBe(1.2);
    expect(maxFontSizeMultiplierForText({ size: "title" })).toBe(1.2);
    expect(maxFontSizeMultiplierForText({ size: "md", weight: "bold" })).toBe(1.2);
  });

  it("passes maxFontSizeMultiplier through Text", () => {
    const src = readFileSync(textPath, "utf8");
    expect(src).toContain("maxFontSizeMultiplier={maxFontSizeMultiplierForText");
    expect(src).toContain("allowFontScaling");
  });
});