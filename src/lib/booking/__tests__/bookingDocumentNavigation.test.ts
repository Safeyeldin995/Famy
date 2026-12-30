import { afterEach, describe, expect, it, vi } from "vitest";
import { isBackForwardDocumentNavigation } from "../bookingDocumentNavigation";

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