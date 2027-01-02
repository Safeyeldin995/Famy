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

let lastPopstateAt = 0;
let popstateListenerReady = false;

/** SPA back does not update PerformanceNavigationTiming; track popstate instead. */
export function ensureBookingPopstateListener() {
  if (popstateListenerReady || typeof window === "undefined") return;
  popstateListenerReady = true;
  window.addEventListener("popstate", () => {
    lastPopstateAt = Date.now();
  });
}

export function isRecentPopstateNavigation(withinMs = 750) {
  return Date.now() - lastPopstateAt < withinMs;
}

export function resetBookingPopstateClockForTests() {
  lastPopstateAt = 0;
  popstateListenerReady = false;
}

/** True when the customer popped back onto /book and a just-created booking must win. */
export function shouldHoldBookPageForCreatedBooking(
  customerId: string,
  providerId: string,
  peekCreated: string | null,
) {
  if (!customerId || !peekCreated) return false;
  return isBackForwardDocumentNavigation() || isRecentPopstateNavigation();
}