import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCandidateSlots, slotClock } from "../freeSlots";

const originalTz = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTz;
  vi.useRealTimers();
});

describe("buildCandidateSlots flexible grid", () => {
  it("at 19:35 Cairo with 1 hour notice offers 21:00, 21:30 and 22:00 for 90-minute sessions", () => {
    vi.useFakeTimers();
    process.env.TZ = "Africa/Cairo";
    vi.setSystemTime(new Date("2026-12-30T17:35:00.000Z")); // 19:35 Cairo
    const day = new Date(2026, 11, 30);
    const earliestAllowed = new Date("2026-12-30T18:35:00.000Z"); // 20:35 Cairo
    const slots = buildCandidateSlots({
      rules: [{ start_time: "00:30:00", end_time: "23:30:00" }],
      exceptions: [],
      booked: [],
      atTime: slotClock(day, true),
      slotMinutes: 90,
      earliestAllowed,
      latestAllowed: new Date("2027-12-31T00:00:00.000Z"),
      bufferMs: 0,
      cairoTime: true,
    });
    expect(slots.map((s) => s.start.toISOString())).toEqual([
      "2026-12-30T19:00:00.000Z",
      "2026-12-30T19:30:00.000Z",
      "2026-12-30T20:00:00.000Z",
    ]);
  });

  it("removes starts blocked by a 30-minute buffer around an existing booking", () => {
    process.env.TZ = "UTC";
    const day = new Date(2026, 11, 20);
    const occupied = {
      start_at: "2026-12-20T15:00:00.000Z",
      end_at: "2026-12-20T16:30:00.000Z",
    };
    const slots = buildCandidateSlots({
      rules: [{ start_time: "14:00:00", end_time: "20:00:00" }],
      exceptions: [],
      booked: [occupied],
      atTime: slotClock(day, true),
      slotMinutes: 90,
      earliestAllowed: new Date("2026-01-01T00:00:00.000Z"),
      latestAllowed: new Date("2027-01-01T00:00:00.000Z"),
      bufferMs: 30 * 60000,
      cairoTime: true,
    });
    const starts = slots.map((s) => s.start.toISOString());
    expect(starts).toContain("2026-12-20T12:00:00.000Z");
    expect(starts).not.toContain("2026-12-20T14:00:00.000Z");
    expect(starts).not.toContain("2026-12-20T14:30:00.000Z");
  });

  it("does not duplicate a start when two working windows touch", () => {
    const day = new Date(2026, 5, 1);
    const slots = buildCandidateSlots({
      rules: [
        { start_time: "09:00:00", end_time: "12:00:00" },
        { start_time: "12:00:00", end_time: "15:00:00" },
      ],
      exceptions: [],
      booked: [],
      atTime: slotClock(day, false),
      slotMinutes: 60,
      earliestAllowed: new Date(0),
      latestAllowed: new Date("2027-01-01"),
      bufferMs: 0,
    });
    const noon = slots.filter((s) => s.start.getHours() === 12 && s.start.getMinutes() === 0);
    expect(noon).toHaveLength(1);
  });
});