import { describe, expect, it } from "vitest";
import { resolveSameHoursUntick, type WorkingRule } from "../setupHelpers";

const sunWed: WorkingRule[] = [
  { weekday: 0, start_time: "09:00", end_time: "17:00" },
  { weekday: 3, start_time: "12:00", end_time: "18:00" },
];

describe("resolveSameHoursUntick", () => {
  it("restores per-day rows when shared hours were not edited", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    expect(resolveSameHoursUntick(shared, sunWed, shared)).toEqual(sunWed);
  });

  it("keeps only remaining days when a weekday was removed in shared mode", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    const removedDay = [{ weekday: 0, start_time: "09:00", end_time: "17:00" }];
    expect(resolveSameHoursUntick(removedDay, sunWed, shared)).toEqual([
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
    ]);
  });

  it("keeps added weekdays with shared time and restores saved hours on other days", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    const addedDay = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
      { weekday: 5, start_time: "09:00", end_time: "17:00" },
    ];
    expect(resolveSameHoursUntick(addedDay, sunWed, shared)).toEqual([
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "12:00", end_time: "18:00" },
      { weekday: 5, start_time: "09:00", end_time: "17:00" },
    ]);
  });

  it("returns no rows when every day was removed in shared mode", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    expect(resolveSameHoursUntick([], sunWed, shared)).toEqual([]);
  });

  it("keeps the on-screen rows when shared hours were edited", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    const edited = [
      { weekday: 0, start_time: "10:00", end_time: "17:00" },
      { weekday: 3, start_time: "10:00", end_time: "17:00" },
    ];
    expect(resolveSameHoursUntick(edited, sunWed, shared)).toEqual(edited);
  });
});