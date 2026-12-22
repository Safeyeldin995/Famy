import { describe, expect, it } from "vitest";
import { isInactiveServiceStatus, reviewableServices } from "../ServicesReview";

describe("reviewable provider services", () => {
  it("leaves out paused and removed services and keeps the rest in order", () => {
    const rows = [
      { id: "a", status: "pending" },
      { id: "b", status: "paused" },
      { id: "c", status: "approved" },
      { id: "d", status: "removed" },
      { id: "e", status: "rejected" },
    ];
    expect(reviewableServices(rows).map((row) => row.id)).toEqual(["a", "c", "e"]);
  });

  it("treats only paused and removed as inactive", () => {
    expect(isInactiveServiceStatus("paused")).toBe(true);
    expect(isInactiveServiceStatus("removed")).toBe(true);
    for (const status of ["pending", "approved", "rejected", null, undefined]) {
      expect(isInactiveServiceStatus(status)).toBe(false);
    }
  });
});
