import { beforeEach, describe, expect, it, vi } from "vitest";
// D6 / PR #932 review: the reschedule slot lookup sends the booking's service mode and
// excludes the booking being moved, like respond_reschedule('accept') does.
const state = vi.hoisted(() => ({
  calls: [] as { name: string; args: Record<string, unknown> }[],
  own: { start_at: "", end_at: "" },
  queryFn: async (): Promise<{ start: Date; end: Date; label: string }[]> => [],
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: { queryFn: typeof state.queryFn }) => {
    state.queryFn = options.queryFn;
    return {};
  },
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
      // An online-only tutor: in-person settings (with a saved address) have no row.
      if (args.p_service_mode !== "online") return { data: [], error: null };
      return {
        data: [{ vacation_mode: false, min_notice_hours: 2, max_advance_days: 30, buffer_minutes: 15 }],
        error: null,
      };
    },
    from: (table: string) => {
      const rows: Record<string, unknown> = {
        availability_rules: [{ start_time: "12:00", end_time: "18:00" }],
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
import { cairoHourMinute, cairoSlotStart, rescheduleChoices } from "@/lib/booking/rescheduleModel";
import { cairoYmd } from "@/lib/online/onlineWebCairoTime";

let day: Date;
beforeEach(() => {
  state.calls = [];
  day = new Date();
  day.setDate(day.getDate() + 3);
  day.setHours(0, 0, 0, 0);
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
      excludeBookingId: "booking-1",
    });
    const slots = await state.queryFn();
    const settings = state.calls.find((c) => c.name === "marketplace_provider_booking_settings");
    expect(settings?.args.p_service_mode).toBe("online");
    expect(slots.length).toBeGreaterThan(0);
  });

  it("moving 12:00-14:00 to 14:00-16:00 is offered: the booking does not block itself", async () => {
    useAvailableSlots("tutor", day, 120, { serviceMode: "online", cairoTime: true, excludeBookingId: "booking-1" });
    const slots = await state.queryFn();
    const busy = state.calls.find((c) => c.name === "provider_busy_ranges");
    expect(busy?.args.p_exclude_booking_id).toBe("booking-1");
    const choices = rescheduleChoices(slots, state.own.start_at);
    expect(choices.map((s) => cairoHourMinute(s.start))).toEqual(["14:00", "16:00"]);
  });

  it("without the exclusion the booking's own buffer hides the adjacent slot (booking flow unchanged)", async () => {
    useAvailableSlots("tutor", day, 120, { serviceMode: "online", cairoTime: true });
    const slots = await state.queryFn();
    const busy = state.calls.find((c) => c.name === "provider_busy_ranges");
    expect(busy?.args).not.toHaveProperty("p_exclude_booking_id");
    expect(slots.map((s) => cairoHourMinute(s.start))).toEqual(["16:00"]);
  });
});
