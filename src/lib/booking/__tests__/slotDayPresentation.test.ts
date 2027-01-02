import { afterEach, describe, expect, it, vi } from "vitest";
import { slotLookupCalendar } from "../../../components/famio/customerDates";
import { slotClock } from "../freeSlots";
import { arabicHoursBeforeLabel } from "../../i18n/arabicHours";
import {
  firstBookableDayInWindow,
  classifySlotDayEmpty,
  type SlotDayEmptyReason,
} from "../slotDayPresentation";
import type { AvailableSlotsWindowBundle } from "../availableSlotsWindow";

const originalTz = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTz;
  vi.useRealTimers();
});

function openProviderBundle(
  partial: Partial<AvailableSlotsWindowBundle> = {},
  day?: Date,
): AvailableSlotsWindowBundle {
  const weekday = day ? slotLookupCalendar(day, true).weekday : 2;
  return {
    provider: {
      vacation_mode: false,
      min_notice_hours: 4,
      max_advance_days: 60,
      buffer_minutes: 0,
    },
    rules: [{ weekday, start_time: "00:30", end_time: "23:30" }],
    vacations: [],
    exceptions: [],
    booked: [],
    expiryValue: null,
    ...partial,
  };
}

describe("classifySlotDayEmpty", () => {
  it("explains a 19:32 Cairo evening with 4 hours of notice", () => {
    vi.useFakeTimers();
    process.env.TZ = "Africa/Cairo";
    vi.setSystemTime(new Date("2026-12-30T17:32:00.000Z")); // 19:32 Cairo (Tuesday)
    const day = new Date(2026, 11, 30);
    const bundle = openProviderBundle({}, day);
    const reason = classifySlotDayEmpty(bundle, day, 90, { cairoTime: true });
    expect(reason).toEqual({ kind: "min_notice", noticeHours: 4 });
  });

  it("marks vacation, day off, fully booked and no range", () => {
    const day = new Date(2026, 11, 20);
    const { weekday, dateStr } = slotLookupCalendar(day, true);
    const base = openProviderBundle({}, day);
    expect(
      classifySlotDayEmpty(
        { ...base, provider: { ...base.provider!, vacation_mode: true } },
        day,
        90,
        { cairoTime: true },
      ).kind,
    ).toBe("vacation_mode");
    expect(
      classifySlotDayEmpty(
        openProviderBundle({ vacations: [{ start_date: dateStr, end_date: dateStr }] }),
        day,
        90,
        { cairoTime: true },
      ).kind,
    ).toBe("vacation");
    expect(
      classifySlotDayEmpty(
        openProviderBundle({
          rules: [],
        }),
        day,
        90,
        { cairoTime: true },
      ).kind,
    ).toBe("day_off");
    const atTime = slotClock(day, true);
    const booked = [{ start_at: atTime(0, 30).toISOString(), end_at: atTime(23, 30).toISOString() }];
    expect(
      classifySlotDayEmpty(
        openProviderBundle({ rules: [{ weekday, start_time: "00:30", end_time: "23:30" }], booked }),
        day,
        90,
        { cairoTime: true, fixedNow: atTime(8, 0) },
      ).kind,
    ).toBe("fully_booked");
  });
});

describe("firstBookableDayInWindow", () => {
  it("returns the next day when notice clears only tomorrow", () => {
    vi.useFakeTimers();
    process.env.TZ = "Africa/Cairo";
    vi.setSystemTime(new Date("2026-12-30T17:32:00.000Z"));
    const today = new Date(2026, 11, 30);
    const tomorrow = new Date(2026, 11, 31);
    const bundle = openProviderBundle({}, today);
    bundle.rules.push({
      weekday: slotLookupCalendar(tomorrow, true).weekday,
      start_time: "00:30",
      end_time: "23:30",
    });
    expect(
      firstBookableDayInWindow(bundle, [today, tomorrow], 90, { cairoTime: true })?.toDateString(),
    ).toBe(tomorrow.toDateString());
  });
});

describe("Arabic hour labels in notice copy params", () => {
  const cases: [number, string][] = [
    [1, "ساعة"],
    [2, "ساعتين"],
    [4, "4 ساعات"],
    [10, "10 ساعات"],
    [11, "11 ساعة"],
  ];
  it.each(cases)("uses %s → %s for min_notice", (hours, label) => {
    const reason: SlotDayEmptyReason = { kind: "min_notice", noticeHours: hours };
    expect(reason.noticeHours).toBe(hours);
    expect(arabicHoursBeforeLabel(hours)).toBe(label);
  });
});