import { afterEach, describe, expect, it, vi } from "vitest";
import { isOffline } from "../../query/readPolicy";
import { slotLookupCalendar } from "../../../components/famio/customerDates";
import { cairoPickerToday } from "../bookingDayWindow";
import {
  bookingPageDaysContaining,
  loadAvailableSlotsWindow,
  querySlotsForDay,
  slotsForDayFromWindow,
  type SlotWindowDeps,
} from "../availableSlotsWindow";
import { slotClock } from "../freeSlots";

function makeSupabase() {
  let calls = 0;
  const chain = () => {
    const self = {
      select: () => self,
      eq: () => self,
      lte: () => self,
      gte: () => self,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      then: (resolve: (v: unknown) => unknown) => {
        calls += 1;
        return Promise.resolve({ data: [], error: null }).then(resolve);
      },
    };
    return self;
  };
  const supabase = {
    from: () => chain(),
    rpc: async () => {
      calls += 1;
      return { data: [], error: null };
    },
    get callCount() {
      return calls;
    },
  };
  return supabase;
}

const provider = {
  vacation_mode: false,
  min_notice_hours: 2,
  max_advance_days: 60,
  buffer_minutes: 0,
};

function depsFor(supabase: ReturnType<typeof makeSupabase>): SlotWindowDeps {
  return {
    supabase: supabase as unknown as SlotWindowDeps["supabase"],
    fetchProviderBookingSettings: vi.fn(async () => provider),
    fetchBookingSchedulingSettings: vi.fn(async () => provider),
  };
}

function dayOffset(offset: number) {
  const d = cairoPickerToday();
  d.setDate(d.getDate() + offset);
  return d;
}

vi.mock("../../query/readPolicy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../query/readPolicy")>();
  return { ...actual, isOffline: vi.fn(() => false) };
});

afterEach(() => {
  vi.mocked(isOffline).mockReturnValue(false);
});

describe("bookingPageDaysContaining", () => {
  it("includes day 20 on the second page when maxAdvanceDays is omitted", () => {
    const day20 = dayOffset(20);
    const page = bookingPageDaysContaining(day20);
    expect(page.some((d) => d.toDateString() === day20.toDateString())).toBe(true);
    expect(page.some((d) => d.toDateString() === dayOffset(0).toDateString())).toBe(false);
    expect(page).toHaveLength(14);
  });

  it("includes day 40 on the third page when maxAdvanceDays is omitted", () => {
    const day40 = dayOffset(40);
    const page = bookingPageDaysContaining(day40);
    expect(page.some((d) => d.toDateString() === day40.toDateString())).toBe(true);
    expect(page.some((d) => d.toDateString() === dayOffset(13).toDateString())).toBe(false);
  });
});

describe("loadAvailableSlotsWindow", () => {
  it("uses at most eight network reads for a full fourteen-day page", async () => {
    const supabase = makeSupabase();
    const days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date("2030-06-01T12:00:00Z");
      d.setDate(d.getDate() + i);
      d.setHours(0, 0, 0, 0);
      return d;
    });
    const deps = depsFor(supabase);
    await loadAvailableSlotsWindow(deps, "provider-1", days, 120, {
      cairoTime: true,
      serviceId: "svc",
      addressId: "home",
    });
    expect(supabase.callCount).toBeLessThanOrEqual(5);
    expect(deps.fetchProviderBookingSettings).toHaveBeenCalledTimes(1);
  });
});

describe("querySlotsForDay offline", () => {
  it("uses cached window rows immediately and does not load the window again", async () => {
    vi.mocked(isOffline).mockReturnValue(true);
    const day = dayOffset(3);
    const bundle = {
      provider: { vacation_mode: false, min_notice_hours: 0, max_advance_days: 60, buffer_minutes: 0 },
      rules: [
        {
          weekday: slotLookupCalendar(day, true).weekday,
          start_time: "09:00",
          end_time: "18:00",
        },
      ],
      vacations: [],
      exceptions: [],
      booked: [],
      expiryValue: null,
    };
    const cache = {
      fetches: 0,
      getQueryData: <T,>() => bundle as T,
      async fetchQuery<T>({ queryFn }: { queryFn: () => Promise<T> }) {
        this.fetches += 1;
        return queryFn();
      },
      async invalidateQueries() {},
    };
    const deps = depsFor(makeSupabase());
    const slots = await querySlotsForDay(cache, deps, "p1", day, 120, { cairoTime: true });
    expect(slots.length).toBeGreaterThan(0);
    expect(cache.fetches).toBe(0);
  });

  it("fails at once with nothing cached, like a page opened offline", async () => {
    vi.mocked(isOffline).mockReturnValue(true);
    const cache = {
      getQueryData: () => undefined,
      async fetchQuery() {
        throw new Error("should not fetch");
      },
      async invalidateQueries() {},
    };
    const deps = depsFor(makeSupabase());
    await expect(
      querySlotsForDay(cache, deps, "p1", dayOffset(2), 120, { cairoTime: true }),
    ).rejects.toThrow("Failed to fetch");
  });
});

describe("querySlotsForDay without maxAdvanceDays", () => {
  const openProvider = {
    vacation_mode: false,
    min_notice_hours: 0,
    max_advance_days: 60,
    buffer_minutes: 0,
  };

  function busySupabase(busyOnDay: Date, vacationDateStr?: string) {
    const rules = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      start_time: "09:00",
      end_time: "18:00",
    }));
    const atTime = slotClock(busyOnDay, true);
    const busyStart = atTime(9, 0);
    const busyEnd = atTime(18, 0);
  return {
      from: (table: string) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          lte: () => chain,
          gte: () => chain,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          then: (resolve: (v: unknown) => unknown) => {
            let data: unknown[] = [];
            if (table === "availability_rules") data = rules;
            if (table === "provider_vacations" && vacationDateStr) {
              data = [{ start_date: vacationDateStr, end_date: vacationDateStr }];
            }
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return chain;
      },
      rpc: async (_name: string, args: { p_from: string; p_to: string }) => {
        const from = +new Date(args.p_from);
        const to = +new Date(args.p_to);
        const overlaps = +busyStart < to && +busyEnd > from;
        if (!overlaps) return { data: [], error: null };
        return {
          data: [{ start_at: busyStart.toISOString(), end_at: busyEnd.toISOString() }],
          error: null,
        };
      },
    };
  }

  const cache = {
    fetches: 0,
    getQueryData: () => undefined,
    async fetchQuery<T>({ queryFn }: { queryFn: () => Promise<T> }) {
      this.fetches += 1;
      return queryFn();
    },
    async invalidateQueries() {},
  };

  it("offers nothing on day 20 when that day is fully booked", async () => {
    const day20 = dayOffset(20);
    const deps: SlotWindowDeps = {
      supabase: busySupabase(day20) as unknown as SlotWindowDeps["supabase"],
      fetchProviderBookingSettings: vi.fn(async () => openProvider),
      fetchBookingSchedulingSettings: vi.fn(async () => openProvider),
    };
    const slots = await querySlotsForDay(cache, deps, "p1", day20, 120, { cairoTime: true });
    expect(slots).toHaveLength(0);
    expect(cache.fetches).toBe(1);
  });

  it("offers nothing on day 40 during a vacation", async () => {
    const day40 = dayOffset(40);
    const dateStr = slotLookupCalendar(day40, true).dateStr;
    const deps: SlotWindowDeps = {
      supabase: busySupabase(day40, dateStr) as unknown as SlotWindowDeps["supabase"],
      fetchProviderBookingSettings: vi.fn(async () => openProvider),
      fetchBookingSchedulingSettings: vi.fn(async () => openProvider),
    };
    const slots = await querySlotsForDay(cache, deps, "p1", day40, 120, { cairoTime: true });
    expect(slots).toHaveLength(0);
  });
});

describe("loadAvailableSlotsWindow overnight at block end", () => {
  it("loads a vacation on the day after the block and offers no overnight slot", async () => {
    const lastOfFirstPage = dayOffset(13);
    const pageDays = bookingPageDaysContaining(lastOfFirstPage);
    const next = new Date(lastOfFirstPage);
    next.setDate(next.getDate() + 1);
    const nextStr = slotLookupCalendar(next, true).dateStr;
    const lastW = slotLookupCalendar(lastOfFirstPage, true).weekday;
    const nextW = slotLookupCalendar(next, true).weekday;
    const rules = [
      { weekday: lastW, start_time: "18:00", end_time: "24:00" },
      { weekday: nextW, start_time: "00:00", end_time: "06:00" },
    ];
    const supabase = {
      from: (table: string) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          lte: () => chain,
          gte: () => chain,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          then: (resolve: (v: unknown) => unknown) => {
            let data: unknown[] = [];
            if (table === "availability_rules") data = rules;
            if (table === "provider_vacations") {
              data = [{ start_date: nextStr, end_date: nextStr }];
            }
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return chain;
      },
      rpc: async () => ({ data: [], error: null }),
    };
    const deps: SlotWindowDeps = {
      supabase: supabase as unknown as SlotWindowDeps["supabase"],
      fetchProviderBookingSettings: vi.fn(async () => ({
        vacation_mode: false,
        min_notice_hours: 0,
        max_advance_days: 60,
        buffer_minutes: 0,
      })),
      fetchBookingSchedulingSettings: vi.fn(async () => ({
        vacation_mode: false,
        min_notice_hours: 0,
        max_advance_days: 60,
        buffer_minutes: 0,
      })),
    };
    const bundle = await loadAvailableSlotsWindow(deps, "p1", pageDays, 720, {
      cairoTime: true,
      fixedStartTime: "18:00",
    });
    const slots = slotsForDayFromWindow(bundle, lastOfFirstPage, 720, {
      cairoTime: true,
      fixedStartTime: "18:00",
    });
    expect(slots).toHaveLength(0);
  });
});

describe("overnight on last day of a block", () => {
  it("uses the next calendar day in the vacation load (last pill of page one)", () => {
    const lastOfFirstPage = dayOffset(13);
    const next = new Date(lastOfFirstPage);
    next.setDate(next.getDate() + 1);
    const nextStr = slotLookupCalendar(next, true).dateStr;
    const bundle = {
      provider: { vacation_mode: false, min_notice_hours: 0, max_advance_days: 60, buffer_minutes: 0 },
      rules: [
        {
          weekday: slotLookupCalendar(lastOfFirstPage, true).weekday,
          start_time: "18:00",
          end_time: "24:00",
        },
        { weekday: slotLookupCalendar(next, true).weekday, start_time: "00:00", end_time: "06:00" },
      ],
      vacations: [{ start_date: nextStr, end_date: nextStr }],
      exceptions: [],
      booked: [],
      expiryValue: null,
    };
    const slots = slotsForDayFromWindow(bundle, lastOfFirstPage, 720, {
      cairoTime: true,
      fixedStartTime: "18:00",
    });
    expect(slots).toHaveLength(0);
  });
});

describe("vacation boundary for overnight", () => {
  it("does not offer an overnight visit when the next morning is a vacation", () => {
    const day = new Date();
    day.setDate(day.getDate() + 5);
    day.setHours(0, 0, 0, 0);
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    const nextStr = slotLookupCalendar(next, true).dateStr;
    const bundle = {
      provider: { vacation_mode: false, min_notice_hours: 0, max_advance_days: 30, buffer_minutes: 0 },
      rules: [
        { weekday: slotLookupCalendar(day, true).weekday, start_time: "18:00", end_time: "24:00" },
        { weekday: slotLookupCalendar(next, true).weekday, start_time: "00:00", end_time: "06:00" },
      ],
      vacations: [{ start_date: nextStr, end_date: nextStr }],
      exceptions: [],
      booked: [],
      expiryValue: null,
    };
    const slots = slotsForDayFromWindow(bundle, day, 720, {
      cairoTime: true,
      fixedStartTime: "18:00",
    });
    expect(slots).toHaveLength(0);
  });
});

describe("slotsForDayFromWindow parity", () => {
  it("matches the former per-day query for rules, busy times and notice", async () => {
    const day = new Date();
    day.setDate(day.getDate() + 3);
    day.setHours(0, 0, 0, 0);
    const occupiedStart = new Date(day);
    occupiedStart.setHours(11, 0, 0, 0);
    const occupiedEnd = new Date(day);
    occupiedEnd.setHours(13, 0, 0, 0);
    const bundle = {
      provider: { ...provider, min_notice_hours: 0 },
      rules: [
        { weekday: slotLookupCalendar(day, true).weekday, start_time: "09:00", end_time: "15:00" },
      ],
      vacations: [],
      exceptions: [],
      booked: [{ start_at: occupiedStart.toISOString(), end_at: occupiedEnd.toISOString() }],
      expiryValue: null,
    };
    const slots = slotsForDayFromWindow(bundle, day, 120, { cairoTime: true });
    expect(slots).toHaveLength(2);
    expect(slots.every((s) => s.available !== false)).toBe(true);
  });

  it("matches a later-page day when the window bundle covers that page", () => {
    const day20 = dayOffset(20);
    const atTime = slotClock(day20, true);
    const occupiedStart = atTime(9, 0);
    const occupiedEnd = atTime(18, 0);
    const bundle = {
      provider: { vacation_mode: false, min_notice_hours: 0, max_advance_days: 60, buffer_minutes: 0 },
      rules: [
        {
          weekday: slotLookupCalendar(day20, true).weekday,
          start_time: "09:00",
          end_time: "18:00",
        },
      ],
      vacations: [],
      exceptions: [],
      booked: [{ start_at: occupiedStart.toISOString(), end_at: occupiedEnd.toISOString() }],
      expiryValue: null,
    };
    expect(slotsForDayFromWindow(bundle, day20, 120, { cairoTime: true })).toHaveLength(0);
  });
});