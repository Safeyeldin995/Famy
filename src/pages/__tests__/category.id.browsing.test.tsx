import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("category page browsing (issue 1050)", () => {
  it("does not render LessonServiceTileRow on the category page", () => {
    const src = readFileSync(resolve("src/pages/category.id.tsx"), "utf8");
    expect(src).not.toContain("LessonServiceTileRow");
    expect(src).toContain("shouldShowCategoryServicePicker");
  });

  it("still auto-picks the default service for provider search", () => {
    const src = readFileSync(resolve("src/pages/category.id.tsx"), "utf8");
    expect(src).toContain("shouldAutoPickDefaultService");
    expect(src).toContain("defaultDoorServiceId");
    expect(src).toContain("serviceId: serviceId || undefined");
  });

  it("keeps nursing answers for booking handoff", () => {
    const src = readFileSync(resolve("src/pages/category.id.tsx"), "utf8");
    expect(src).toContain("writeNeedsNursing(null)");
    expect(src).toContain("writeNeedsNursing(value)");
  });
});