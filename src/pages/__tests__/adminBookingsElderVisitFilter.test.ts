import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(resolve("src/pages/admin.bookings.tsx"), "utf8");

describe("admin bookings elder visit queue filter", () => {
  it("derives the urgent-report queue from status, not the URL search param alone", () => {
    expect(src).toMatch(/const elderVisitFilter = status === "elder_visit_needs_doctor"/);
    expect(src).not.toMatch(/search\.filter === "elder_visit_needs_doctor"/);
  });
});