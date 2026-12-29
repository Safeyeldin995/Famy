import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Guest browsing area must not reach booking (issue 1050, point 2). */
describe("booking never uses guest browsing zone", () => {
  it("does not read guest zone storage in booking pages", () => {
    const roots = [resolve("src/routes"), resolve("src/pages")];
    const sources = roots.flatMap((root) =>
      readdirSync(root)
        .filter((name) => name.includes("book"))
        .map((name) => readFileSync(resolve(root, name), "utf8")),
    );
    expect(sources.length).toBeGreaterThan(0);
    for (const src of sources) {
      expect(src).not.toContain("useGuestZoneId");
      expect(src).not.toMatch(/\bguestZoneId\b/);
    }
  });
});