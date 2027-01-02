import { isValidLatLng, toLatLng, type LatLng } from "./latLng";
import { areaNameForZone, zoneForAreaName, zoneForPoint, type ServiceZone } from "./serviceZones";

/** Saved row or form fields needed to compare the pin with the chosen service area. */
export type AddressPinAreaFields = {
  area?: string | null;
  lat?: number | null;
  lng?: number | null;
};

export type AddressPinAreaIssue = "missing_area" | "missing_pin" | "pin_outside_chosen_area";

/**
 * Same rule as marketplace eligibility: the pin must fall inside the zone that matches
 * the stored `area` name (settings.service_areas ↔ zones.name_en).
 */
export function addressPinAreaIssue(
  input: AddressPinAreaFields,
  zones: ServiceZone[],
): AddressPinAreaIssue | null {
  const area = input.area?.trim();
  if (!area) return "missing_area";
  const pin = toLatLng(input.lat, input.lng);
  if (!isValidLatLng(pin)) return "missing_pin";
  return pinMatchesChosenArea(pin, area, zones) ? null : "pin_outside_chosen_area";
}

export function pinMatchesChosenArea(pin: LatLng, area: string, zones: ServiceZone[]): boolean {
  const chosen = zoneForAreaName(area, zones);
  if (!chosen) return false;
  const pinZone = zoneForPoint(pin, zones);
  return !!pinZone && pinZone.id === chosen.id;
}

export function addressHasPinAreaMismatch(
  input: AddressPinAreaFields,
  zones: ServiceZone[],
): boolean {
  return addressPinAreaIssue(input, zones) === "pin_outside_chosen_area";
}

/** Web/mobile: moving the pin may switch the chosen service area to match resolve_zone. */
export function applyPinToAddressFields<T extends AddressPinAreaFields & { area?: string | null }>(
  fields: T,
  pos: LatLng,
  zones: ServiceZone[],
  areaNames: string[],
): T {
  const zone = zoneForPoint(pos, zones);
  const area = zone ? areaNameForZone(zone, areaNames) : null;
  return { ...fields, lat: pos.lat, lng: pos.lng, area: area ?? fields.area ?? "" };
}

/** Web/mobile: choosing an area clears a pin that sits in another zone. */
export function applyChosenAreaToAddressFields<T extends AddressPinAreaFields>(
  fields: T,
  area: string,
  zones: ServiceZone[],
): T {
  const zone = zoneForAreaName(area, zones);
  const pin = toLatLng(fields.lat, fields.lng);
  const keepPin = !zone || !isValidLatLng(pin) || zoneForPoint(pin, zones)?.id === zone.id;
  return keepPin ? { ...fields, area } : { ...fields, area, lat: null, lng: null };
}
