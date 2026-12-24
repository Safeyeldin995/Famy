import { createHash } from "crypto";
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
  /** Puts claimed rows that were not sent back in the queue, with no attempt counted. */
  release: (ids: string[]) => Promise<void>;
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
  bookingFactsFor?: (
    notificationIds: string[],
    reportProblem: (code: string) => void,
  ) => Promise<Map<string, BookingEmailFacts>>;
  /**
   * Records that emails went out without their booking details. Gets a fixed
   * code and a count only, never an id, an address or a database message.
   */
  reportDetailsProblem?: (message: string) => Promise<void>;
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
  released: number;
};

export function senderDomain(from: string | undefined): string | null {
  const match = /@([A-Za-z0-9.-]+\.[A-Za-z]{2,})>?\s*$/.exec(from ?? "");
  return match ? match[1].toLowerCase() : null;
}

/**
 * Classifies a Resend response: 429 and 5xx retry, other 4xx are permanent.
 * 409 also retries: the same message is still being sent by an earlier request.
 */
export function classifySendFailure(status: number | null): { result: EmailResult; error: string } {
  if (status === null) return { result: "retry", error: "network_error" };
  if (status === 409 || status === 429 || status >= 500)
    return { result: "retry", error: `resend_${status}` };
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
  const problems = new Set<string>();
  let facts = new Map<string, BookingEmailFacts>();
  try {
    facts =
      (await deps.bookingFactsFor?.(
        rows.map((row) => row.notification_id),
        (code) => problems.add(code),
      )) ?? facts;
  } catch {
    problems.add("lookup_failed");
  }
  if (problems.size) {
    const message = `Booking details missing from emails: ${[...problems].join(", ")} (batch of ${rows.length})`;
    console.error("[notificationEmailWorker]", message);
    try {
      await deps.reportDetailsProblem?.(message);
    } catch {
      console.error("[notificationEmailWorker] monitoring log failed");
    }
  }
  return facts;
}

/**
 * One key per notification and exact message. Resend sends a key once in 24
 * hours, so repeating a request whose reply was lost never sends it twice. It
 * refuses a key it saw with a different body (409), which would record a
 * delivered email as failed when the details changed between attempts, so a
 * changed message gets its own key.
 */
export function emailIdempotencyKey(notificationId: string, message: object): string {
  const digest = createHash("sha256").update(JSON.stringify(message)).digest("hex");
  return `famy-notification-${notificationId}-${digest.slice(0, 32)}`;
}

/**
 * Small, because the claim returns its rows in no fixed order: a run that stops
 * part-way through a batch may give back the oldest email in it.
 */
const BATCH_SIZE = 5;
/**
 * No batch and no send starts after this long, except the first of a run, so a
 * slow database cannot stop the queue. What can still follow, a booking lookup
 * (15s at most), one send and the database calls around them, must fit the
 * route's maxDuration in vite.config.ts: a run killed there leaves its rows
 * claimed for five minutes.
 */
export const TIME_BUDGET_MS = 20_000;
export const SEND_TIMEOUT_MS = 10_000;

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
    released: 0,
  };

  let first = true;
  while (first || now() - started < TIME_BUDGET_MS) {
    const rows = await deps.claimBatch(BATCH_SIZE);
    if (!rows.length) break;
    summary.claimed += rows.length;
    const factsById = await bookingFacts(deps, configured ? rows : []);

    for (const [index, row] of rows.entries()) {
      if (!first && now() - started >= TIME_BUDGET_MS) {
        const unsent = rows.slice(index).map((r) => r.id);
        await deps.release(unsent);
        summary.released = unsent.length;
        return summary;
      }
      first = false;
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
        const message = {
          from,
          to: row.to_email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          headers: listUnsubscribeHeaders(unsubscribe),
        };
        outcome = await deps.send({
          ...message,
          idempotencyKey: emailIdempotencyKey(row.notification_id, message),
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
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (!res.ok) return { ok: false, status: res.status };
  const json = (await res.json().catch(() => ({}))) as { id?: unknown };
  return { ok: true, id: typeof json.id === "string" ? json.id : null };
}
