import type { Event, EventHint, SpanJSON } from "@sentry/core";
import { applySentryScrubRules, scrubSpan } from "./scrub-core";

/** Strip PII, secrets, and long identifiers before events leave the client or server. */
export function scrubSentryEvent<T extends Event>(event: T, _hint?: EventHint): T {
  return applySentryScrubRules(event as T & Parameters<typeof applySentryScrubRules>[0]) as T;
}

/** Click and page speed are sent alone, without passing through beforeSend or beforeSendTransaction. */
export function scrubSentrySpan(span: SpanJSON): SpanJSON {
  return scrubSpan(span as SpanJSON & Parameters<typeof scrubSpan>[0]) as SpanJSON;
}
