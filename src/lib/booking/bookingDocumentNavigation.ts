/** True when this page load came from the browser back/forward buttons. */
export function isBackForwardDocumentNavigation(): boolean {
  try {
    const entry = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    return entry?.type === "back_forward";
  } catch {
    return false;
  }
}