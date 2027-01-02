import { paymentCapturedForJoin } from "../livekit/sessionAccess";
import {
  onlineLessonPaymentDeadline,
  parseOnlinePaymentDeadlineSettings,
  type OnlinePaymentDeadlineSettings,
} from "../online/onlineLessonPaymentDeadline";
import type { BookingExpirySettings } from "../booking/pending-expiry";
import { cairoTimeLabel, famyDateLocale } from "../format/cairoTime";
import type { ProviderBookingPaymentSnapshot } from "./fetchProviderBookingsPayments";

type UpcomingBooking = {
  status?: string | null;
  start_at: string;
  status_changed_at?: string | null;
  service_mode?: string | null;
};

function onlineConfirmedAwaitingPayment(
  booking: UpcomingBooking,
  payment: ProviderBookingPaymentSnapshot | null | undefined,
): boolean {
  if (String(booking.service_mode ?? "").toLowerCase() !== "online") return false;
  const method = String(payment?.payment_method_type ?? "").toLowerCase();
  if (method === "cash" || method === "cash_on_delivery") return false;
  return !paymentCapturedForJoin(payment);
}

export function providerUpcomingBookingSubtitle(
  booking: UpcomingBooking,
  payment: ProviderBookingPaymentSnapshot | null | undefined,
  expirySettings: BookingExpirySettings | OnlinePaymentDeadlineSettings | undefined,
  locale: "ar" | "en",
  options: { paymentsLoaded: boolean },
): { key: string; params: Record<string, string> } | null {
  if (!options.paymentsLoaded) return null;
  if (String(booking.status ?? "") !== "confirmed") return null;
  if (!onlineConfirmedAwaitingPayment(booking, payment)) return null;
  const confirmedAt = booking.status_changed_at;
  if (!confirmedAt) {
    return { key: "proHome.upcomingAwaitingPayment", params: {} };
  }
  const rejectedAt =
    payment?.status === "rejected"
      ? (payment.reviewed_at ?? payment.receipt_rejected_at ?? null)
      : (payment?.receipt_rejected_at ?? null);
  const deadline = onlineLessonPaymentDeadline(
    confirmedAt,
    booking.start_at,
    parseOnlinePaymentDeadlineSettings(expirySettings),
    rejectedAt,
  );
  const time = cairoTimeLabel(deadline, famyDateLocale(locale), {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return { key: "proHome.upcomingAwaitingPaymentBy", params: { time } };
}
