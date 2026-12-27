import type { Page } from "@playwright/test";

/**
 * Flags table cells whose content width cannot fit their longest word on one line
 * (e.g. zone names stacking one letter per line in a sticky column).
 *
 * Runs in the browser (visual sweep via page.evaluate, and Playwright proofs).
 */
export function tableCellNarrowProblems(root: ParentNode = document): string[] {
  const problems: string[] = [];
  const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 60);
  const name = (el: Element) =>
    `<${el.tagName.toLowerCase()} class="${(el.getAttribute("class") ?? "").slice(0, 70)}">`;

  const visibleCellText = (cell: HTMLElement): string => {
    if (cell.matches("select")) {
      return cell.selectedOptions[0]?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    }
    const parts: string[] = [];
    const walk = (node: Node) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.matches(".sr-only, [aria-hidden='true'], option")) return;
        if (el.matches("select")) {
          parts.push(el.selectedOptions[0]?.textContent ?? "");
          return;
        }
      }
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.textContent?.replace(/\s+/g, " ").trim();
        if (t) parts.push(t);
        return;
      }
      node.childNodes.forEach(walk);
    };
    walk(cell);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  };

  const measureWord = (word: string, font: string) => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.font = font;
      return ctx.measureText(word).width;
    }
    return word.length * 8;
  };

  for (const cell of Array.from(root.querySelectorAll<HTMLElement>("table th, table td"))) {
    const text = visibleCellText(cell);
    if (!text || cell.clientWidth <= 1) continue;
    const words = text.split(" ").filter(Boolean);
    const longest = words.reduce((a, b) => (a.length >= b.length ? a : b), "");
    if (!longest) continue;

    const style = getComputedStyle(cell);
    if (style.display === "none" || style.visibility === "hidden") continue;

    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const contentWidth = cell.clientWidth - padX;
    if (contentWidth <= 1) continue;

    const wordWidth = measureWord(longest, style.font);
    if (wordWidth > contentWidth + 1) {
      problems.push(
        `table cell narrower than longest word (${Math.round(wordWidth)}px > ${Math.round(contentWidth)}px): ${name(cell)} «${short(text)}»`,
      );
    }
  }
  return problems;
}

/** Same hook the admin visual sweep uses after the main layout evaluate. */
export async function readTableCellProblems(page: Page): Promise<string[]> {
  return page.evaluate(tableCellNarrowProblems);
}