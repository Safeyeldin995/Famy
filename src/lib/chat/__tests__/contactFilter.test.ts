import { describe, expect, it } from "vitest";
import { containsContactInfo } from "../contactFilter";
import { containsContactInfo as webExport } from "@/lib/db/messaging";
import { ALLOWED_CONTACT_CASES, BLOCKED_CONTACT_CASES } from "./contactFilterCases";

describe("containsContactInfo (shared web + mobile chat filter)", () => {
  it.each(BLOCKED_CONTACT_CASES)("blocks %s", (_label, body) => {
    expect(containsContactInfo(body)).toBe(true);
  });

  it.each(ALLOWED_CONTACT_CASES)("allows %s", (_label, body) => {
    expect(containsContactInfo(body)).toBe(false);
  });

  it("is the same function the web messaging module exports", () => {
    expect(webExport).toBe(containsContactInfo);
  });

  it("stays fast on long adversarial input (no catastrophic backtracking)", () => {
    const inputs = [
      "1 ".repeat(20_000),
      "12-".repeat(20_000),
      "1:1".repeat(20_000),
      "12/12/".repeat(20_000),
      "a@".repeat(20_000),
      "1234567   ".repeat(10_000),
      "12/12 - ".repeat(20_000),
      "1 ,".repeat(20_000) + "x",
    ];
    const started = Date.now();
    for (const input of inputs) containsContactInfo(input);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
