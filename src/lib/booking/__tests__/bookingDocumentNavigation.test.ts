import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ensureBookingPopstateListener,
  isBackForwardDocumentNavigation,
  isRecentPopstateNavigation,
  resetBookingPopstateClockForTests,
} from "../bookingDocumentNavigation";

describe("isBackForwardDocumentNavigation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("detects back_forward navigations", () => {
    vi.stubGlobal("performance", {
      getEntriesByType: () => [{ type: "back_forward" }],
    });
    expect(isBackForwardDocumentNavigation()).toBe(true);
  });

  it("returns false for normal navigations", () => {
    vi.stubGlobal("performance", {
      getEntriesByType: () => [{ type: "navigate" }],
    });
    expect(isBackForwardDocumentNavigation()).toBe(false);
  });
});

describe("booking popstate back detection", () => {
  beforeEach(() => {
    resetBookingPopstateClockForTests();
    vi.stubGlobal("window", {
      addEventListener: vi.fn((type: string, listener: () => void) => {
        if (type === "popstate") {
          (window as { __pop?: () => void }).__pop = listener;
        }
      }),
    });
    ensureBookingPopstateListener();
  });

  afterEach(() => {
    resetBookingPopstateClockForTests();
    vi.unstubAllGlobals();
  });

  it("marks recent popstate navigations", () => {
    expect(isRecentPopstateNavigation()).toBe(false);
    (window as { __pop?: () => void }).__pop?.();
    expect(isRecentPopstateNavigation()).toBe(true);
  });
});