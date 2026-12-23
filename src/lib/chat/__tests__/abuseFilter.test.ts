import { describe, expect, it } from "vitest";
import { containsAbusiveLanguage } from "../abuseFilter";
import { ABUSIVE_CASES, CLEAN_CASES } from "./abuseFilterCases";
import { ALLOWED_CONTACT_CASES } from "./contactFilterCases";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";

const strings = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : value && typeof value === "object"
      ? Object.values(value).flatMap(strings)
      : [];

describe("containsAbusiveLanguage (shared web + mobile filter)", () => {
  it.each(ABUSIVE_CASES)("blocks %s", (_label, body) => {
    expect(containsAbusiveLanguage(body)).toBe(true);
  });

  it.each([...CLEAN_CASES, ...ALLOWED_CONTACT_CASES])("allows %s", (_label, body) => {
    expect(containsAbusiveLanguage(body)).toBe(false);
  });

  it("allows every string of the product itself, in both languages", () => {
    const all = [...strings(ar), ...strings(en)];
    expect(all.length).toBeGreaterThan(5_000);
    expect(all.filter(containsAbusiveLanguage)).toEqual([]);
  });

  it("stays fast on long adversarial input (no catastrophic backtracking)", () => {
    const inputs = [
      "f".repeat(50_000),
      "يا ".repeat(50_000),
      "ي".repeat(50_000),
      "كس ".repeat(50_000),
    ];
    const started = Date.now();
    for (const input of inputs) containsAbusiveLanguage(input);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
