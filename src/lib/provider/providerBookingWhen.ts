/**
 * One way to write a booking's start for providers (#806):
 * «الخميس 3 ديسمبر، 5:00 م» / "Thursday, December 3, 5:00 PM", always Cairo time,
 * Western digits, 12-hour clock in both languages.
 */
export function formatProviderBookingWhen(iso: string, language: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const ar = language.startsWith("ar");
  const locale = ar ? "ar-EG-u-nu-latn" : "en-US";
  const day = new Intl.DateTimeFormat(locale, {
    timeZone: "Africa/Cairo",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: "Africa/Cairo",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return ar ? `${day.replace("،", "")}، ${time}` : `${day}, ${time}`;
}

/** Opening time of a provider step, as «النهارده الساعة 4:00 م» or «الخميس 3 ديسمبر الساعة 4:00 م». */
export function providerStepOpensParts(
  opensAt: Date,
  language: string,
  now: Date,
): { today: boolean; date: string; time: string } {
  const locale = language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-US";
  const dayKey = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d);
  return {
    today: dayKey(opensAt) === dayKey(now),
    date: new Intl.DateTimeFormat(locale, {
      timeZone: "Africa/Cairo",
      weekday: "long",
      day: "numeric",
      month: "long",
    })
      .format(opensAt)
      .replace("،", ""),
    time: new Intl.DateTimeFormat(locale, {
      timeZone: "Africa/Cairo",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(opensAt),
  };
}
