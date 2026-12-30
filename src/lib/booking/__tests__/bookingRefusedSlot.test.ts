import { describe, expect, it } from "vitest";
import { slotLookupCalendar } from "../../../components/famio/customerDates";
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

const cairoDaySlot = (day: Date, hour: number) => {
  const { dateStr } = slotLookupCalendar(day, true);
  const start = new Date(`${dateStr}T${String(hour).padStart(2, "0")}:00:00+02:00`);
  const end = new Date(+start + 3_600_000);
  return { start, end, label: `${hour}:00` };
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

  it("keeps a refusal on Monday but not on Tuesday when the list age did not move", () => {
    const monday = new Date("2030-06-03T12:00:00.000Z");
    const tuesday = new Date("2030-06-04T12:00:00.000Z");
    const mondayTen = cairoDaySlot(monday, 10);
    const tuesdayEleven = cairoDaySlot(tuesday, 11);
    const refused = rememberRefusedBookingSlot([], mondayTen, 8_000);
    const listAge = 7_000;
    expect(displayBookingWhenSlots([mondayTen], refused, listAge, monday, true)).toHaveLength(1);
    expect(
      displayBookingWhenSlots([tuesdayEleven], refused, listAge, tuesday, true).map(
        (row) => row.label,
      ),
    ).toEqual(["11:00"]);
  });

  it("sorts display rows by start time when a refused row was missing from the list", () => {
    const day = new Date("2030-06-03T12:00:00.000Z");
    const ten = cairoDaySlot(day, 10);
    const fourteen = cairoDaySlot(day, 14);
    const refused = rememberRefusedBookingSlot([], ten, 1_000);
    const display = displayBookingWhenSlots([fourteen], refused, 0, day, true);
    expect(display.map((row) => row.label)).toEqual(["10:00", "14:00"]);
  });

  it("does not inject a Monday refusal into Tuesday's slot list", () => {
    const monday = new Date("2030-06-03T12:00:00.000Z");
    const tuesday = new Date("2030-06-04T12:00:00.000Z");
    const mondayTen = cairoDaySlot(monday, 10);
    const tuesdayEleven = cairoDaySlot(tuesday, 11);
    const refused = rememberRefusedBookingSlot([], mondayTen, 1_000);
    const display = displayBookingWhenSlots([tuesdayEleven], refused, 0, tuesday, true);
    expect(display).toHaveLength(1);
    expect(display[0]?.label).toBe("11:00");
  });
});
