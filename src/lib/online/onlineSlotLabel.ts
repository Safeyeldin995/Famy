import { formatLocale } from "@/lib/format/egp";

/** Slot chip text, always with Western digits (the default Arabic locale would use Arabic-Indic). */
export function formatSlotLabel(date: Date, language: string, timeZone: string): string {
  return new Intl.DateTimeFormat(formatLocale(language), {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  }).format(date);
}
