/** Just enough of i18next's `t` for the website and the app, which bundle their own i18next. */
type Translate = (key: string, options: { defaultValue: string }) => string;

/**
 * The text of a booking chat system message, in the reader's language. The
 * stored body is always English, so an unknown key (written by a newer server)
 * shows a neutral line instead of the raw text or the key.
 */
export function systemMessageText(t: unknown, systemKey: string | null | undefined): string {
  const translate = t as Translate;
  const fallback = translate("bookingChat.systemUnknown", { defaultValue: "" });
  if (!systemKey) return fallback;
  return translate(`bookingChat.system.${systemKey}`, { defaultValue: fallback });
}
