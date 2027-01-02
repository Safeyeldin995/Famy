import { afterEach, describe, expect, it, vi } from "vitest";
import { nearestBookableDayLabel } from "../slotDayPresentation";

const originalTz = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTz;
  vi.useRealTimers();
});

describe("nearestBookableDayLabel", () => {
  it("uses Cairo calendar day when cairoTime is true", () => {
    vi.useFakeTimers();
    process.env.TZ = "America/New_York";
    vi.setSystemTime(new Date("2030-06-10T22:00:00.000Z")); // still 11 June in Cairo
    const cairoDay = new Date("2030-06-12T12:00:00.000Z");
    const label = nearestBookableDayLabel(cairoDay, "ar-EG", true, (key, opts) =>
      key === "bookingSlots.nearestAvailable"
        ? `أقرب موعد متاح: ${String(opts?.when ?? "")}`
        : String(key),
    );
    expect(label).toContain("أقرب موعد متاح");
    expect(label).not.toContain("اليوم");
    expect(label).not.toContain("Jun");
  });
});