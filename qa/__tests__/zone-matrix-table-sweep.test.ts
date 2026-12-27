/**
 * B5: the admin visual sweep uses tableCellNarrowProblems on the zones matrix table.
 * Proves fail without min-w-36 and pass with it (real browser layout, not mocked widths).
 */
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readTableCellProblems, tableCellNarrowProblems } from "../journeys/table-cell-layout";

let browser: Browser;

function zoneMatrixPageHtml(stickyMinWidth: boolean) {
  const rowThExtra = stickyMinWidth
    ? "min-width:9rem;"
    : "width:1%;max-width:2rem;";
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"></head><body>
<main>
<section class="rounded-[18px] bg-surface p-5">
<div class="mt-3 overflow-x-auto" style="width:390px">
<table class="min-w-full border-separate border-spacing-0 text-[13px]" style="width:720px;table-layout:fixed">
<colgroup><col><col style="width:96px"></colgroup>
<tbody>
<tr>
<th scope="row" class="sticky start-0 border-t border-border bg-surface px-2 py-2 text-start font-bold"
  style="position:sticky;inset-inline-start:0;${rowThExtra}">القاهرة الكبرى</th>
<td class="border-t border-border px-2 py-1 text-center"><input type="checkbox" aria-label="zone service"></td>
</tr>
</tbody>
</table>
</div>
</section>
</main>
</body></html>`;
}

async function sweepTableFindings(html: string) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.setContent(html, { waitUntil: "domcontentloaded" });
  const direct = await page.evaluate(tableCellNarrowProblems);
  const sweep = await readTableCellProblems(page);
  await page.close();
  const tableOnly = (list: string[]) => list.filter((p) => p.includes("table cell narrower"));
  return { direct: tableOnly(direct), sweep: tableOnly(sweep) };
}

beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

describe("zones matrix table width in visual sweep", () => {
  it("fails on the zones matrix without min-w-36 on the sticky name column", async () => {
    const { direct, sweep } = await sweepTableFindings(zoneMatrixPageHtml(false));
    // eslint-disable-next-line no-console -- proof output for PR / CI log
    console.log("[zone-matrix-sweep] WITHOUT min-w-36 direct:", direct);
    console.log("[zone-matrix-sweep] WITHOUT min-w-36 sweep:", sweep);
    expect(direct.length).toBeGreaterThan(0);
    expect(sweep.length).toBeGreaterThan(0);
    expect(sweep).toEqual(direct);
  }, 60_000);

  it("passes on the zones matrix with min-w-36 on the sticky name column", async () => {
    const { direct, sweep } = await sweepTableFindings(zoneMatrixPageHtml(true));
    // eslint-disable-next-line no-console -- proof output for PR / CI log
    console.log("[zone-matrix-sweep] WITH min-w-36 direct:", direct);
    console.log("[zone-matrix-sweep] WITH min-w-36 sweep:", sweep);
    expect(direct).toEqual([]);
    expect(sweep).toEqual([]);
  }, 60_000);
});