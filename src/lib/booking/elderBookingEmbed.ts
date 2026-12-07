/** PostgREST embed for `elder:booking_elders(*)` on a booking (one row per booking). */

import { joinUiParts } from "../format/uiJoin";

export type BookingElderEmbed = {
  full_name: string | null;
  relationship: string | null;
  date_of_birth: string | null;
  elder_mobility: string | null;
  elder_conditions: string[] | null;
  medications: string | null;
  allergies: string | null;
  medical_notes: string | null;
  doctor_name: string | null;
  doctor_phone: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
};

function asElderRow(value: unknown): BookingElderEmbed | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const str = (k: string): string | null => {
    const v = row[k];
    if (v == null) return null;
    return typeof v === "string" ? v : null;
  };
  const conditions = (() => {
    const v = row.elder_conditions;
    if (v == null) return null;
    if (!Array.isArray(v)) return null;
    const parts = v.filter((x): x is string => typeof x === "string" && x.trim() !== "");
    return parts.length ? parts : null;
  })();
  return {
    full_name: str("full_name"),
    relationship: str("relationship"),
    date_of_birth: str("date_of_birth"),
    elder_mobility: str("elder_mobility"),
    elder_conditions: conditions,
    medications: str("medications"),
    allergies: str("allergies"),
    medical_notes: str("medical_notes"),
    doctor_name: str("doctor_name"),
    doctor_phone: str("doctor_phone"),
    emergency_contact_name: str("emergency_contact_name"),
    emergency_contact_phone: str("emergency_contact_phone"),
  };
}

export function parseBookingElderEmbed(value: unknown): BookingElderEmbed | null {
  if (value == null) return null;
  if (Array.isArray(value)) return asElderRow(value[0]);
  return asElderRow(value);
}

export function formatBookingElderConditions(
  conditions: string[] | null | undefined,
  language: string,
): string | null {
  if (!conditions?.length) return null;
  return joinUiParts(conditions, language);
}