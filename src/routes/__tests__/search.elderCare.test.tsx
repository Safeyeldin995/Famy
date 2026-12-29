import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("search includes elder care (issue 1050)", () => {
  it("queries elderly-care providers on the website", () => {
    const src = readFileSync(resolve("src/routes/search.tsx"), "utf8");
    expect(src).toMatch(/categorySlug:\s*"elderly-care"/);
    expect(src).toContain("home.doors.elderCareTitle");
  });

  it("queries elderly-care in app Discovery when browsing search", () => {
    const src = readFileSync(resolve("mobile/src/ui/Discovery.tsx"), "utf8");
    expect(src).toMatch(/categorySlug:\s*category\s*\|\|\s*"elderly-care"/);
  });

  it("shows an elder-care chip in CustomerSearchView", () => {
    const src = readFileSync(resolve("mobile/src/ui/customer/CustomerSearchView.tsx"), "utf8");
    expect(src).toContain("home.doors.elderCareTitle");
  });
});