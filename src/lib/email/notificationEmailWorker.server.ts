import { bookingEmailDetailRows, type BookingEmailFacts } from "./bookingEmailDetails";
import { renderNotificationEmail } from "./notificationEmailTemplate";

/**
 * Sends queued notification emails through Resend. Called by the email worker
 * route after it claims a single-use database ticket.
 *
 * Email counts as configured only when BOTH RESEND_API_KEY and
 * RESEND_FROM_EMAIL are set: the sender must be on a domain verified in
 * Resend, so no default sender is assumed. While unconfigured, claimed rows
 * are closed as not_configured (no backlog that would flood later) and the
 * admin page shows «مش متفعل».
 */

export type ClaimedEmailRow = {
  id: string;
  notification_id: string;
  recipient_user_id: string;
  attempts: number;
  to_email: string | null;
  recipient_name: string | null;
  locale: string | null;
  type: string;
  title_ar: string | null;
  title_en: string | null;
  body_ar: string | null;
  body_en: string | null;
  deep_link: string | null;
};

export type EmailResult = "sent" | "retry" | "dead" | "no_email" | "not_configured";

export type EmailWorkerDeps = {
  claimBatch: (size: number) => Promise<ClaimedEmailRow[]>;
  complete: (
    id: string,
    result: EmailResult,
    error: string | null,
    messageId: string | null,
  ) => Promise<void>;
  recordStatus: (configured: boolean, fromDomain: string | null) => Promise<void>;
  send: (message: {
    from: string;
    to: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string;
    headers?: Record<string, string>;
  }) => Promise<{ ok: true; id: string | null } | { ok: false; status: number | null }>;
  env: { apiKey: string | undefined; from: string | undefined; siteOrigin: string };
  /** Signed one-click unsubscribe link for a recipient, or null if unavailable. */
  unsubscribeUrlFor?: (userId: string) => string | null;
  /**
   * Which booking each notification is about (service, date and time), keyed by
   * notification id. Best effort: on an error the emails go out without it.
   */
  bookingFactsFor?: (notificationIds: string[]) => Promise<Map<string, BookingEmailFacts>>;
  now?: () => number;
};

export type EmailWorkerSummary = {
  configured: boolean;
  claimed: number;
  sent: number;
  retry: number;
  dead: number;
  noEmail: number;
  notConfigured: number;
};

export function senderDomain(from: string | undefined): string | null {
  const match = /@([A-Za-z0-9.-]+\.[A-Za-z]{2,})>?\s*$/.exec(from ?? "");
  return match ? match[1].toLowerCase() : null;
}

/** Classifies a Resend response: 429 and 5xx retry, other 4xx are permanent. */
export function classifySendFailure(status: number | null): { result: EmailResult; error: string } {
  if (status === null) return { result: "retry", error: "network_error" };
  if (status === 429 || status >= 500) return { result: "retry", error: `resend_${status}` };
  return { result: "dead", error: `resend_${status}` };
}

/**
 * RFC 8058 one-click unsubscribe headers, required by Gmail and Yahoo for bulk
 * senders. Without a signed link no header is sent rather than a broken one.
 */
export function listUnsubscribeHeaders(url: string | null): Record<string, string> | undefined {
  if (!url) return undefined;
  return {
    "List-Unsubscribe": `<${url}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

async function bookingFacts(
  deps: EmailWorkerDeps,
  rows: ClaimedEmailRow[],
): Promise<Map<string, BookingEmailFacts>> {
  try {
    return (await deps.bookingFactsFor?.(rows.map((row) => row.notification_id))) ?? new Map();
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 120) : "unknown";
    console.error("[notificationEmailWorker] booking details unavailable", message);
    return new Map();
  }
}

const BATCH_SIZE = 25;
const TIME_BUDGET_MS = 20_000;

export async function runEmailWorker(deps: EmailWorkerDeps): Promise<EmailWorkerSummary> {
  const now = deps.now ?? Date.now;
  const started = now();
  const apiKey = deps.env.apiKey?.trim() || "";
  const from = deps.env.from?.trim() || "";
  const domain = senderDomain(from);
  const configured = apiKey.length > 0 && domain !== null;
  await deps.recordStatus(configured, domain);

  const summary: EmailWorkerSummary = {
    configured,
    claimed: 0,
    sent: 0,
    retry: 0,
    dead: 0,
    noEmail: 0,
    notConfigured: 0,
  };

  while (now() - started < TIME_BUDGET_MS) {
    const rows = await deps.claimBatch(BATCH_SIZE);
    if (!rows.length) break;
    summary.claimed += rows.length;
    const factsById = await bookingFacts(deps, configured ? rows : []);

    for (const row of rows) {
      if (!configured) {
        await deps.complete(row.id, "not_configured", "email_not_configured", null);
        summary.notConfigured++;
        continue;
      }
      if (!row.to_email) {
        await deps.complete(row.id, "no_email", null, null);
        summary.noEmail++;
        continue;
      }

      const unsubscribe = deps.unsubscribeUrlFor?.(row.recipient_user_id) ?? null;
      const locale = row.locale === "en" ? "en" : "ar";
      const facts = factsById.get(row.notification_id);
      const rendered = renderNotificationEmail({
        locale,
        recipientName: row.recipient_name,
        titleAr: row.title_ar,
        titleEn: row.title_en,
        bodyAr: row.body_ar,
        bodyEn: row.body_en,
        deepLink: row.deep_link,
        siteOrigin: deps.env.siteOrigin,
        unsubscribeUrl: unsubscribe,
        kind: row.type,
        details: bookingEmailDetailRows(facts, row.type, locale),
        detailsEn: bookingEmailDetailRows(facts, row.type, "en"),
      });

      let outcome: Awaited<ReturnType<EmailWorkerDeps["send"]>>;
      try {
        outcome = await deps.send({
          from,
          to: row.to_email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          // One email per outbox row, even if a retry races a slow success.
          idempotencyKey: `famy-notification-${row.notification_id}`,
          headers: listUnsubscribeHeaders(unsubscribe),
        });
      } catch {
        outcome = { ok: false, status: null };
      }

      if (outcome.ok) {
        await deps.complete(row.id, "sent", null, outcome.id);
        summary.sent++;
      } else {
        const failure = classifySendFailure(outcome.status);
        await deps.complete(row.id, failure.result, failure.error, null);
        if (failure.result === "retry") summary.retry++;
        else summary.dead++;
      }
    }

    if (rows.length < BATCH_SIZE) break;
  }

  return summary;
}

export async function sendWithResend(
  apiKey: string,
  message: Parameters<EmailWorkerDeps["send"]>[0],
): Promise<{ ok: true; id: string | null } | { ok: false; status: number | null }> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": message.idempotencyKey,
    },
    body: JSON.stringify({
      from: message.from,
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
      // No tracking options are requested: Resend click and open tracking are
      // domain settings and must stay off, since rewritten links hurt
      // deliverability.
      ...(message.headers ? { headers: message.headers } : {}),
    }),
  });
  if (!res.ok) return { ok: false, status: res.status };
  const json = (await res.json().catch(() => ({}))) as { id?: unknown };
  return { ok: true, id: typeof json.id === "string" ? json.id : null };
}
