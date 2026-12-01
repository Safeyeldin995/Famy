/** Keep in sync with `theme.space` — no theme import (breaks `mobile/qa/a11y-rtl.cjs`). */
const TAB_BAR_LABEL_GAP = 12;
const TAB_SCROLL_EXTRA = 16;

/**
 * Max system font scale multipliers. Parents who set Android "large text" (1.3) must get it
 * for everything they read (issue 746); verified at 360 px with no clipping on customer screens.
 */
export const BODY_FONT_SCALE_CAP = 1.3;
/** Headings, bold labels, buttons and headers: grow almost as much, titles may wrap. */
export const COMPACT_FONT_SCALE_CAP = 1.2;
/** Truly fixed slots only (bottom tab labels): they cannot wrap or grow the bar. */
export const FIXED_FONT_SCALE_CAP = 1.1;

const compactTextSizes = new Set(["hero", "title", "xxl", "xl"]);

export function maxFontSizeMultiplierForText(options: {
  size?: string;
  weight?: string;
  compact?: boolean;
}): number {
  if (options.compact) return COMPACT_FONT_SCALE_CAP;
  if (options.weight === "heavy" || options.weight === "bold") return COMPACT_FONT_SCALE_CAP;
  if (options.size && compactTextSizes.has(options.size)) return COMPACT_FONT_SCALE_CAP;
  return BODY_FONT_SCALE_CAP;
}

export function bodyTextInputProps() {
  return { allowFontScaling: true as const, maxFontSizeMultiplier: BODY_FONT_SCALE_CAP };
}

export function compactTextInputProps() {
  return { allowFontScaling: true as const, maxFontSizeMultiplier: COMPACT_FONT_SCALE_CAP };
}

/** Keep tab icons and up to two scaled label lines clear of the safe-area inset. */
export function scaledTabBarHeight(
  fontScale: number,
  labelLineHeight: number,
  bottomInset: number,
) {
  const labelLines = fontScale > 1.3 ? 2 : 1;
  return Math.max(80, 44 + labelLines * labelLineHeight * fontScale + TAB_BAR_LABEL_GAP) + bottomInset;
}

/** Bottom padding for tab screens that scroll outside `Page` (e.g. customer home). */
export function tabScrollContentPadding(
  fontScale: number,
  bottomInset: number,
  extra = TAB_SCROLL_EXTRA,
) {
  return scaledTabBarHeight(fontScale, 22, bottomInset) + TAB_BAR_LABEL_GAP + extra;
}
