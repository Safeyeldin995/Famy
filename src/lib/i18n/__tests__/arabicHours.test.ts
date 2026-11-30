import { describe, expect, it } from "vitest";
import { arabicHoursBeforeLabel, bookingHoursDurationParams } from "../arabicHours";

describe("arabicHoursBeforeLabel", () => {
  it("uses Egyptian hour plurals", () => {
    expect(arabicHoursBeforeLabel(1)).toBe("ساعة");
    expect(arabicHoursBeforeLabel(2)).toBe("ساعتين");
    expect(arabicHoursBeforeLabel(4)).toBe("4 ساعات");
    expect(arabicHoursBeforeLabel(10)).toBe("10 ساعات");
    expect(arabicHoursBeforeLabel(11)).toBe("11 ساعة");
  });
});

describe("bookingHoursDurationParams", () => {
  it("formats babysitting duration labels", () => {
    expect(bookingHoursDurationParams(2, "ar").hoursLabel).toBe("ساعتين");
    expect(bookingHoursDurationParams(4, "en").hoursLabel).toBe("4 hours");
  });
});
