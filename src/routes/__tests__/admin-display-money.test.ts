/**
 * B3: Arabic money on admin wallets and reports must not use dir="ltr" on formatted EGP
 * (currency follows the number: 1,165 ج.م).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("admin money display (B3)", () => {
  it("does not force LTR on wallet ledger amounts", () => {
    const src = readFileSync(resolve("src/routes/admin.wallets.tsx"), "utf8");
    const amountCell = src.match(/key:\s*["']amount["'][\s\S]*?},\s*\n\s*{/);
    expect(amountCell?.[0] ?? "").not.toContain('dir="ltr"');
  });

  it("does not force LTR on in-person report total cards", () => {
    const src = readFileSync(resolve("src/routes/admin.reports.index.tsx"), "utf8");
    expect(src).not.toMatch(/formatMetric\([\s\S]*?dir="ltr"/);
    expect(src).not.toMatch(/tabular-nums" dir="ltr"/);
  });
});
