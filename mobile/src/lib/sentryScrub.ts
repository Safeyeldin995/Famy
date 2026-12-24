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

/**
 * Cleans a breadcrumb before it is stored. The SDK copies every breadcrumb to the native SDK, and
 * a native crash (Android NDK, iOS) is sent from there without passing through beforeSend.
 */
export function scrubMobileBreadcrumb<
  T extends { message?: string; data?: Record<string, unknown> },
>(crumb: T): T {
  const clean = { ...crumb };
  if (clean.message) {
    clean.message = scrubTextWithUrls(clean.message.replace(QUERY_VALUE, "$1"));
  }
  if (clean.data) {
    // Console arguments are whole objects: a database error can hold the full row.
    // The message already has their text.
    const { arguments: _objects, ...data } = clean.data;
    if (typeof data.url === "string") data.url = data.url.replace(QUERY_VALUE, "$1");
    clean.data = scrubUnknown(data) as Record<string, unknown>;
  }
  return clean;
}
