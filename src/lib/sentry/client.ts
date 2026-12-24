import { scrubSentryEvent, scrubSentrySpan } from "./scrub";

type SentryModule = typeof import("@sentry/react");

let sentry: SentryModule | null = null;
let loading = false;
/** Errors reported before the SDK finished loading, sent once it is ready. */
const pending: Array<{ error: unknown; context?: Record<string, unknown> }> = [];
const MAX_PENDING = 20;

function readDsn(): string | undefined {
  if (import.meta.env.SSR) return undefined;
  const fromVite = import.meta.env.VITE_SENTRY_DSN;
  return typeof fromVite === "string" && fromVite.trim() ? fromVite.trim() : undefined;
}

function send(Sentry: SentryModule, error: unknown, context?: Record<string, unknown>) {
  Sentry.withScope((scope) => {
    if (context) scope.setContext("famy", context);
    Sentry.captureException(error);
  });
}

/**
 * The Sentry SDK (with tracing) is a large script, so it loads after the page is
 * interactive instead of in the entry bundle (#725). Errors reported meanwhile are
 * queued; our own error_log (ClientErrorMonitoringBridge) covers the first seconds.
 */
export function initSentryClient(): void {
  if (sentry || loading || typeof window === "undefined") return;
  const dsn = readDsn();
  if (!dsn) return;
  loading = true;

  const start = () => {
    import("@sentry/react")
      .then((Sentry) => {
        Sentry.init({
          dsn,
          environment: import.meta.env.MODE,
          // Set at build time from the deploy's commit (vite.config.ts), so errors map to a deploy.
          release: import.meta.env.VITE_APP_RELEASE || undefined,
          sendDefaultPii: false,
          beforeSend: scrubSentryEvent,
          beforeSendTransaction: scrubSentryEvent,
          beforeSendSpan: scrubSentrySpan,
          integrations: [Sentry.browserTracingIntegration()],
          tracesSampleRate: import.meta.env.PROD ? 0.1 : 1,
        });
        sentry = Sentry;
        for (const item of pending.splice(0)) send(Sentry, item.error, item.context);
      })
      .catch(() => {
        loading = false;
        pending.length = 0;
      });
  };

  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(start, { timeout: 5000 });
  } else {
    window.setTimeout(start, 3000);
  }
}

export function captureSentryException(error: unknown, context?: Record<string, unknown>): void {
  if (sentry) {
    send(sentry, error, context);
    return;
  }
  if (loading && pending.length < MAX_PENDING) pending.push({ error, context });
}
