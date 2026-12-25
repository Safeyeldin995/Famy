import { Platform } from "react-native";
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
  // The tab bar and the footer already leave the room at the bottom. A second time showed as an
  // empty band that cut the list. Android still has it, except under a `headerBleed` footer.
  const covered = Platform.OS === "ios" ? page.tab || page.footer : page.headerBleed && page.footer;
  return covered ? top : [...top, "bottom"];
}
