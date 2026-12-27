// @vitest-environment jsdom
/**
 * B5: table cells must be wide enough for their longest word.
 * The zone matrix sticky name column fails before B1 and passes after min-width.
 */
import { afterEach, describe, expect, it } from "vitest";
import { tableCellNarrowProblems } from "../journeys/table-cell-layout";

function zoneMatrixFixture(narrowSticky: boolean) {
  document.body.innerHTML = `
    <div class="overflow-x-auto">
      <table class="min-w-full">
        <tbody>
          <tr>
            <th scope="row" class="sticky start-0 border-t px-2 py-2 text-start font-bold${
              narrowSticky ? "" : " min-w-36" /* matches ZoneServiceMatrix sticky column */
            }">${"القاهرة الكبرى"}</th>
            <td class="px-2 text-center"><input type="checkbox" /></td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
  const sticky = document.querySelector("th")!;
  Object.defineProperty(sticky, "clientWidth", {
    configurable: true,
    value: narrowSticky ? 28 : 160,
  });
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("tableCellNarrowProblems", () => {
  it("fails on a narrow zone name cell like the matrix before B1", () => {
    zoneMatrixFixture(true);
    expect(tableCellNarrowProblems()).not.toEqual([]);
  });

  it("passes when the sticky zone name column has a real minimum width", () => {
    zoneMatrixFixture(false);
    expect(tableCellNarrowProblems()).toEqual([]);
  });
});
