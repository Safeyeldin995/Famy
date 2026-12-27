/**
 * B2: service request and price change review routes use shared admin page chrome.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("admin review detail routes (B2)", () => {
  it("wraps the service request review in AdminPage with a back link", () => {
    const src = readFileSync(resolve("src/routes/admin.service-request.$id.tsx"), "utf8");
    expect(src).toContain("AdminPage");
    expect(src).toContain("AdminBackLink");
    expect(src).toContain("OpsCard");
    expect(src).not.toMatch(/<motion\.div[^>]*max-w-3xl/);
    expect(src).not.toContain("mx-auto max-w-3xl");
  });

  it("wraps the price change review in AdminPage with a back link and formatEGP", () => {
    const src = readFileSync(resolve("src/routes/admin.price-change.$id.tsx"), "utf8");
    expect(src).toContain("AdminPage");
    expect(src).toContain("AdminBackLink");
    expect(src).toContain("formatEGP");
    expect(src).not.toContain(" EGP");
    expect(src).not.toMatch(/mx-auto max-w-3xl/);
  });
});
