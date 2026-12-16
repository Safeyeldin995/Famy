import { describe, expect, it } from "vitest";
import { isSetupItemLocked, isUnderReview, saveErrorKey } from "../reviewLock";

describe("review lock", () => {
  it("locks while submitted or under review", () => {
    expect(isUnderReview("SUBMITTED")).toBe(true);
    expect(isUnderReview("UNDER_REVIEW")).toBe(true);
    expect(isUnderReview("DRAFT")).toBe(false);
    expect(isUnderReview(undefined)).toBe(false);
  });
  it("keeps working hours editable", () => {
    expect(isSetupItemLocked("UNDER_REVIEW", "photo")).toBe(true);
    expect(isSetupItemLocked("UNDER_REVIEW", "babysitting")).toBe(true);
    expect(isSetupItemLocked("UNDER_REVIEW", "certificates")).toBe(true);
    for (const item of ["about", "personal", "reference", "elder-care"]) {
      expect(isSetupItemLocked("SUBMITTED", item)).toBe(false);
    }
    expect(isSetupItemLocked("UNDER_REVIEW", "hours")).toBe(false);
    expect(isSetupItemLocked("APPROVED", "about")).toBe(false);
  });
  it("maps rpc errors and falls back to the save error", () => {
    expect(saveErrorKey({ message: "Application is read-only while under review" })).toBe(
      "common.rpcErrors.underReview",
    );
    expect(saveErrorKey(new Error("boom"))).toBe("providerApply.saveError");
  });
});
