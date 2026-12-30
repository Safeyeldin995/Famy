import { paymentCapturedForJoin } from "../livekit/sessionAccess";
import {
  onlineLessonPaymentDeadline,
  parseOnlinePaymentDeadlineSettings,
  type OnlinePaymentDeadlineSettings,
} from "../online/onlineLessonPaymentDeadline";
import type { BookingExpirySettings } from "../booking/pending-expiry";
import { cairoTimeLabel, famyDateLocale } from "../format/cairoTime";

type UpcomingBooking = {
  status?: string | null;
  start_at: string;
  status_changed_at?: string | null;
  payments?: Array<{
    status?: string | null;
    payment_method_type?: string | null;
    reviewed_at?: string | null;
  }> | null;
};

function primaryPayment(booking: UpcomingBooking) {
  const rows = booking.payments ?? [];
  return rows.find((p) => p.status !== "failed") ?? rows[0] ?? null;
}

export function providerUpcomingBookingSubtitle(
  booking: UpcomingBooking,
  expirySettings: BookingExpirySettings | OnlinePaymentDeadlineSettings | undefined,
  locale: "ar" | "en",
): { key: string; params: Record<string, string> } | null {
  if (String(booking.status ?? "") !== "confirmed") return null;
  const payment = primaryPayment(booking);
  if (paymentCapturedForJoin(payment)) return null;
  const confirmedAt = booking.status_changed_at;
  if (!confirmedAt) {
    return { key: "proHome.upcomingAwaitingPayment", params: {} };
  }
  const deadline = onlineLessonPaymentDeadline(
    confirmedAt,
    booking.start_at,
    parseOnlinePaymentDeadlineSettings(expirySettings),
    payment?.status === "rejected" ? payment.reviewed_at : null,
  );
  const time = cairoTimeLabel(deadline, famyDateLocale(locale), {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return { key: "proHome.upcomingAwaitingPaymentBy", params: { time } };
}
