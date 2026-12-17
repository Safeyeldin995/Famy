import { afterEach, describe, expect, it } from "vitest";
// Relative imports on purpose: the app's mobile-unit suite runs this same file (D6).
import { buildCandidateSlots, slotClock } from "../freeSlots";
import {
  cairoHourMinute,
  cairoSlotStart,
  canReschedule,
  checkRescheduleStart,
  rescheduleChoices,
  rescheduleProposal,
  rescheduleSessionMs,
  rescheduleSlotMinutes,
} from "../rescheduleModel";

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
        "2026-12-20T15:00:00.000Z",
        "2026-12-20T16:00:00.000Z",
        "2026-12-20T17:00:00.000Z",
      ]);
      expect(slots.map((s) => cairoHourMinute(s.start))).toEqual(["16:00", "17:00", "18:00", "19:00"]);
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
    expect(marked.map((s) => s.available)).toEqual([true, false, true, true]);
  });

  it("adjacent move: the booking's own buffer blocks 18:00 unless the booking is excluded", () => {
    // Booking 16:00-17:00 Cairo, 15 min buffer. With itself in the busy list, 17:00 is hidden;
    // the reschedule lookup excludes it (provider_busy_ranges p_exclude_booking_id).
    const own = { start_at: "2026-12-20T14:00:00Z", end_at: "2026-12-20T15:00:00Z" };
    const withSelf = daySlots("UTC", { booked: [own], bufferMs: 15 * 60000 });
    expect(withSelf.map((s) => cairoHourMinute(s.start))).toEqual(["18:00", "19:00"]);
    const excluded = daySlots("UTC", { booked: [], bufferMs: 15 * 60000 });
    expect(rescheduleChoices(excluded, own.start_at).map((s) => cairoHourMinute(s.start))).toEqual([
      "17:00",
      "18:00",
      "19:00",
    ]);
  });

  it("leaves out slots outside the notice and advance window", () => {
    const slots = daySlots("UTC", { earliestAllowed: new Date("2026-12-20T16:00:00Z") });
    expect(slots.map((s) => cairoHourMinute(s.start))).toEqual(["18:00", "19:00"]);
  });

  it("offers only free slots that are not the current time", () => {
    const slots = daySlots("UTC", { includeUnavailable: true, booked: [{ start_at: "2026-12-20T17:00:00Z", end_at: "2026-12-20T18:00:00Z" }] });
    const choices = rescheduleChoices(slots, "2026-12-20T14:00:00.000Z");
    expect(choices.map((s) => cairoHourMinute(s.start))).toEqual(["17:00", "18:00"]);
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
    expect(checkRescheduleStart(new Date("2026-12-20T16:00:00Z"), { ...base, sessionMs: 0 })).toBe("invalid");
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
  });
});
