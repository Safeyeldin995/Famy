import { formatDate } from "@/lib/format";

// Web-only: formatDate reads the web i18n singleton, so this stays out of the shared display module.
export function promoExpiryLabel(
  expiresAt: string | null,
  t: (key: string, opts?: Record<string, unknown>) => string,
  lang: string,
) {
  if (!expiresAt) return null;
  return t("promoCodes.expires", {
    date: formatDate(
      new Date(expiresAt),
      { day: "numeric", month: "short", year: "numeric" },
      lang,
    ),
  });
}
