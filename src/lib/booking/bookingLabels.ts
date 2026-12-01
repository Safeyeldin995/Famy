/** Shared display formatting for the When and Review screens; digit policy stays unchanged. */
export function bookingTimeLabel(time: Date, locale: string, cairoTime: boolean) {
  return time.toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
    ...(cairoTime ? { timeZone: "Africa/Cairo" } : {}),
  });
}

export function bookingWhenValues(
  date: Date,
  slot: { start: Date; end: Date },
  locale: string,
  cairoTime: boolean,
) {
  return {
    date: date.toLocaleDateString(locale, {
      weekday: "long",
      month: "long",
      day: "numeric",
    }),
    start: bookingTimeLabel(slot.start, locale, cairoTime),
    end: bookingTimeLabel(slot.end, locale, cairoTime),
  };
}

/**
 * One date-and-time line for the booking summary, in Cairo time like the time picker
 * (#802, #799): «الخميس 3 ديسمبر، 5:00 م» / "Thursday 3 December, 5:00 PM".
 */
export function bookingSummaryDateTime(start: Date, language: string) {
  const ar = language === "ar";
  const locale = ar ? "ar-EG-u-nu-latn" : "en-GB";
  const date = start.toLocaleDateString(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "Africa/Cairo",
  });
  return `${date}${ar ? "، " : ", "}${bookingTimeLabel(start, locale, true)}`;
}

/** True when the phone's clock is not on Cairo time, so the picker says which clock it uses. */
export function deviceTimeDiffersFromCairo(now = new Date()) {
  const cairo = now.toLocaleString("en-US", { timeZone: "Africa/Cairo", hour12: false });
  const local = now.toLocaleString("en-US", { hour12: false });
  return cairo !== local;
}
