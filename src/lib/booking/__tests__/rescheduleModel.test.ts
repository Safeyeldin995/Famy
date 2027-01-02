import { afterEach, describe, expect, it } from "vitest";
// Relative imports on purpose: the app's mobile-unit suite runs this same file (D6).
import { buildCandidateSlots, buildOvernightSlots, overnightEnd, slotClock } from "../freeSlots";
import {
  cairoHourMinute,
  cairoSlotStart,
  canReschedule,
  canRescheduleBooking,
  checkRescheduleStart,
  rescheduleChoices,
  rescheduleCounterTimes,
  rescheduleNoticePolicy,
  rescheduleOfferedSlots,
  rescheduleSlotRule,
  rescheduleProposal,
  rescheduleSessionMs,
  rescheduleSlotMinutes,
} from "../rescheduleModel";
import { slotMinNoticeHours } from "../pending-expiry";

const originalTz = process.env.TZ;
const ZONES = ["UTC", "Africa/Cairo", "America/New_York"] as const;

// 20 December 2026: Cairo is UTC+2.
function daySlots(tz: string, extra: Partial<Parameters<typeof buildCandidateSlots>[0]> = {}) {
  process.env.TZ = tz;
  const day = new Date(2026, 11, 20); // the picker's local midnight for that day
  return buildCandidateSlots({
    rules: [{ start_time: "16:00:00", end_time: "20:00:00" }],
    exceptions: [],
    booked: [],
    atTime: slotClock(day, true),
    slotMinutes: 60,
    earliestAllowed: new Date("2026-12-01T00:00:00Z"),
    latestAllowed: new Date("2027-01-31T00:00:00Z"),
    bufferMs: 0,
    cairoTime: true,
    ...extra,
  });
}

describe("reschedule rules (shared by web and app)", () => {
  afterEach(() => {
    process.env.TZ = originalTz;
  });

  for (const tz of ZONES) {
    it(`builds the provider's free slots in Cairo time with TZ=${tz}`, () => {
      const slots = daySlots(tz);
      expect(slots.map((s) => s.start.toISOString())).toEqual([
        "2026-12-20T14:00:00.000Z",
        "2026-12-20T14:30:00.000Z",
        "2026-12-20T15:00:00.000Z",
        "2026-12-20T15:30:00.000Z",
        "2026-12-20T16:00:00.000Z",
        "2026-12-20T16:30:00.000Z",
        "2026-12-20T17:00:00.000Z",
      ]);
      expect(slots.map((s) => cairoHourMinute(s.start))).toEqual([
        "16:00",
        "16:30",
        "17:00",
        "17:30",
        "18:00",
        "18:30",
        "19:00",
      ]);
    });

    it(`converts a Cairo day and wall time to the same instant with TZ=${tz}`, () => {
      process.env.TZ = tz;
      expect(cairoSlotStart("2026-12-20", "18:30").toISOString()).toBe("2026-12-20T16:30:00.000Z");
      expect(cairoHourMinute(new Date("2026-12-20T16:30:00.000Z"))).toBe("18:30");
    });
  }

  it("leaves out slots that overlap another booking (with buffer) or a blocked window", () => {
    const slots = daySlots("UTC", {
      booked: [{ start_at: "2026-12-20T15:00:00Z", end_at: "2026-12-20T16:00:00Z" }],
      bufferMs: 15 * 60000,
      exceptions: [{ start_time: "19:00:00", end_time: "20:00:00" }],
    });
    // 17:00 is booked; 16:00 and 18:00 touch it through the 15 minute buffer; 19:00 is blocked.
    expect(slots).toEqual([]);
    const marked = daySlots("UTC", {
      booked: [{ start_at: "2026-12-20T15:00:00Z", end_at: "2026-12-20T16:00:00Z" }],
      includeUnavailable: true,
    });
    expect(marked.map((s) => s.available)).toEqual([true, false, false, false, true, true, true]);
  });

  it("adjacent move: the booking's own buffer blocks 18:00 unless the booking is excluded", () => {
    // Booking 16:00-17:00 Cairo, 15 min buffer. With itself in the busy list, 17:00 is hidden;
    // the reschedule lookup excludes it (provider_busy_ranges p_exclude_booking_id).
    const own = { start_at: "2026-12-20T14:00:00Z", end_at: "2026-12-20T15:00:00Z" };
    const withSelf = daySlots("UTC", { booked: [own], bufferMs: 15 * 60000 });
    expect(withSelf.map((s) => cairoHourMinute(s.start))).toEqual([
      "17:30",
      "18:00",
      "18:30",
      "19:00",
    ]);
    const excluded = daySlots("UTC", { booked: [], bufferMs: 15 * 60000 });
    expect(rescheduleChoices(excluded, own.start_at).map((s) => cairoHourMinute(s.start))).toEqual([
      "16:30",
      "17:00",
      "17:30",
      "18:00",
      "18:30",
      "19:00",
    ]);
  });

  it("leaves out slots outside the notice and advance window", () => {
    const slots = daySlots("UTC", { earliestAllowed: new Date("2026-12-20T16:00:00Z") });
    expect(slots.map((s) => cairoHourMinute(s.start))).toEqual(["18:00", "18:30", "19:00"]);
  });

  it("offers only free slots that are not the current time", () => {
    const slots = daySlots("UTC", {
      includeUnavailable: true,
      booked: [{ start_at: "2026-12-20T17:00:00Z", end_at: "2026-12-20T18:00:00Z" }],
    });
    const choices = rescheduleChoices(slots, "2026-12-20T14:00:00.000Z");
    expect(choices.map((s) => cairoHourMinute(s.start))).toEqual([
      "16:30",
      "17:00",
      "17:30",
      "18:00",
    ]);
  });

  it("checks the picked start before sending", () => {
    const freeSlots = daySlots("UTC");
    const sessionMs = rescheduleSessionMs("2026-12-20T14:00:00Z", "2026-12-20T15:00:00Z");
    const base = { currentStartAt: "2026-12-20T14:00:00Z", sessionMs, freeSlots };
    expect(checkRescheduleStart(new Date("2026-12-20T16:00:00Z"), base)).toBe("ok");
    expect(checkRescheduleStart(new Date("2026-12-20T14:00:00Z"), base)).toBe("same_time");
    expect(checkRescheduleStart(new Date("2026-12-20T16:20:00Z"), base)).toBe("not_free");
    expect(checkRescheduleStart(null, base)).toBe("invalid");
    expect(checkRescheduleStart(new Date(NaN), base)).toBe("invalid");
    expect(checkRescheduleStart(new Date("2026-12-20T16:00:00Z"), { ...base, sessionMs: 0 })).toBe(
      "invalid",
    );
  });

  it("fixed-start package (overnight babysitting 18:00 Cairo, 6 h): offers 18:00, not the 08:00/14:00 grid", () => {
    const overnight = { pricing_model: "fixed", duration_min: 360, fixed_start_time: "18:00:00" };
    const rule = rescheduleSlotRule({
      startAt: "2026-12-19T16:00:00Z",
      endAt: "2026-12-19T22:00:00Z",
      serviceMode: "in_person",
      service: overnight,
    });
    expect(rule).toMatchObject({
      slotMinutes: 360,
      fixedStartTime: "18:00:00",
      serviceMode: "in_person",
      online: false,
    });
    const grid = daySlots("UTC", {
      rules: [{ start_time: "08:00:00", end_time: "24:00:00" }],
      slotMinutes: 360,
    });
    expect(grid.map((s) => cairoHourMinute(s.start)).slice(0, 3)).toEqual([
      "08:00",
      "08:30",
      "09:00",
    ]);
    expect(grid.some((s) => cairoHourMinute(s.start) === "14:00")).toBe(true);
    const aligned = daySlots("UTC", {
      rules: [{ start_time: "08:00:00", end_time: "24:00:00" }],
      slotMinutes: rule.slotMinutes,
      fixedStartTime: rule.fixedStartTime,
    });
    const offered = rescheduleOfferedSlots(aligned, "2026-12-19T16:00:00Z", rule.service);
    expect(offered.map((s) => cairoHourMinute(s.start))).toEqual(["18:00"]);
    expect(
      rescheduleOfferedSlots(grid, "2026-12-19T16:00:00Z", rule.service).map((s) =>
        cairoHourMinute(s.start),
      ),
    ).toEqual(["18:00"]);
    expect(rescheduleCounterTimes("18:00", overnight)).toEqual(["18:00"]);
  });

  describe("overnight elder care (18:00 -> 06:00 Cairo, 720 min) uses both days like check_booking_slot", () => {
    const night = (tz: string, extra: Partial<Parameters<typeof buildOvernightSlots>[0]> = {}) => {
      process.env.TZ = tz;
      const day = new Date(2026, 11, 20);
      const next = new Date(2026, 11, 21);
      return buildOvernightSlots({
        fixedStartTime: "18:00:00",
        slotMinutes: 720,
        dayRules: [{ start_time: "08:00:00", end_time: "24:00:00" }],
        nextDayRules: [{ start_time: "00:00:00", end_time: "08:00:00" }],
        dayExceptions: [],
        nextDayExceptions: [],
        nextDayVacation: false,
        booked: [],
        atTime: slotClock(day, true),
        atTimeNext: slotClock(next, true),
        earliestAllowed: new Date("2026-12-01T00:00:00Z"),
        latestAllowed: new Date("2027-01-31T00:00:00Z"),
        bufferMs: 0,
        cairoTime: true,
        ...extra,
      });
    };

    it("crosses midnight only past 24:00", () => {
      expect(overnightEnd("18:00:00", 720)).toBe("06:00");
      expect(overnightEnd("18:00", 360)).toBeNull(); // overnight babysitting ends at 24:00
      expect(overnightEnd(null, 720)).toBeNull();
    });

    for (const tz of ZONES) {
      it(`offers 18:00 -> 06:00 next day with TZ=${tz}`, () => {
        const slots = night(tz);
        expect(slots.map((s) => [s.start.toISOString(), s.end.toISOString()])).toEqual([
          ["2026-12-20T16:00:00.000Z", "2026-12-21T04:00:00.000Z"],
        ]);
      });
    }

    it("the one-day builder can never offer it (the bug)", () => {
      const grid = daySlots("UTC", {
        rules: [{ start_time: "08:00:00", end_time: "24:00:00" }],
        slotMinutes: 720,
        fixedStartTime: "18:00:00",
      });
      expect(grid).toEqual([]);
    });

    it("needs a rule to 24:00 on the day and from 00:00 to the end on the next day", () => {
      expect(
        night("UTC", { dayRules: [{ start_time: "08:00:00", end_time: "23:00:00" }] }),
      ).toEqual([]);
      expect(
        night("UTC", { dayRules: [{ start_time: "19:00:00", end_time: "24:00:00" }] }),
      ).toEqual([]);
      expect(
        night("UTC", { nextDayRules: [{ start_time: "00:00:00", end_time: "05:00:00" }] }),
      ).toEqual([]);
      expect(
        night("UTC", { nextDayRules: [{ start_time: "01:00:00", end_time: "08:00:00" }] }),
      ).toEqual([]);
      expect(night("UTC", { nextDayRules: [] })).toEqual([]);
    });

    it("next-day vacation, blocks on either part and bookings (with buffer) remove it", () => {
      expect(night("UTC", { nextDayVacation: true })).toEqual([]);
      expect(
        night("UTC", { dayExceptions: [{ start_time: "22:00:00", end_time: "23:00:00" }] }),
      ).toEqual([]);
      expect(
        night("UTC", { dayExceptions: [{ start_time: "10:00:00", end_time: "12:00:00" }] }),
      ).toHaveLength(1);
      expect(
        night("UTC", { nextDayExceptions: [{ start_time: "05:00:00", end_time: "07:00:00" }] }),
      ).toEqual([]);
      expect(
        night("UTC", { nextDayExceptions: [{ start_time: "07:00:00", end_time: "09:00:00" }] }),
      ).toHaveLength(1);
      expect(night("UTC", { nextDayExceptions: [{ start_time: null, end_time: null }] })).toEqual(
        [],
      );
      const morning = { start_at: "2026-12-21T04:30:00Z", end_at: "2026-12-21T06:00:00Z" };
      // Touching ranges do not overlap ([) ranges, as in the server); 31 min of buffer does.
      expect(night("UTC", { booked: [morning], bufferMs: 30 * 60000 })).toHaveLength(1);
      expect(night("UTC", { booked: [morning], bufferMs: 31 * 60000 })).toEqual([]);
      expect(
        night("UTC", { booked: [morning], bufferMs: 31 * 60000, includeUnavailable: true })[0]!
          .available,
      ).toBe(false);
    });

    it("Cairo DST nights: 720 min from 18:00 does not end at 06:00, so no slot (server rule)", () => {
      const onNight = (y: number, m: number, d: number) => {
        process.env.TZ = "UTC";
        return buildOvernightSlots({
          fixedStartTime: "18:00:00",
          slotMinutes: 720,
          dayRules: [{ start_time: "08:00:00", end_time: "24:00:00" }],
          nextDayRules: [{ start_time: "00:00:00", end_time: "08:00:00" }],
          dayExceptions: [],
          nextDayExceptions: [],
          nextDayVacation: false,
          booked: [],
          atTime: slotClock(new Date(y, m, d), true),
          atTimeNext: slotClock(new Date(y, m, d + 1), true),
          earliestAllowed: new Date("2027-01-01T00:00:00Z"),
          latestAllowed: new Date("2027-12-31T00:00:00Z"),
          bufferMs: 0,
          cairoTime: true,
          includeUnavailable: true,
        });
      };
      // Spring forward at midnight 29 -> 30 Apr 2027: 18:00 + 720 min = 07:00 Cairo.
      expect(onNight(2027, 3, 29)).toEqual([]);
      // Fall back at midnight 28 -> 29 Oct 2027: 18:00 + 720 min = 05:00 Cairo.
      expect(onNight(2027, 9, 28)).toEqual([]);
      // A normal night (15 Jun 2027, summer time): 18:00 -> 06:00 Cairo.
      const normal = onNight(2027, 5, 15);
      expect(normal.map((s) => [cairoHourMinute(s.start), cairoHourMinute(s.end)])).toEqual([
        ["18:00", "06:00"],
      ]);
      expect(+normal[0]!.end - +normal[0]!.start).toBe(720 * 60000);
    });

    it("respects min notice and max advance on the start", () => {
      expect(night("UTC", { earliestAllowed: new Date("2026-12-20T16:00:01Z") })).toEqual([]);
      expect(night("UTC", { latestAllowed: new Date("2026-12-20T15:59:59Z") })).toEqual([]);
    });

    it("reschedule keeps the 12 h session and offers only that start", () => {
      const rule = rescheduleSlotRule({
        startAt: "2026-12-19T16:00:00Z",
        endAt: "2026-12-20T04:00:00Z",
        service: { pricing_model: "fixed", duration_min: 720, fixed_start_time: "18:00:00" },
      });
      expect(rule).toMatchObject({ slotMinutes: 720, fixedStartTime: "18:00:00" });
      const offered = rescheduleOfferedSlots(night("UTC"), "2026-12-19T16:00:00Z", rule.service);
      expect(offered.map((s) => s.start.toISOString())).toEqual(["2026-12-20T16:00:00.000Z"]);
    });
  });

  it("hourly and online services keep the usual grid and counter list", () => {
    const hourly = rescheduleSlotRule({
      startAt: "2026-12-20T08:00:00Z",
      endAt: "2026-12-20T11:00:00Z",
      service: { pricing_model: "hourly" },
    });
    expect(hourly).toMatchObject({
      slotMinutes: 180,
      fixedStartTime: null,
      serviceMode: "in_person",
    });
    const online = rescheduleSlotRule({
      startAt: "2026-12-20T08:00:00Z",
      endAt: "2026-12-20T09:00:00Z",
      serviceMode: "online",
      service: null,
    });
    expect(online).toMatchObject({
      slotMinutes: 60,
      fixedStartTime: null,
      serviceMode: "online",
      online: true,
    });
    expect(rescheduleCounterTimes("10:00", { pricing_model: "hourly" }).length).toBeGreaterThan(1);
    const slots = daySlots("UTC");
    expect(
      rescheduleOfferedSlots(slots, "2026-12-20T14:00:00Z", null).map((s) =>
        cairoHourMinute(s.start),
      ),
    ).toEqual(["16:30", "17:00", "17:30", "18:00", "18:30", "19:00"]);
  });

  it("keeps the session length and only the pending/confirmed statuses", () => {
    expect(rescheduleProposal(new Date("2026-12-20T16:00:00Z"), 90 * 60000)).toEqual({
      start: "2026-12-20T16:00:00.000Z",
      end: "2026-12-20T17:30:00.000Z",
    });
    expect(rescheduleProposal(new Date("2026-12-20T16:00:00Z"), 0)).toBeNull();
    expect(rescheduleSlotMinutes(90 * 60000)).toBe(90);
    expect(rescheduleSlotMinutes(10 * 60000)).toBe(30);
    expect(canReschedule("pending")).toBe(true);
    expect(canReschedule("confirmed")).toBe(true);
    expect(canReschedule("in_progress")).toBe(false);
    expect(canReschedule("cancelled")).toBe(false);
    expect(
      canRescheduleBooking({ status: "confirmed", serviceMode: "online", onlineModificationClosed: true }),
    ).toBe(false);
    expect(
      canRescheduleBooking({ status: "confirmed", serviceMode: "online", onlineModificationClosed: false }),
    ).toBe(true);
  });
});

describe("reschedule notice policy (issue #934)", () => {
  const expiry = { pending_ttl_hours: 12, min_hours_before_start: 2, auto_complete_hours: 6 };
  it("a confirmed booking needs only the provider's min_notice_hours, like assert_reschedule_slot", () => {
    expect(rescheduleNoticePolicy("confirmed")).toBe("reschedule");
    expect(slotMinNoticeHours(rescheduleNoticePolicy("confirmed"), 0, expiry)).toBe(0);
    expect(slotMinNoticeHours(rescheduleNoticePolicy("confirmed"), 1, expiry)).toBe(1);
    expect(slotMinNoticeHours(rescheduleNoticePolicy("confirmed"), 6, expiry)).toBe(6);
  });
  it("a pending booking keeps the creation floor (expire_pending_bookings)", () => {
    expect(rescheduleNoticePolicy("pending")).toBe("create");
    expect(slotMinNoticeHours(rescheduleNoticePolicy("pending"), 0, expiry)).toBe(2);
    expect(slotMinNoticeHours(rescheduleNoticePolicy("pending"), 6, expiry)).toBe(6);
  });
});
