import { describe, expect, it } from "vitest";
import {
  bookableBookingSlots,
  clearRefusedBookingSlots,
  displayBookingWhenSlots,
  isRefusedBookingSlot,
  rememberRefusedBookingSlot,
} from "../bookingRefusedSlot";

const slot = (h: number) => {
  const start = new Date("2030-06-01T12:00:00Z");
  start.setUTCHours(h);
  const end = new Date(+start + 3_600_000);
  return { start, end, label: `${h}:00` };
};

describe("bookingRefusedSlot", () => {
  it("keeps a refused start crossed out while reload is pending", () => {
    const taken = slot(10);
    const refused = rememberRefusedBookingSlot(clearRefusedBookingSlots(), taken);
    expect(isRefusedBookingSlot(refused, taken.start)).toBe(true);
    expect(bookableBookingSlots([taken, slot(11)], refused).map((s) => s.start.getUTCHours())).toEqual(
      [11],
    );
    const display = displayBookingWhenSlots([slot(11)], refused);
    expect(display).toHaveLength(2);
    expect(
      display.some(
        (row) => +row.start === +taken.start && (row as { available?: boolean }).available === false,
      ),
    ).toBe(true);
  });

  it("clears refused rows after a successful reload", () => {
    const refused = rememberRefusedBookingSlot(clearRefusedBookingSlots(), slot(9));
    expect(clearRefusedBookingSlots()).toEqual([]);
    expect(refused.length).toBe(1);
  });

  it("drops the refused row when the server lists the time free again", () => {
    const taken = slot(10);
    const refused = rememberRefusedBookingSlot(clearRefusedBookingSlots(), taken);
    const afterReload = bookableBookingSlots([taken, slot(11)], clearRefusedBookingSlots());
    expect(afterReload).toHaveLength(2);
    expect(bookableBookingSlots([taken], refused)).toHaveLength(0);
  });
});