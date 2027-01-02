import { beforeEach, describe, expect, it, vi } from "vitest";
// D6 / PR #932 review: the reschedule slot lookup sends the booking's service mode and
// excludes the booking being moved, like respond_reschedule('accept') does.
// Issue #934: the reschedule lookup reads the booking's own settings and applies only the
// provider's min_notice_hours (assert_reschedule_slot), not the new-booking floor.
const state = vi.hoisted(() => ({
  calls: [] as { name: string; args: Record<string, unknown> }[],
  own: { start_at: "", end_at: "" },
  rules: [{ start_time: "12:00", end_time: "18:00", weekday: 0 }] as {
    start_time: string;
    end_time: string;
    weekday: number;
  }[],
  queryFn: async (): Promise<{ start: Date; end: Date; label: string }[]> => [],
  /** false: the provider no longer passes today's marketplace checks (no settings row). */
  marketplaceEligible: true,
  provider: { is_active: true, vacation_mode: false, min_notice_hours: 2, max_advance_days: 30, buffer_minutes: 15 },
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: { queryFn: typeof state.queryFn }) => {
    state.queryFn = options.queryFn;
    return {};
  },
  useQueryClient: () => ({
    fetchQuery: async ({ queryFn }: { queryFn: () => unknown }) => queryFn(),
  }),
}));
vi.mock("@/lib/auth/useAuth", () => ({ useAuth: () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.calls.push({ name, args });
      if (name === "provider_busy_ranges") {
        // Mirrors the SQL: the excluded booking is not returned to its own customer.
        return { data: args.p_exclude_booking_id === "booking-1" ? [] : [state.own], error: null };
      }
      if (name === "booking_scheduling_settings") {
        return { data: args.p_booking_id === "booking-1" ? [state.provider] : [], error: null };
      }
      if (name !== "marketplace_provider_booking_settings") throw new Error(`unexpected rpc ${name}`);
      if (!state.marketplaceEligible) return { data: [], error: null };
      // An online-only tutor: in-person settings (with a saved address) have no row.
      if (args.p_service_mode !== "online" && args.p_address_id) return { data: [], error: null };
      const { is_active: _active, ...marketplaceRow } = state.provider;
      return { data: [marketplaceRow], error: null };
    },
    from: (table: string) => {
      state.calls.push({ name: `from:${table}`, args: {} });
      const rows: Record<string, unknown> = {
        availability_rules: state.rules,
      };
      const chain = {
        select: () => chain,
        eq: () => chain,
        lte: () => chain,
        gte: () => chain,
        maybeSingle: () => chain,
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: rows[table] ?? (table === "settings" ? null : []), error: null }).then(resolve),
      };
      return chain;
    },
  },
}));
import { useAvailableSlots } from "../queries";
import {
  cairoHourMinute,
  cairoSlotStart,
  rescheduleChoices,
  rescheduleNoticePolicy,
} from "@/lib/booking/rescheduleModel";
import { cairoYmd } from "@/lib/online/onlineWebCairoTime";
import { slotMinNoticeHours } from "@/lib/booking/pending-expiry";
import { slotLookupCalendar } from "@/components/famio/customerDates";

let day: Date;
beforeEach(() => {
  vi.useRealTimers();
  state.calls = [];
  state.marketplaceEligible = true;
  state.provider = { is_active: true, vacation_mode: false, min_notice_hours: 2, max_advance_days: 30, buffer_minutes: 15 };
  day = new Date();
  day.setDate(day.getDate() + 3);
  day.setHours(0, 0, 0, 0);
  const weekday = slotLookupCalendar(day, true).weekday;
  state.rules = [{ weekday, start_time: "12:00", end_time: "18:00" }];
  const ymd = cairoYmd(new Date(+day + 12 * 3600000));
  state.own = {
    start_at: cairoSlotStart(ymd, "12:00").toISOString(),
    end_at: cairoSlotStart(ymd, "14:00").toISOString(),
  };
});

describe("reschedule slot lookup", () => {
  it("an online lesson for a customer with a saved address still finds the tutor's slots", async () => {
    useAvailableSlots("tutor", day, 120, {
      serviceId: "lang",
      addressId: "saved-address",
      serviceMode: "online",
      cairoTime: true,
    });
    const slots = await state.queryFn();
    const settings = state.calls.find((c) => c.name === "marketplace_provider_booking_settings");
    expect(settings?.args.p_service_mode).toBe("online");
    expect(slots.length).toBeGreaterThan(0);
  });

  it("a reschedule reads the booking's own settings, not the marketplace lookup", async () => {
    useAvailableSlots("tutor", day, 120, {
      serviceId: "lang",
      addressId: "saved-address",
      serviceMode: "online",
      cairoTime: true,
      rescheduleBookingId: "booking-1",
    });
    await state.queryFn();
    const settings = state.calls.find((c) => c.name === "booking_scheduling_settings");
    expect(settings?.args).toEqual({ p_booking_id: "booking-1" });
    expect(state.calls.some((c) => c.name === "marketplace_provider_booking_settings")).toBe(false);
  });

  it("a provider no longer eligible in the marketplace still offers times for an existing booking", async () => {
    state.marketplaceEligible = false;
    useAvailableSlots("tutor", day, 120, { serviceMode: "online", cairoTime: true });
    expect(await state.queryFn()).toEqual([]);
    useAvailableSlots("tutor", day, 120, { serviceMode: "online", cairoTime: true, rescheduleBookingId: "booking-1" });
    const slots = rescheduleChoices(await state.queryFn(), state.own.start_at);
    const hours = slots.map((s) => cairoHourMinute(s.start));
    expect(hours).toEqual([
      "12:30",
      "13:00",
      "13:30",
      "14:00",
      "14:30",
      "15:00",
      "15:30",
      "16:00",
    ]);
    expect(hours).not.toContain("12:00");
  });

  it("an inactive provider offers no reschedule times (check_booking_slot refuses them)", async () => {
    state.provider = { ...state.provider, is_active: false };
    useAvailableSlots("tutor", day, 120, { serviceMode: "online", cairoTime: true, rescheduleBookingId: "booking-1" });
    expect(await state.queryFn()).toEqual([]);
  });

  it("a confirmed booking's reschedule applies the provider's notice only; a new booking keeps the 2-hour floor", async () => {
    // Provider allows 0 hours' notice. Now is 11:00 Cairo on the picked day.
    state.provider = { ...state.provider, min_notice_hours: 0, buffer_minutes: 0 };
    const ymd = cairoYmd(new Date(+day + 12 * 3600000));
    state.own = {
      start_at: cairoSlotStart(ymd, "16:00").toISOString(),
      end_at: cairoSlotStart(ymd, "18:00").toISOString(),
    };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(cairoSlotStart(ymd, "11:00"));

    useAvailableSlots("tutor", day, 120, {
      serviceMode: "online",
      cairoTime: true,
      rescheduleBookingId: "booking-1",
      noticePolicy: rescheduleNoticePolicy("confirmed"),
    });
    const moved = await state.queryFn();
    expect(moved.map((s) => cairoHourMinute(s.start))).toEqual([
      "12:00",
      "12:30",
      "13:00",
      "13:30",
      "14:00",
      "14:30",
      "15:00",
      "15:30",
      "16:00",
    ]);
    // The creation floor is not even loaded for a reschedule.
    expect(state.calls.some((c) => c.name === "from:settings")).toBe(false);

    state.calls = [];
    useAvailableSlots("tutor", day, 120, { serviceMode: "online", cairoTime: true });
    const created = await state.queryFn();
    // 12:00 is inside the 2-hour floor; 16:00 is the booking itself (busy for a new booking).
    const createdHours = created.map((s) => cairoHourMinute(s.start));
    expect(createdHours).toEqual(["13:00", "13:30", "14:00"]);
    expect(createdHours).not.toContain("12:00");
    expect(createdHours).not.toContain("16:00");
    expect(state.calls.some((c) => c.name === "from:settings")).toBe(true);

    // A pending booking keeps the creation floor (expire_pending_bookings would cancel it).
    state.calls = [];
    useAvailableSlots("tutor", day, 120, {
      serviceMode: "online",
      cairoTime: true,
      rescheduleBookingId: "booking-1",
      noticePolicy: rescheduleNoticePolicy("pending"),
    });
    const pending = await state.queryFn();
    expect(pending.map((s) => cairoHourMinute(s.start))).toEqual([
      "13:00",
      "13:30",
      "14:00",
      "14:30",
      "15:00",
      "15:30",
      "16:00",
    ]);
    expect(state.calls.some((c) => c.name === "from:settings")).toBe(true);
  });

  it("moving 12:00-14:00 to 14:00-16:00 is offered: the booking does not block itself", async () => {
    useAvailableSlots("tutor", day, 120, { serviceMode: "online", cairoTime: true, rescheduleBookingId: "booking-1" });
    const slots = await state.queryFn();
    const busy = state.calls.find((c) => c.name === "provider_busy_ranges");
    expect(busy?.args.p_exclude_booking_id).toBe("booking-1");
    const choices = rescheduleChoices(slots, state.own.start_at);
    const choiceHours = choices.map((s) => cairoHourMinute(s.start));
    expect(choiceHours).toEqual([
      "12:30",
      "13:00",
      "13:30",
      "14:00",
      "14:30",
      "15:00",
      "15:30",
      "16:00",
    ]);
    expect(choiceHours).not.toContain("12:00");
  });

  it("without the exclusion the booking's own buffer hides the adjacent slot (booking flow unchanged)", async () => {
    useAvailableSlots("tutor", day, 120, { serviceMode: "online", cairoTime: true });
    const slots = await state.queryFn();
    const busy = state.calls.find((c) => c.name === "provider_busy_ranges");
    expect(busy?.args).not.toHaveProperty("p_exclude_booking_id");
    const offered = slots.map((s) => cairoHourMinute(s.start));
    expect(offered).toEqual(["14:30", "15:00", "15:30", "16:00"]);
    expect(offered).not.toContain("14:00");
    expect(offered).not.toContain("12:00");
  });

  it("overnight elder care (18:00 + 12 h) is offered using the next day's hours and bookings", async () => {
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    state.rules = [
      { weekday: slotLookupCalendar(day, true).weekday, start_time: "08:00:00", end_time: "24:00:00" },
      { weekday: slotLookupCalendar(next, true).weekday, start_time: "00:00:00", end_time: "07:00:00" },
    ];
    useAvailableSlots("carer", day, 720, {
      serviceMode: "in_person",
      cairoTime: true,
      fixedStartTime: "18:00:00",
      rescheduleBookingId: "booking-1",
    });
    const slots = await state.queryFn();
    expect(slots.map((s) => cairoHourMinute(s.start))).toEqual(["18:00"]);
    expect(+slots[0]!.end - +slots[0]!.start).toBe(720 * 60000);
    const busy = state.calls.find((c) => c.name === "provider_busy_ranges")!;
    expect(new Date(String(busy.args.p_to)) >= slots[0]!.end).toBe(true);
  });
});

describe("slot notice policy", () => {
  const expiry = { pending_ttl_hours: 12, min_hours_before_start: 2, auto_complete_hours: 6 };
  it("a new booking uses the stricter of the creation floor and the provider's notice", () => {
    expect(slotMinNoticeHours("create", 0, expiry)).toBe(2);
    expect(slotMinNoticeHours("create", 5, expiry)).toBe(5);
  });
  it("a confirmed booking is rescheduled with the provider's notice; a pending one keeps the floor", () => {
    expect(rescheduleNoticePolicy("confirmed")).toBe("reschedule");
    expect(rescheduleNoticePolicy("pending")).toBe("create");
  });
  it("a reschedule uses the provider's notice only, like check_booking_slot", () => {
    expect(slotMinNoticeHours("reschedule", 0, expiry)).toBe(0);
    expect(slotMinNoticeHours("reschedule", 1, expiry)).toBe(1);
    expect(slotMinNoticeHours("reschedule", 5, expiry)).toBe(5);
    expect(slotMinNoticeHours("reschedule", -3, expiry)).toBe(0);
  });
});
