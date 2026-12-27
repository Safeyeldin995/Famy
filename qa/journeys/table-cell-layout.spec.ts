/**
 * Proves tabular-nums measurement through page.evaluate(tableCellNarrowProblems),
 * the same path the admin visual sweep uses.
 */
import { test, expect } from "@playwright/test";
import { tableCellNarrowProblems } from "./table-cell-layout";

function amountTableHtml(cellWidthPx: number) {
  return `<!DOCTYPE html>
<html><body>
  <table>
    <tr>
      <td id="amount" class="text-sm tabular-nums" style="width:${cellWidthPx}px;padding:0;font-size:14px;font-family:Arial,sans-serif">1,165,000</td>
    </tr>
  </table>
</body></html>`;
}

test.describe("tableCellNarrowProblems via page.evaluate", () => {
  test("reports tabular-nums amount in a 60px cell but not in 120px", async ({ page }) => {
    await page.setContent(amountTableHtml(60));
    const narrow = await page.evaluate(tableCellNarrowProblems);
    expect(narrow.some((p) => p.includes("1,165,000"))).toBe(true);

    await page.setContent(amountTableHtml(120));
    const wide = await page.evaluate(tableCellNarrowProblems);
    expect(wide.some((p) => p.includes("1,165,000"))).toBe(false);
  });
});