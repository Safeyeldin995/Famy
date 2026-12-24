import {
  applySentryScrubRules,
  scrubTextWithUrls,
  scrubUnknown,
  type ScrubbableSentryEvent,
} from "@shared/sentry/scrub-core";

export type SentryLikeEvent = ScrubbableSentryEvent;

/** Mobile-local scrubber (avoids cross-package Sentry type drift with the web app). */
export function scrubMobileSentryEvent<T extends SentryLikeEvent>(event: T): T {
  return applySentryScrubRules(event);
}

/** `?name=value`, `&name=value` and `#name=value`, in a URL or inside a sentence. */
const QUERY_VALUE = /([?&#][^\s=&#?]+)=[^\s&#]*/g;

/** The shared patterns are slow on a long unbroken run, and breadcrumbs are cleaned on the JS thread. */
const MAX_TEXT_LENGTH = 2000;
/** The characters of a token, phone number, email or id. */
const TOKEN_CHARACTER = /[\w.%+@-]/;

/** Cuts a long text. The word at the cut goes too: half a token no longer matches its pattern. */
function cutText(text: string): string {
  if (text.length <= MAX_TEXT_LENGTH) return text;
  let end = MAX_TEXT_LENGTH;
  while (end > 0 && TOKEN_CHARACTER.test(text.charAt(end - 1))) end--;
  return `${text.slice(0, end)}...`;
}

function cutStrings(value: unknown): unknown {
  if (typeof value === "string") return cutText(value);
  if (Array.isArray(value)) return value.map(cutStrings);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cutStrings(item)]));
  }
  return value;
}

/**
 * Cleans a breadcrumb before it is stored. The SDK copies every breadcrumb to the native SDK, and
 * a native crash (Android NDK, iOS) is sent from there without passing through beforeSend.
 */
export function scrubMobileBreadcrumb<
  T extends { message?: string; data?: Record<string, unknown> },
>(crumb: T): T {
  const clean = { ...crumb };
  if (clean.message) {
    clean.message = scrubTextWithUrls(cutText(clean.message).replace(QUERY_VALUE, "$1"));
  }
  if (clean.data) {
    // Console arguments can be whole objects: a database error can hold the full row. The message
    // keeps the text of strings and errors; a plain object is only "[object Object]" there.
    const { arguments: _objects, ...rest } = clean.data;
    const data = cutStrings(rest) as Record<string, unknown>;
    if (typeof data.url === "string") data.url = data.url.replace(QUERY_VALUE, "$1");
    clean.data = scrubUnknown(data) as Record<string, unknown>;
  }
  return clean;
}
