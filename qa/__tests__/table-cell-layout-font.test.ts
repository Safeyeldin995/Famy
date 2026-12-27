// @vitest-environment jsdom
/**
 * Proof that tabular-nums amounts use real font metrics when `getComputedStyle().font` is empty.
 */
import { describe, expect, it } from "vitest";
import { tableCellNarrowProblems } from "../journeys/table-cell-layout";

function canvasFontFromComputed(style: CSSStyleDeclaration): string {
  const shorthand = style.font?.trim() ?? "";
  if (shorthand) return shorthand;
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`.trim();
}

describe("tableCellNarrowProblems font metrics", () => {
  it("reports a 14px tabular-nums amount in a 60px cell when .font is empty", () => {
    document.body.innerHTML = `
      <table>
        <tr>
          <td id="amount" class="text-sm tabular-nums" style="width:60px;padding:0;font-size:14px;font-family:Arial">1,165,000</td>
        </tr>
      </table>
    `;
    const cell = document.getElementById("amount") as HTMLTableCellElement;
    Object.defineProperty(cell, "clientWidth", { configurable: true, value: 60 });

    const orig = window.getComputedStyle.bind(window);
    window.getComputedStyle = (elt: Element, pseudo?: string | null) => {
      const style = orig(elt, pseudo ?? undefined);
      if (elt === cell) {
        return {
          ...style,
          font: "",
          fontStyle: "normal",
          fontWeight: "400",
          fontSize: "14px",
          fontFamily: "Arial",
          paddingLeft: "0px",
          paddingRight: "0px",
          display: "table-cell",
          visibility: "visible",
        } as CSSStyleDeclaration;
      }
      return style;
    };

    const rect = {
      width: 60,
      height: 20,
      top: 0,
      left: 0,
      right: 60,
      bottom: 20,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
    cell.getBoundingClientRect = () => rect;
    cell.getClientRects = () => [rect] as unknown as DOMRectList;

    const mocked = window.getComputedStyle(cell);
    expect(canvasFontFromComputed(mocked)).toBe("normal 400 14px Arial");

    const problems = tableCellNarrowProblems(document);
    expect(problems.some((p) => p.includes("1,165,000"))).toBe(true);
  });
});