/**
 * What every visual sweep shares (admin-visual-sweep, site-visual-sweep): opening each
 * screen, waiting until it has loaded, a full-page screenshot, the layout checks and axe.
 */
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import en from "../../src/lib/i18n/locales/en";
import type { captureErrors } from "../tests/helpers";
import { waitForHydration, expect } from "./fixtures";

type StorageState = {
  cookies: Array<{ name: string; value: string }>;
  origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>;
};

/** A saved session with the site's language set (cookie for the server, storage for the browser). */
export function withLanguage<T extends StorageState>(state: T, lang: "ar" | "en"): T {
  for (const cookie of state.cookies) if (cookie.name === "famio_lang") cookie.value = lang;
  for (const origin of state.origins) {
    for (const item of origin.localStorage) if (item.name === "famio.lang") item.value = lang;
  }
  return state;
}

/** The page and its lists have finished loading. */
export async function settle(page: Page, opts: { main?: boolean } = {}) {
  await waitForHydration(page);
  // A loaded machine can take a while to pass the role and two-factor checks.
  if (opts.main !== false) await expect(page.getByRole("main")).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".animate-pulse, .animate-spin")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(/^(جار التحميل…|Loading…)$/)).toHaveCount(0, { timeout: 30_000 });
}

const KEY_PATTERN = `(?<![\\w@.-])(${Object.keys(en).join("|")})(\\.[a-z][A-Za-z0-9_]+)+`;

/**
 * What a person would see as broken: the page scrolling sideways, text cut off,
 * a translation key instead of a sentence, or Arabic-Indic digits.
 *
 * `strict` (the customer and provider sweep) also catches content hidden by any
 * ancestor, not only the nearest, content below a clipped edge, a box that scrolls
 * sideways by accident (only `overflow-y` was asked for, so the browser makes
 * `overflow-x` scroll too), and header controls that are not fully on screen.
 */
export async function layoutProblems(
  page: Page,
  opts: { strict?: boolean; previews?: boolean } = {},
): Promise<string[]> {
  return page.evaluate(
    ({ keyPattern, strict, previews }) => {
      const problems: string[] = [];
      const viewport = document.documentElement.clientWidth;
      const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 60);
      const name = (el: Element) =>
        `<${el.tagName.toLowerCase()} class="${(el.getAttribute("class") ?? "").slice(0, 70)}">`;

      /**
       * Content of a disclosure that is shut: the browser hides it, though it still has a box.
       * Shut means `<details>` without `open`, or a panel whose button says aria-expanded=false
       * and that shows nothing. A panel that still shows part of its text is clipped text.
       */
      const shut = new Set(
        Array.from(document.querySelectorAll("[aria-expanded='false'][aria-controls]"))
          .map((button) => document.getElementById(button.getAttribute("aria-controls")!))
          .filter((panel) => panel && panel.getBoundingClientRect().height <= 1),
      );
      const inClosedDisclosure = (el: Element) => {
        for (let up: Element | null = el; up; up = up.parentElement) {
          if (shut.has(up as HTMLElement)) return true;
          const details: HTMLElement | null = up.parentElement;
          if (
            details instanceof HTMLDetailsElement &&
            !details.open &&
            up !== details.querySelector(":scope > summary")
          ) {
            return true;
          }
        }
        return false;
      };

      /** Boxes that say they scroll sideways: a tab strip, a row of cards, a wide table. */
      const scrollsOnPurpose = (el: Element) =>
        /(^|\s|:)overflow-(x-)?(auto|scroll)(\s|$)/.test(el.getAttribute("class") ?? "");
      const accidental = new Set<Element>();

      /** Why part of this box cannot be seen, or null when all of it can. */
      function hiddenPart(el: HTMLElement, box: DOMRect): string | null {
        let left = 0;
        let right = viewport;
        let top = -Infinity;
        let bottom = Infinity;
        let fixed = getComputedStyle(el).position === "fixed";
        for (
          let up = el.parentElement;
          up && up !== document.body && !fixed;
          up = up.parentElement
        ) {
          const style = getComputedStyle(up);
          fixed = style.position === "fixed";
          const edge = up.getBoundingClientRect();
          const scrollsX = /auto|scroll/.test(style.overflowX);
          if (scrollsX && up.scrollWidth > up.clientWidth + 1) {
            if (scrollsOnPurpose(up)) return null;
            if (!accidental.has(up)) {
              accidental.add(up);
              problems.push(
                `box scrolls sideways: ${up.scrollWidth} > ${up.clientWidth} ${name(up)}`,
              );
            }
            return null;
          }
          if (style.overflowX !== "visible") {
            left = Math.max(left, edge.left);
            right = Math.min(right, edge.right);
          }
          if (/auto|scroll/.test(style.overflowY)) {
            // The person can scroll to what is above or below; only its sides still matter.
            top = -Infinity;
            bottom = Infinity;
            break;
          }
          if (style.overflowY !== "visible") {
            top = Math.max(top, edge.top);
            bottom = Math.min(bottom, edge.bottom);
          }
        }
        if (box.right > right + 1 || box.left < left - 1) {
          return `cut off at the edge (${Math.round(box.left)}-${Math.round(box.right)} outside ${Math.round(left)}-${Math.round(right)})`;
        }
        if (box.bottom > bottom + 2 || box.top < top - 2) return "cut off above or below";
        return null;
      }

      if (strict) {
        for (const el of Array.from(
          document.querySelectorAll<HTMLElement>(
            "header button, header a, [role='banner'] button, [role='banner'] a",
          ),
        )) {
          const box = el.getBoundingClientRect();
          if (box.width <= 1 || box.height <= 1 || el.closest(".sr-only, [aria-hidden='true']"))
            continue;
          let strip = el.parentElement;
          while (strip && !scrollsOnPurpose(strip)) strip = strip.parentElement;
          if (strip) continue;
          if (box.left < -0.5 || box.right > viewport + 0.5) {
            problems.push(
              `header control off screen: ${name(el)} «${short(el.getAttribute("aria-label") ?? el.innerText)}»`,
            );
          }
        }
      }

      if (document.documentElement.scrollWidth > viewport + 1) {
        problems.push(
          `page scrolls sideways: ${document.documentElement.scrollWidth} > ${viewport}`,
        );
      }
      for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
        const own = Array.from(el.childNodes).filter(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim(),
        );
        const control = el.matches("button, a, input, select, textarea, img");
        if (!own.length && !control) continue;
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        // Nothing to see: hidden, or screen-reader only.
        if (box.width <= 1 || box.height <= 1 || style.visibility === "hidden") continue;
        if (el.closest(".sr-only, [aria-hidden='true'], option")) continue;
        if (strict && inClosedDisclosure(el)) continue;
        const text = short(
          own.map((n) => n.textContent).join(" ") || el.getAttribute("aria-label") || "",
        );

        if (strict) {
          const hidden = hiddenPart(el, box);
          if (hidden) problems.push(`${hidden}: ${name(el)} «${text}»`);
        }

        // A box that scrolls on purpose (a wide table) may hold content past its edge.
        let scroller = false;
        let clipper: DOMRect | null = null;
        for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
          const overflowX = getComputedStyle(up).overflowX;
          if (overflowX === "auto" || overflowX === "scroll") {
            scroller = true;
            break;
          }
          if (!clipper && (overflowX === "hidden" || overflowX === "clip")) {
            clipper = up.getBoundingClientRect();
          }
        }
        if (!scroller && !strict) {
          const left = clipper ? Math.max(0, clipper.left) : 0;
          const right = clipper ? Math.min(viewport, clipper.right) : viewport;
          if (box.right > right + 1 || box.left < left - 1) {
            problems.push(`cut off at the edge: ${name(el)} «${text}»`);
          }
        }
        if (!own.length || el.matches("input, select, textarea")) continue;
        if (previews && style.textOverflow === "ellipsis") continue;
        const clipsX = style.overflowX === "hidden" || style.overflowX === "clip";
        const clipsY = style.overflowY === "hidden" || style.overflowY === "clip";
        if (
          (clipsX && el.scrollWidth > el.clientWidth + 1) ||
          (clipsY && el.scrollHeight > el.clientHeight + 2)
        ) {
          problems.push(`clipped text: ${name(el)} «${text}»`);
        }
      }

      for (const cell of Array.from(document.querySelectorAll<HTMLElement>("table th, table td"))) {
        const cellText = cell.textContent?.replace(/\s+/g, " ").trim() ?? "";
        if (!cellText || cell.clientWidth <= 1) continue;
        const words = cellText.split(" ").filter(Boolean);
        const longest = words.reduce((a, b) => (a.length >= b.length ? a : b), "");
        if (!longest) continue;
        const cellStyle = getComputedStyle(cell);
        if (cellStyle.display === "none" || cellStyle.visibility === "hidden") continue;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        const wordWidth = ctx
          ? ((ctx.font = cellStyle.font), ctx.measureText(longest).width)
          : longest.length * 8;
        if (wordWidth > cell.clientWidth + 1) {
          problems.push(
            `table cell narrower than longest word (${Math.round(wordWidth)}px > ${Math.round(cell.clientWidth)}px): <${cell.tagName.toLowerCase()}> «${short(cellText)}»`,
          );
        }
      }

      const visible = [
        document.body.innerText,
        ...Array.from(document.querySelectorAll<HTMLInputElement>("input, textarea")).map(
          (i) => `${i.value} ${i.placeholder}`,
        ),
      ].join("\n");
      const key = visible.match(new RegExp(keyPattern));
      if (key) problems.push(`raw translation key: ${key[0]}`);
      const digits = visible.match(/.{0,20}[\u0660-\u0669\u06f0-\u06f9].{0,20}/);
      if (digits) problems.push(`Arabic-Indic digits: «${short(digits[0])}»`);
      return problems;
    },
    { keyPattern: KEY_PATTERN, strict: opts.strict === true, previews: opts.previews === true },
  );
}

export type Screen = {
  /** Screenshot name, and the prefix of every finding. */
  name: string;
  /** Page to open; leave out to check the page that is open now. */
  path?: string;
  /**
   * This screen shows only the start of a message on purpose, one tap from the whole text
   * (a list of chats), so «…» there is not lost text.
   */
  previews?: boolean;
};

const reported = new WeakMap<object, { console: number; network: number }>();

/**
 * Console and network errors of this page that no screen has reported yet, including those
 * raised before the sweep was called (while a form led to the screen being checked).
 */
export function unreportedErrors(
  errors: Pick<ReturnType<typeof captureErrors>, "readErrors">,
): string[] {
  const all = errors.readErrors();
  const seen = reported.get(errors) ?? { console: 0, network: 0 };
  reported.set(errors, { console: all.console.length, network: all.network.length });
  return [...all.console.slice(seen.console), ...all.network.slice(seen.network)];
}

/**
 * Opens each screen in `page`, takes its screenshot and returns what is wrong with it.
 * Findings are collected, not thrown, so one run lists every broken screen.
 */
export async function sweepScreens(
  page: Page,
  errors: ReturnType<typeof captureErrors>,
  screens: Screen[],
  opts: {
    dir: string;
    /** Screenshots only ("before" pictures). */
    shotsOnly?: boolean;
    /** The customer and provider rules on top (see layoutProblems). */
    strict?: boolean;
  },
): Promise<string[]> {
  const failures: string[] = [];
  for (const screen of screens) {
    if (screen.path) await page.goto(screen.path);
    try {
      await settle(page, { main: !opts.strict });
    } catch (error) {
      failures.push(`${screen.name}: did not finish loading (${String(error).split("\n")[0]})`);
    }
    await page.screenshot({ path: path.join(opts.dir, `${screen.name}.png`), fullPage: true });
    if (opts.shotsOnly) continue;
    failures.push(
      ...(await screenProblems(page, { strict: opts.strict, previews: screen.previews })).map(
        (p) => `${screen.name}: ${p}`,
      ),
    );
    if (opts.strict && screen.path) {
      const at = new URL(page.url()).pathname;
      if (at !== new URL(screen.path, page.url()).pathname) {
        failures.push(`${screen.name}: moved to ${at}, so this screen was not checked`);
      }
    }
    failures.push(
      ...unreportedErrors(errors).map((e) => `${screen.name}: console: ${e.slice(0, 200)}`),
    );
  }
  return failures;
}

/** Layout problems and serious or critical axe violations of the open page. */
async function screenProblems(
  page: Page,
  opts: { strict?: boolean; previews?: boolean } = {},
): Promise<string[]> {
  const problems = await layoutProblems(page, opts);
  const axe = await new AxeBuilder({ page }).analyze();
  for (const v of axe.violations) {
    if (v.impact !== "serious" && v.impact !== "critical") continue;
    const where = v.nodes
      .slice(0, 3)
      .map((n) => n.target.join(" "))
      .join(" | ");
    const colours = v.nodes
      .map((n) => n.any[0]?.data)
      .filter((d) => d?.fgColor && d?.bgColor)
      .map((d) => `${d.fgColor} on ${d.bgColor} ${d.contrastRatio}:1`);
    problems.push(
      `axe ${v.id}: ${where}${colours.length ? ` (${[...new Set(colours)].join(", ")})` : ""}`,
    );
  }
  return problems;
}
