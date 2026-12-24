import { createFileRoute } from "@tanstack/react-router";
import { publicSiteOrigin } from "@/lib/site/publicOrigin.server";
import { z } from "zod";
import {
  runEmailWorker,
  sendWithResend,
  type ClaimedEmailRow,
  type EmailResult,
} from "@/lib/email/notificationEmailWorker.server";
import { loadBookingEmailFacts } from "@/lib/email/bookingEmailDetails";
import { logErrorEvent } from "@/lib/error-logging.server";
import { createUnsubscribeToken, unsubscribeUrl } from "@/lib/email/unsubscribeToken.server";

/**
 * Called every minute by the database (pg_cron + pg_net) while notification
 * emails are queued. Authenticated by a single-use ticket created by the
 * database (claim_notification_email_worker_ticket), so no shared secret is
 * needed. Never returns recipient data.
 */

const BodySchema = z.object({ ticket: z.string().uuid() });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

type RpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
};

function siteOrigin(): string {
  return publicSiteOrigin();
}

export const Route = createFileRoute("/api/notifications/email-worker")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return json({ ok: false, error: "invalid_request" }, 400);
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as unknown as RpcClient;

        const claim = await admin.rpc("claim_notification_email_worker_ticket", {
          p_ticket: parsed.ticket,
        });
        if (claim.error) return json({ ok: false, error: "server_error" }, 500);
        if (claim.data !== true) return json({ ok: false, error: "unauthorized" }, 401);

        const apiKey = process.env.RESEND_API_KEY?.trim();
        try {
          const summary = await runEmailWorker({
            env: { apiKey, from: process.env.RESEND_FROM_EMAIL, siteOrigin: siteOrigin() },
            unsubscribeUrlFor: (userId) => {
              const token = createUnsubscribeToken(userId);
              return token ? unsubscribeUrl(siteOrigin(), token) : null;
            },
            bookingFactsFor: (ids, reportProblem) =>
              loadBookingEmailFacts(supabaseAdmin, ids, reportProblem),
            // Shown to the admin in monitoring (error_logs).
            reportDetailsProblem: (message) =>
              logErrorEvent({
                source: "server",
                messageSafe: message,
                contextRoute: "/api/notifications/email-worker",
                contextLabel: "email_booking_details_missing",
              }),
            recordStatus: async (configured, fromDomain) => {
              await admin.rpc("record_email_delivery_status", {
                p_configured: configured,
                p_from_domain: fromDomain,
              });
            },
            claimBatch: async (size) => {
              const { data, error } = await admin.rpc("claim_notification_email_batch", {
                p_batch_size: size,
                p_stale_minutes: 5,
              });
              if (error) throw new Error("claim_failed");
              return (data ?? []) as ClaimedEmailRow[];
            },
            complete: async (
              id: string,
              result: EmailResult,
              error: string | null,
              messageId: string | null,
            ) => {
              const res = await admin.rpc("complete_notification_email", {
                p_id: id,
                p_result: result,
                p_error: error,
                p_provider_message_id: messageId,
              });
              if (res.error) throw new Error("complete_failed");
            },
            // complete_notification_email counts an attempt for every result, so the
            // rows go back to "queued" directly, still due. The next run may claim them
            // again but not reach the same row again (see BATCH_SIZE).
            release: async (ids) => {
              const { error } = await supabaseAdmin
                .from("notification_email_outbox" as never)
                .update({ status: "queued", processing_started_at: null } as never)
                .in("id", ids)
                .eq("status", "processing");
              if (error) throw new Error("release_failed");
            },
            send: (message) => sendWithResend(apiKey ?? "", message),
          });
          return json({ ok: true, ...summary });
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 120) : "unknown";
          console.error("[api.notifications.email-worker] failed", message);
          return json({ ok: false, error: "server_error" }, 500);
        }
      },
    },
  },
});
