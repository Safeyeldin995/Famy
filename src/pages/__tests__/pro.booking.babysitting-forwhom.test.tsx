import { describe, expect, it } from "vitest";
import { proBookingShowsFamilyMemberSnapshotCard } from "../pro.booking.id";

describe("proBookingShowsFamilyMemberSnapshotCard", () => {
  it("hides the legacy «لمن الحجز» snapshot card for babysitting", () => {
    expect(proBookingShowsFamilyMemberSnapshotCard("babysitting")).toBe(false);
  });

  it("still shows the snapshot card for other services", () => {
    expect(proBookingShowsFamilyMemberSnapshotCard("tutoring")).toBe(true);
    expect(proBookingShowsFamilyMemberSnapshotCard(undefined)).toBe(true);
  });
});