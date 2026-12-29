import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("nursing question before sort chips", () => {
  it("on the website category page", () => {
    const src = readFileSync(resolve("src/pages/category.id.tsx"), "utf8");
    const nursing = src.indexOf('data-testid="elder-needs-nursing"');
    const sort = src.indexOf("category.sortTop");
    expect(nursing).toBeGreaterThan(-1);
    expect(sort).toBeGreaterThan(-1);
    expect(nursing).toBeLessThan(sort);
  });

  it("in the app Discovery screen", () => {
    const src = readFileSync(resolve("mobile/src/ui/Discovery.tsx"), "utf8");
    const nursing = src.indexOf('testID="elder-needs-nursing"');
    const sort = src.indexOf("<FilterChipRow");
    expect(nursing).toBeGreaterThan(-1);
    expect(sort).toBeGreaterThan(-1);
    expect(nursing).toBeLessThan(sort);
  });
});