import { EGYPT_GOVERNORATES, governorateName } from "../../lib/geo/egyptGovernorates";

/** Translate known display labels only. Persist the original settings value. */
export function customerAreaLabel(name: string, t: (key: string) => string): string {
  const keys: Record<string, string> = {
    "Sheikh Zayed": "customerAreas.sheikhZayed",
    "6th of October": "customerAreas.october",
    Maadi: "customerAreas.maadi",
  };
  return keys[name] ? t(keys[name]) : name;
}

/** A saved city, governorate or area name shown in the UI language (Giza → الجيزة). */
export function localizedPlaceLabel(
  name: string,
  language: string,
  t: (key: string) => string,
): string {
  const raw = name.trim();
  const key = raw.toLowerCase();
  const gov = EGYPT_GOVERNORATES.find(
    (g) => g.code === key || g.name_en.toLowerCase() === key || g.name_ar === raw,
  );
  if (gov) return governorateName(gov.code, language);
  return customerAreaLabel(raw, t);
}
