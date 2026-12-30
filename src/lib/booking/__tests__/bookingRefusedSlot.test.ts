import { describe, expect, it } from "vitest";
import {
  bookableBookingSlots,
  displayBookingWhenSlots,
  rememberRefusedBookingSlot,
  refusedSlotsStillActive,
} from "../bookingRefusedSlot";

const slot = (h: number) => {
  const start = new Date("2030-06-01T12:00:00.000Z");
  start.setUTCHours(h);
  const end = new Date(+start + 3_600_000);
  return { start, end, label: `${h}:00` };
};

describe("bookingRefusedSlot", () => {
  it("keeps a refused start while the on-screen list is older than the refusal", () => {
    const taken = slot(10);
    const refusedAt = 5_000;
    const refused = rememberRefusedBookingSlot([], taken, refusedAt);
    const listAge = 4_000;
    expect(refusedSlotsStillActive(refused, listAge)).toHaveLength(1);
    expect(
      bookableBookingSlots([taken, slot(11)], refused, listAge).map((s) => s.start.getUTCHours()),
    ).toEqual([11]);
  });

  it("clears the refusal after reload updates the list", () => {
    const taken = slot(10);
    const refused = rememberRefusedBookingSlot([], taken, 5_000);
    expect(bookableBookingSlots([taken, slot(11)], refused, 6_000)).toHaveLength(2);
    expect(refusedSlotsStillActive(refused, 6_000)).toHaveLength(0);
  });

  it("keeps refusal after changing day and back when the list age did not move", () => {
    const taken = slot(10);
    const refused = rememberRefusedBookingSlot([], taken, 8_000);
    expect(bookableBookingSlots([taken], refused, 7_000)).toHaveLength(0);
  });

  it("sorts display rows by start time when a refused row was missing from the list", () => {
    const ten = slot(10);
    const fourteen = slot(14);
    const refused = rememberRefusedBookingSlot([], ten, 1_000);
    const display = displayBookingWhenSlots([fourteen], refused, 0);
    expect(display.map((row) => row.start.getUTCHours())).toEqual([10, 14]);
  });
});
