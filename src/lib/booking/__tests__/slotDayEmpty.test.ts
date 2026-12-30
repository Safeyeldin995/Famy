import { describe, expect, it, vi } from "vitest";
import { slotLookupCalendar } from "../../../components/famio/customerDates";
import { cairoPickerToday } from "../bookingDayWindow";
import { slotClock } from "../freeSlots";
import { cairoWallTime } from "../../pricing/servicePackages";
import {
  bookableSlotsOnDay,
  classifySlotDayEmpty,
  findFirstBookableDay,
  firstBookableDayInDays,
} from "../slotDayEmpty";
import { slotDayEmptyMessageKey, slotDayEmptyMessageParams } from "../slotDayEmptyMessage";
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
    expect(slotDayEmptyMessageKey(reason)).toBe("bookFlow.noSlotsMinNotice");
    expect(slotDayEmptyMessageParams(reason, "ar").hoursBefore).toBe("4 ساعات");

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
    const first = firstBookableDayInDays(withTomorrow, [today, tomorrow], 90, {
      cairoTime: true,
      fixedNow: now,
    });
    expect(first?.toDateString()).toBe(tomorrow.toDateString());
    expect(
      bookableSlotsOnDay(withTomorrow, tomorrow, 90, { cairoTime: true, fixedNow: now }).length,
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
    expect(slotDayEmptyMessageKey({ kind: "day_off" })).toBe("bookFlow.noSlotsDayOff");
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
      firstBookableDayInDays(bundle, [day], 60, { cairoTime: true, fixedNow: now }),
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
        slotDayEmptyMessageParams({ kind: "min_notice", noticeHours: hours }, "ar").hoursBefore,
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
