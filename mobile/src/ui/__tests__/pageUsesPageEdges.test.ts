import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("Page safe-area edges", () => {
  it("passes pageEdges into SafeAreaView", () => {
    const source = readFileSync(join(import.meta.dirname, "../Page.tsx"), "utf8");
    expect(source).toMatch(/edges=\{pageEdges\(/);
  });
});