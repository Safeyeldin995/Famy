import { describe, expect, it } from "vitest";
import {
  defaultElderCareDurationHours,
  elderCareBookingDurationReady,
  elderCareDurationHoursValid,
  elderCareHourlyStepperConfig,
  elderCareShowsHourlyDurationPicker,
  normalizeElderCareDurationHours,
} from "../elderCareDuration";

describe("elderCareDuration (home nursing visit)", () => {
  const slug = "elderly-companionship";

  it("defaults to 2 hours and shows the hourly picker", () => {
    expect(defaultElderCareDurationHours(slug)).toBe(2);
    expect(elderCareShowsHourlyDurationPicker(slug)).toBe(true);
    expect(elderCareHourlyStepperConfig(slug)).toEqual({ min: 2, max: 12, step: 2 });
  });

  it("rejects under 2 hours and accepts 2+ (server minimum only)", () => {
    expect(elderCareDurationHoursValid(1, slug)).toBe(false);
    expect(elderCareDurationHoursValid(2, slug)).toBe(true);
    expect(elderCareDurationHoursValid(10, slug)).toBe(true);
    expect(elderCareBookingDurationReady(2, slug)).toBe(true);
    expect(elderCareBookingDurationReady(1, slug)).toBe(false);
  });
});

describe("elderCareDuration (daily care)", () => {
  const slug = "elderly-daily-assistance";

  it("defaults to 4 hours with a 4–12 hour stepper", () => {
    expect(defaultElderCareDurationHours(slug)).toBe(4);
    expect(elderCareHourlyStepperConfig(slug)).toEqual({ min: 4, max: 12, step: 2 });
  });

  it("enforces the 4–12 hour window", () => {
    expect(elderCareDurationHoursValid(3, slug)).toBe(false);
    expect(elderCareDurationHoursValid(4, slug)).toBe(true);
    expect(elderCareDurationHoursValid(12, slug)).toBe(true);
    expect(elderCareDurationHoursValid(13, slug)).toBe(false);
    expect(elderCareBookingDurationReady(6, slug)).toBe(true);
    expect(elderCareBookingDurationReady(2, slug)).toBe(false);
  });

  it("normalizes into the allowed range on the step grid", () => {
    expect(normalizeElderCareDurationHours(3, slug)).toBe(4);
    expect(normalizeElderCareDurationHours(13, slug)).toBe(12);
    expect(normalizeElderCareDurationHours(7, slug)).toBe(8);
  });
});

describe("elderCareDuration (overnight)", () => {
  const slug = "elderly-overnight-assistance";

  it("uses a fixed 12-hour window with no hourly picker", () => {
    expect(defaultElderCareDurationHours(slug)).toBe(12);
    expect(elderCareShowsHourlyDurationPicker(slug)).toBe(false);
    expect(elderCareHourlyStepperConfig(slug)).toBeNull();
    expect(elderCareDurationHoursValid(12, slug)).toBe(true);
    expect(elderCareDurationHoursValid(6, slug)).toBe(false);
    expect(elderCareBookingDurationReady(12, slug, { fixedPackage: true })).toBe(true);
  });
});

describe("elderCareDuration (doctor escort)", () => {
  const slug = "elderly-doctor-escort";

  it("requires at least 2 hours like the server", () => {
    expect(defaultElderCareDurationHours(slug)).toBe(2);
    expect(elderCareDurationHoursValid(1, slug)).toBe(false);
    expect(elderCareDurationHoursValid(2, slug)).toBe(true);
    expect(elderCareDurationHoursValid(8, slug)).toBe(true);
    expect(elderCareBookingDurationReady(2, slug)).toBe(true);
  });
});