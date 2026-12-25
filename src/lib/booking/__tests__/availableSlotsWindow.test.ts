import { describe, expect, it, vi } from "vitest";
import { slotLookupCalendar } from "../../../components/famio/customerDates";
import {
  loadAvailableSlotsWindow,
  slotsForDayFromWindow,
  type SlotWindowDeps,
} from "../availableSlotsWindow";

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
  max_advance_days: 14,
  buffer_minutes: 0,
};

function depsFor(supabase: ReturnType<typeof makeSupabase>): SlotWindowDeps {
  return {
    supabase: supabase as unknown as SlotWindowDeps["supabase"],
    fetchProviderBookingSettings: vi.fn(async () => provider),
    fetchBookingSchedulingSettings: vi.fn(async () => provider),
  };
}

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
});