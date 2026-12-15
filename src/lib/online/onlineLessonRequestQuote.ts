import { buildBookingQuote } from "@/lib/booking/bookingRequest";

export type OnlineLessonBilling = {
  platform_fee: number;
  vat_percent: number;
};

/** Same arithmetic as `buildBookingQuote` / `tg_validate_booking_service` for online tutoring. */
export function onlineLessonRequestQuote(
  capability: { durationMin: number; price: number },
  billing: OnlineLessonBilling,
  promoDiscount = 0,
): { subtotal: number; fee: number; vat: number; discount: number; total: number } {
  const quote = buildBookingQuote({
    service: null,
    rate: 0,
    hours: 0,
    capability,
    fee: billing.platform_fee,
    vatPercent: billing.vat_percent,
    requirements: [],
    requirementChoices: {},
    travelFee: 0,
    promoDiscount,
  });
  return {
    subtotal: quote.subtotal,
    fee: quote.fee,
    vat: quote.vat,
    discount: promoDiscount,
    total: quote.total,
  };
}

export function onlineLessonRequestTotal(
  capability: { durationMin: number; price: number },
  billing: OnlineLessonBilling,
  promoDiscount = 0,
): number {
  return onlineLessonRequestQuote(capability, billing, promoDiscount).total;
}