import type { Page } from "@playwright/test";

/**
 * Flags table cells whose content width cannot fit their widest word on one line
 * (e.g. zone names stacking one letter per line in a sticky column).
 *
 * Runs in the browser (visual sweep via page.evaluate, and Playwright proofs).
 */
export function tableCellNarrowProblems(root: ParentNode = document): string[] {
  /** Chromium often leaves `font` empty on tabular-nums text; canvas needs explicit parts. */
  function canvasFontFromComputed(style: CSSStyleDeclaration): string {
    const shorthand = style.font?.trim() ?? "";
    if (shorthand) return shorthand;
    return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`.trim();
  }

  const problems: string[] = [];
  const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 60);
  const name = (el: Element) =>
    `<${el.tagName.toLowerCase()} class="${(el.getAttribute("class") ?? "").slice(0, 70)}">`;

  const measureWord = (word: string, font: string) => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.font = font;
      return ctx.measureText(word).width;
    }
    return word.length * 8;
  };

  type WordSpan = { word: string; font: string };

  const collectWordSpans = (cell: HTMLElement): WordSpan[] => {
    const spans: WordSpan[] = [];
    const walk = (node: Node) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.matches(".sr-only, [aria-hidden='true'], option")) return;
        if (el.matches("select")) {
          const text = el.selectedOptions[0]?.textContent?.replace(/\s+/g, " ").trim() ?? "";
          const font = canvasFontFromComputed(getComputedStyle(el));
          for (const word of text.split(/\s+/).filter(Boolean)) {
            spans.push({ word, font });
          }
          return;
        }
      }
      if (node.nodeType === Node.TEXT_NODE) {
        const parent = node.parentElement;
        if (!parent || parent.closest(".sr-only, [aria-hidden='true']")) return;
        const raw = node.textContent ?? "";
        if (!raw.trim()) return;
        const font = canvasFontFromComputed(getComputedStyle(parent));
        for (const word of raw.split(/\s+/).filter(Boolean)) {
          spans.push({ word, font });
        }
        return;
      }
      node.childNodes.forEach(walk);
    };
    walk(cell);
    return spans;
  };

  const cellLabel = (cell: HTMLElement, spans: WordSpan[]) => {
    const text = spans.map((s) => s.word).join(" ").replace(/\s+/g, " ").trim();
    return short(text);
  };

  for (const cell of Array.from(root.querySelectorAll<HTMLElement>("table th, table td"))) {
    const style = getComputedStyle(cell);
    if (style.display === "none" || style.visibility === "hidden") continue;
    if (cell.getClientRects().length === 0) continue;

    const spans = collectWordSpans(cell);
    if (spans.length === 0) continue;

    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const contentWidth = cell.clientWidth - padX;
    const label = cellLabel(cell, spans);

    if (contentWidth <= 1) {
      problems.push(
        `table cell narrower than widest word (no room: ${Math.round(contentWidth)}px): ${name(cell)} «${label}»`,
      );
      continue;
    }

    let widest = 0;
    for (const { word, font } of spans) {
      widest = Math.max(widest, measureWord(word, font));
    }
    if (widest > contentWidth + 1) {
      problems.push(
        `table cell narrower than widest word (${Math.round(widest)}px > ${Math.round(contentWidth)}px): ${name(cell)} «${label}»`,
      );
    }
  }
  return problems;
}

/** Same hook the admin visual sweep uses after the main layout evaluate. */
export async function readTableCellProblems(page: Page): Promise<string[]> {
  return page.evaluate(tableCellNarrowProblems);
}