import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("ZoneServiceMatrix (B1)", () => {
  it("gives the sticky zone name column a minimum width", () => {
    const src = readFileSync(resolve("src/components/admin/ZoneServiceMatrix.tsx"), "utf8");
    expect(src).toMatch(/sticky start-0 min-w-36/);
  });
});
