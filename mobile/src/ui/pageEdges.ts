import type { Edge } from "react-native-safe-area-context";

/** The sides where `Page` itself keeps clear of the notch and the home indicator. */
export function pageEdges(page: {
  tab: boolean;
  header: boolean;
  headerBleed: boolean;
  footer: boolean;
}): Edge[] {
  if (!page.header) return page.tab || page.footer ? ["top"] : ["bottom"];
  const top: Edge[] = page.headerBleed ? [] : ["top"];
  // The tab bar and the footer already apply `insets.bottom` on both phones; only skip Page's bottom edge then.
  const covered = page.tab || page.footer;
  return covered ? top : [...top, "bottom"];
}
