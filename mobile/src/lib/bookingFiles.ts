/** File payloads matching the web receipt/calendar actions. No uploads or payment mutation. */
import {
  WALLET_REFUND_DISCLOSURE_AR,
  WALLET_REFUND_DISCLOSURE_EN,
} from "@shared/online/walletRefundDisclosure";

export type BookingFileInfo = {
  id: string;
  provider: string;
  service: string;
  date: string;
  time: string;
  duration: string;
  address: string;
  total: string;
  start: string;
  end: string;
  online?: boolean;
  language?: string;
};
/** The app's i18n `t`; keeps this module free of React. */
export type BookingFileTranslate = (key: string, options?: Record<string, string>) => string;

/** Plain-text receipt in the app language (bookingFiles.* strings). */
export function receiptText(b: BookingFileInfo, t: BookingFileTranslate) {
  const refundLine =
    b.online === true
      ? b.language === "ar"
        ? WALLET_REFUND_DISCLOSURE_AR
        : WALLET_REFUND_DISCLOSURE_EN
      : null;
  return [
    t("bookingFiles.receiptTitle"),
    "========================",
    t("bookingFiles.bookingId", { id: b.id }),
    t("bookingFiles.service", { value: b.service }),
    t("bookingFiles.provider", { value: b.provider }),
    t("bookingFiles.date", { value: b.date }),
    t("bookingFiles.time", { time: b.time, duration: b.duration }),
    t("bookingFiles.address", { value: b.address }),
    t("bookingFiles.total", { value: b.total }),
    "",
    ...(refundLine ? [refundLine, ""] : []),
    t("bookingFiles.thanks"),
  ].join("\n");
}
export function calendarText(b: BookingFileInfo, t: BookingFileTranslate) {
  const stamp = (value: string) =>
    new Date(value)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const escape = (value: string) =>
    value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Famy//Booking//EN",
    "BEGIN:VEVENT",
    `UID:${escape(b.id)}@famy.app`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(b.start)}`,
    `DTEND:${stamp(b.end)}`,
    `SUMMARY:${escape(t("bookingFiles.calendarTitle", { service: b.service }))}`,
    `DESCRIPTION:${escape(t("bookingFiles.calendarProvider", { value: b.provider }))}`,
    `LOCATION:${escape(b.address)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

/**
 * Short text for the system share sheet ("Share booking"). Leaves out the
 * address and price on purpose: the customer picks who receives it.
 */
export function bookingShareMessage(b: BookingFileInfo) {
  if (b.language === "ar") {
    return [
      `حجز على فامي: ${b.service}`,
      `مع ${b.provider}`,
      `يوم ${b.date} الساعة ${b.time} (${b.duration})`,
      `رقم الحجز #${b.id}`,
    ].join("\n");
  }
  return [
    `Famy booking: ${b.service}`,
    `With ${b.provider}`,
    `${b.date} at ${b.time} (${b.duration})`,
    `Booking #${b.id}`,
  ].join("\n");
}
