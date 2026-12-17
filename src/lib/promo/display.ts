import { formatEGP, formatNumber } from "../format/egp";

// Pure helpers only: no "@/" imports, so the mobile app can import this file via @shared.
// Callers pass the language explicitly (web: currentLang(), app: i18n.language).

type PromoDescriptionOffer = { description_en: string | null; description_ar: string | null };
type PromoDiscountOffer = { discount_type: string; discount_value: number };

export function promoDescription(offer: PromoDescriptionOffer, lang: string) {
  if (lang === "ar") return offer.description_ar || offer.description_en;
  return offer.description_en || offer.description_ar;
}

export function promoDiscountLabel(
  offer: PromoDiscountOffer,
  t: (key: string, opts?: Record<string, unknown>) => string,
  lang: string,
) {
  if (offer.discount_type === "percentage") {
    return t("promoCodes.discountPercent", { value: formatNumber(offer.discount_value, lang) });
  }
  return t("promoCodes.discountFixed", {
    amount: formatEGP(offer.discount_value, undefined, lang),
  });
}
