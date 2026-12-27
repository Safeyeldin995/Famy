/**
 * Flags table cells whose width cannot fit their longest word on one line
 * (e.g. zone names stacking one letter per line in a sticky column).
 */
export function tableCellNarrowProblems(root: ParentNode = document): string[] {
  const problems: string[] = [];
  const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 60);
  const name = (el: Element) =>
    `<${el.tagName.toLowerCase()} class="${(el.getAttribute("class") ?? "").slice(0, 70)}">`;

  for (const cell of Array.from(root.querySelectorAll<HTMLElement>("table th, table td"))) {
    const text = cell.textContent?.replace(/\s+/g, " ").trim() ?? "";
    if (!text || cell.clientWidth <= 1) continue;
    const words = text.split(" ").filter(Boolean);
    const longest = words.reduce((a, b) => (a.length >= b.length ? a : b), "");
    if (!longest) continue;

    const style = getComputedStyle(cell);
    if (style.display === "none" || style.visibility === "hidden") continue;

    let wordWidth = 0;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.font = style.font;
      wordWidth = ctx.measureText(longest).width;
    } else {
      wordWidth = longest.length * 8;
    }

    if (wordWidth > cell.clientWidth + 1) {
      problems.push(
        `table cell narrower than longest word (${Math.round(wordWidth)}px > ${Math.round(cell.clientWidth)}px): ${name(cell)} «${short(text)}»`,
      );
    }
  }
  return problems;
}
