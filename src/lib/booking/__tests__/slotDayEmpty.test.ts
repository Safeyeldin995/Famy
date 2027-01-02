import { describe, expect, it, vi } from "vitest";
import { slotLookupCalendar } from "../../../components/famio/customerDates";
import { cairoPickerToday } from "../bookingDayWindow";
import { slotClock } from "../freeSlots";
import { cairoWallTime } from "../../pricing/servicePackages";
import {
  bookableSlotsForDay,
  classifySlotDayEmpty,
  findFirstBookableDay,
  firstBookableDayInWindow,
  slotDayEmptyMessageKey,
  slotDayEmptyMessageParams,
} from "../slotDayPresentation";
import type { AvailableSlotsWindowBundle } from "../availableSlotsWindow";

function openProvider(minNotice = 4): AvailableSlotsWindowBundle["provider"] {
  return {
    vacation_mode: false,
    min_notice_hours: minNotice,
    max_advance_days: 30,
    buffer_minutes: 0,
    is_active: true,
  };
}

function weekdayBundle(
  day: Date,
  rules: AvailableSlotsWindowBundle["rules"],
  extra: Partial<AvailableSlotsWindowBundle> = {},
) {
  return {
    provider: openProvider(),
    rules,
    vacations: [],
    exceptions: [],
    booked: [],
    expiryValue: null,
    ...extra,
  } satisfies AvailableSlotsWindowBundle;
}

describe("classifySlotDayEmpty at 19:32 Cairo with 4h notice", () => {
  it("explains minimum notice and points to the next day", () => {
    const today = cairoPickerToday();
    const now = cairoWallTime(today, "19:32");
    const weekday = slotLookupCalendar(today, true).weekday;
    const bundle = weekdayBundle(today, [{ weekday, start_time: "00:30", end_time: "23:30" }]);
    const reason = classifySlotDayEmpty(bundle, today, 90, { cairoTime: true, fixedNow: now });
    expect(reason).toEqual({ kind: "min_notice", noticeHours: 4 });
    expect(slotDayEmptyMessageKey(reason, { day: today, cairoTime: true, now })).toBe(
      "bookingSlots.minNoticeToday",
    );
    expect(slotDayEmptyMessageParams(reason, "ar").hoursLabel).toBe("4 ساعات");

    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const nextRules = [
      ...bundle.rules,
      {
        weekday: slotLookupCalendar(tomorrow, true).weekday,
        start_time: "00:30",
        end_time: "23:30",
      },
    ];
    const withTomorrow = { ...bundle, rules: nextRules };
    const first = firstBookableDayInWindow(withTomorrow, [today, tomorrow], 90, {
      cairoTime: true,
      fixedNow: now,
    });
    expect(first?.toDateString()).toBe(tomorrow.toDateString());
    expect(
      bookableSlotsForDay(withTomorrow, tomorrow, 90, { cairoTime: true, fixedNow: now }).length,
    ).toBeGreaterThan(0);
  });
});

describe("classifySlotDayEmpty other empty days", () => {
  const day = cairoPickerToday();
  const weekday = slotLookupCalendar(day, true).weekday;
  const now = cairoWallTime(day, "10:00");

  it("marks a scheduled day off", () => {
    const bundle = weekdayBundle(day, []);
    expect(classifySlotDayEmpty(bundle, day, 60, { cairoTime: true, fixedNow: now })).toEqual({
      kind: "day_off",
    });
    expect(slotDayEmptyMessageKey({ kind: "day_off" })).toBe("bookingSlots.dayOff");
  });

  it("marks duration_fit when a future day has too few working hours for the service", () => {
    const today = cairoPickerToday();
    const future = new Date(today);
    future.setDate(future.getDate() + 3);
    const futureWeekday = slotLookupCalendar(future, true).weekday;
    const now = cairoWallTime(today, "10:00");
    const bundle = weekdayBundle(
      future,
      [{ weekday: futureWeekday, start_time: "10:00", end_time: "12:00" }],
      { provider: openProvider(0) },
    );
    expect(
      classifySlotDayEmpty(bundle, future, 240, { cairoTime: true, fixedNow: now }),
    ).toEqual({ kind: "duration_fit" });
    expect(slotDayEmptyMessageKey({ kind: "duration_fit" })).toBe("bookingSlots.durationFit");
  });

  it("marks duration_fit today when remaining hours cannot fit the service", () => {
    const day = cairoPickerToday();
    const weekday = slotLookupCalendar(day, true).weekday;
    const now = cairoWallTime(day, "10:00");
    const bundle = weekdayBundle(day, [{ weekday, start_time: "09:00", end_time: "12:00" }], {
      provider: openProvider(0),
    });
    expect(
      classifySlotDayEmpty(bundle, day, 240, { cairoTime: true, fixedNow: now }),
    ).toEqual({ kind: "duration_fit" });
  });

  it("marks duration_fit when the fixed start is outside working hours", () => {
    const day = cairoPickerToday();
    const weekday = slotLookupCalendar(day, true).weekday;
    const now = cairoWallTime(day, "08:00");
    const bundle = weekdayBundle(day, [{ weekday, start_time: "09:00", end_time: "18:00" }], {
      provider: openProvider(0),
    });
    expect(
      classifySlotDayEmpty(bundle, day, 60, {
        cairoTime: true,
        fixedNow: now,
        fixedStartTime: "07:00",
      }),
    ).toEqual({ kind: "duration_fit" });
  });

  it("marks hours ended when working hours are all in the past", () => {
    const atTime = slotClock(day, true);
    const afterHours = atTime(14, 35);
    const bundle = weekdayBundle(day, [{ weekday, start_time: "09:00", end_time: "12:00" }], {
      provider: openProvider(0),
    });
    expect(
      classifySlotDayEmpty(bundle, day, 60, { cairoTime: true, fixedNow: afterHours }),
    ).toEqual({ kind: "hours_ended" });
    expect(slotDayEmptyMessageKey({ kind: "hours_ended" })).toBe("bookingSlots.hoursEnded");
  });

  it("still offers afternoon slots between split shifts on the same day", () => {
    const atTime = slotClock(day, true);
    const inLunchGap = atTime(13, 0);
    const bundle = weekdayBundle(
      day,
      [
        { weekday, start_time: "09:00", end_time: "12:00" },
        { weekday, start_time: "14:00", end_time: "18:00" },
      ],
      { provider: openProvider(0) },
    );
    expect(
      classifySlotDayEmpty(bundle, day, 60, { cairoTime: true, fixedNow: inLunchGap }),
    ).toEqual({ kind: "has_slots" });
  });

  it("uses «في هذا اليوم» for minimum notice on a day other than today", () => {
    const today = cairoPickerToday();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const now = cairoWallTime(today, "10:00");
    const reason = { kind: "min_notice" as const, noticeHours: 48 };
    expect(
      slotDayEmptyMessageKey(reason, { day: tomorrow, cairoTime: true, now }),
    ).toBe("bookingSlots.minNoticeThisDay");
    expect(slotDayEmptyMessageKey(reason, { day: today, cairoTime: true, now })).toBe(
      "bookingSlots.minNoticeToday",
    );
  });

  it("ends the Cairo day after the last slot near midnight", () => {
    vi.useFakeTimers();
    process.env.TZ = "Africa/Cairo";
    const today = cairoPickerToday();
    const atTime = slotClock(today, true);
    const lateNight = atTime(23, 45);
    vi.setSystemTime(lateNight);
    const weekday = slotLookupCalendar(today, true).weekday;
    const bundle = weekdayBundle(today, [{ weekday, start_time: "09:00", end_time: "23:00" }], {
      provider: openProvider(0),
    });
    expect(
      classifySlotDayEmpty(bundle, today, 60, { cairoTime: true, fixedNow: lateNight }),
    ).toEqual({ kind: "hours_ended" });
    vi.useRealTimers();
  });

  it("marks a vacation date", () => {
    const dateStr = slotLookupCalendar(day, true).dateStr;
    const bundle = weekdayBundle(day, [{ weekday, start_time: "09:00", end_time: "18:00" }], {
      vacations: [{ start_date: dateStr, end_date: dateStr }],
    });
    expect(classifySlotDayEmpty(bundle, day, 60, { cairoTime: true, fixedNow: now })).toEqual({
      kind: "vacation",
    });
  });

  it("marks a fully booked working day", () => {
    const atTime = slotClock(day, true);
    const start = atTime(9, 0);
    const end = atTime(18, 0);
    const bundle = weekdayBundle(day, [{ weekday, start_time: "09:00", end_time: "18:00" }], {
      booked: [{ start_at: start.toISOString(), end_at: end.toISOString() }],
      provider: openProvider(0),
    });
    expect(classifySlotDayEmpty(bundle, day, 120, { cairoTime: true, fixedNow: now })).toEqual({
      kind: "fully_booked",
    });
  });

  it("reports no bookable day in the window", () => {
    const bundle = weekdayBundle(day, []);
    expect(
      firstBookableDayInWindow(bundle, [day], 60, { cairoTime: true, fixedNow: now }),
    ).toBeNull();
  });
});

describe("Arabic hour forms on notice copy", () => {
  it("uses correct plural forms for 1, 2, 10 and 11 hours", () => {
    for (const [hours, label] of [
      [1, "ساعة"],
      [2, "ساعتين"],
      [10, "10 ساعات"],
      [11, "11 ساعة"],
    ] as const) {
      expect(
        slotDayEmptyMessageParams({ kind: "min_notice", noticeHours: hours }, "ar").hoursLabel,
      ).toBe(label);
    }
  });
});

describe("findFirstBookableDay page loads", () => {
  it("uses one window load for the first fourteen-day page, not one per day", async () => {
    const today = cairoPickerToday();
    const now = cairoWallTime(today, "19:32");
    const rules = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      start_time: "09:00",
      end_time: "18:00",
    }));
    let loads = 0;
    const cache = {
      async fetchQuery<T>({
        queryFn,
      }: {
        queryKey: readonly unknown[];
        queryFn: () => Promise<T>;
      }) {
        loads += 1;
        return queryFn();
      },
    };
    const supabase = {
      from: (table: string) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          lte: () => chain,
          gte: () => chain,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          then: (resolve: (v: unknown) => unknown) => {
            const data = table === "availability_rules" ? rules : [];
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return chain;
      },
      rpc: async () => ({ data: [], error: null }),
    };
    const deps = {
      supabase,
      fetchProviderBookingSettings: vi.fn(async () => openProvider(4)),
      fetchBookingSchedulingSettings: vi.fn(async () => openProvider(4)),
    };
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const found = await findFirstBookableDay(
      cache,
      deps,
      "provider-1",
      13,
      120,
      { cairoTime: true, fixedNow: now },
      null,
      now,
    );
    expect(loads).toBe(1);
    expect(found?.toDateString()).toBe(tomorrow.toDateString());
  });
});
