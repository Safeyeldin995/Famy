import { describe, expect, it } from "vitest";
import {
  addressHasPinAreaMismatch,
  addressPinAreaIssue,
  pinMatchesChosenArea,
  type AddressPinAreaFields,
} from "../addressPinArea";
import type { ServiceZone } from "../serviceZones";

const zayed: ServiceZone = {
  id: "z",
  name_en: "Sheikh Zayed",
  name_ar: "الشيخ زايد",
  boundary_type: "polygon",
  polygon: [
    { lat: 30.0685, lng: 30.9325 },
    { lat: 30.0881, lng: 30.9723 },
    { lat: 30.0391, lng: 31.0383 },
    { lat: 30.0097, lng: 30.982 },
  ],
  center_lat: null,
  center_lng: null,
  radius_km: null,
};
const october: ServiceZone = {
  id: "o",
  name_en: "6th of October",
  name_ar: "السادس من اكتوبر",
  boundary_type: "polygon",
  polygon: [
    { lat: 29.9426, lng: 30.9199 },
    { lat: 29.9813, lng: 30.8676 },
    { lat: 30.0322, lng: 30.9597 },
    { lat: 29.9741, lng: 31.0041 },
  ],
  center_lat: null,
  center_lng: null,
  radius_km: null,
};
const zones = [zayed, october];
const cairo = { lat: 30.0444, lng: 31.2357 };
const zayedPin = { lat: 30.05, lng: 30.98 };

const row = (patch: Partial<AddressPinAreaFields>): AddressPinAreaFields => ({
  area: "Sheikh Zayed",
  lat: zayedPin.lat,
  lng: zayedPin.lng,
  ...patch,
});

describe("addressPinAreaIssue", () => {
  it("accepts a pin inside the chosen area", () => {
    expect(addressPinAreaIssue(row({}), zones)).toBeNull();
    expect(pinMatchesChosenArea(zayedPin, "Sheikh Zayed", zones)).toBe(true);
  });

  it("rejects a Cairo pin saved with area Sheikh Zayed (launch blocker #1098)", () => {
    expect(addressPinAreaIssue(row({ ...cairo }), zones)).toBe("pin_outside_chosen_area");
    expect(addressHasPinAreaMismatch(row({ ...cairo }), zones)).toBe(true);
    expect(pinMatchesChosenArea(cairo, "Sheikh Zayed", zones)).toBe(false);
  });

  it("rejects a pin in another service zone when the area does not match", () => {
    const octPin = { lat: 29.98, lng: 30.94 };
    expect(addressPinAreaIssue(row({ area: "Sheikh Zayed", ...octPin }), zones)).toBe(
      "pin_outside_chosen_area",
    );
  });

  it("distinguishes missing pin and missing area", () => {
    expect(addressPinAreaIssue(row({ lat: null, lng: null }), zones)).toBe("missing_pin");
    expect(addressPinAreaIssue(row({ area: "" }), zones)).toBe("missing_area");
  });
});
