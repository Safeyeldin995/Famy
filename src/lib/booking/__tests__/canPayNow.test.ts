import { describe, expect, it } from "vitest";
import { bookingAwaitingTeacher, canPayBookingNow } from "../canPayNow";

describe("canPayBookingNow (D2: online lesson is paid after the teacher accepts)", () => {
  const cases: Array<[string | undefined, string | null | undefined, boolean]> = [
    ["pending", "online", false],
    ["confirmed", "online", true],
    ["pending", "in_person", true],
    ["pending", "home", true],
    ["pending", null, true],
    ["confirmed", "in_person", true],
    ["completed", "online", false],
    ["cancelled", "in_person", false],
    ["on_the_way", "in_person", false],
    [undefined, "online", false],
  ];
  it.each(cases)("status=%s mode=%s -> %s", (status, serviceMode, expected) => {
    expect(canPayBookingNow({ status, serviceMode })).toBe(expected);
  });

  it("only a pending online lesson is awaiting the teacher", () => {
    expect(bookingAwaitingTeacher({ status: "pending", serviceMode: "online" })).toBe(true);
    expect(bookingAwaitingTeacher({ status: "confirmed", serviceMode: "online" })).toBe(false);
    expect(bookingAwaitingTeacher({ status: "pending", serviceMode: "in_person" })).toBe(false);
  });
});
