// Famy Patch 3 / Module 4: push delivery worker.
//
// Internal Cron/worker endpoint only — never called from browser code, and
// never linked to any user session. verify_jwt is disabled at the gateway
// (supabase/config.toml) on purpose: verify_jwt only checks that the caller
// presented *some* validly-signed project JWT, and the public anon key
// itself is one (it ships in the browser bundle), so it could never actually
// restrict this endpoint to server/cron callers. Authorization is instead
// enforced entirely inside the function via the constant-time
// Vault notification_worker_secret / x-worker-secret check below, which runs
// before any outbox work. No user, anon, publishable, or service-role key
// is required (or accepted) from the caller — Cron only ever needs to know
// the worker secret. It claims due public.notification_outbox rows via the
// atomic claim_notification_outbox_batch() RPC (row-locked with FOR UPDATE
// SKIP LOCKED so concurrent invocations never double-claim), sends one Web
// Push message per active subscription for that recipient via standard
// VAPID signing, and reports outcomes back onto the outbox row — it never
// returns raw provider responses, secrets, or endpoints to the caller or logs.
//
// Requires these secrets to be set on the Supabase project (via Vault /
// `supabase secrets set`; never committed to the repo):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
// Vault notification_worker_secret is authoritative; NOTIFICATION_WORKER_SECRET
// is an optional environment fallback if the Vault lookup is unavailable.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected automatically by
// the Supabase Edge Runtime for every function.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import {
  buildExpoPushMessages,
  chunkExpoMessages,
  EXPO_PUSH_URL,
  EXPO_RECEIPTS_URL,
  expoTicketsNeedingExpiry,
  RECEIPT_GIVE_UP_HOURS,
  RECEIPT_MIN_AGE_MINUTES,
  receiptErrorCode,
  ticketErrorCode,
  ticketIdsWithTokens,
  type ExpoPushResponse,
  type ExpoReceiptsResponse,
} from "./expo-push.ts";
import {
  DEVICE_PUSH_TOKEN_CHANNEL,
  deviceTokensFromRows,
  PUSH_SUBSCRIPTION_CHANNEL,
} from "./recipient-channels.ts";
import { resolveWorkerSecret } from "./worker-secret.ts";

export { resolveWorkerSecret };

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY");
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY");
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT");
const EXPO_ACCESS_TOKEN = Deno.env.get("EXPO_ACCESS_TOKEN");
const WORKER_SECRET_CACHE_MS = 5 * 60_000;
let workerSecretCache: { value: string; expiresAt: number } | undefined;

async function getWorkerSecret(
  supabase: ReturnType<typeof createClient>,
): Promise<string | undefined> {
  const now = Date.now();
  if (workerSecretCache && now < workerSecretCache.expiresAt)
    return workerSecretCache.value;

  let vaultValue: unknown;
  try {
    const { data, error } = await supabase.rpc("get_notification_worker_secret");
    if (!error) vaultValue = data;
  } catch {
    // Transport failures also use the legacy fallback; never log credential data.
  }
  const value = resolveWorkerSecret(
    vaultValue,
    Deno.env.get("NOTIFICATION_WORKER_SECRET"),
  );
  workerSecretCache = value
    ? { value, expiresAt: now + WORKER_SECRET_CACHE_MS }
    : undefined;
  return value;
}

const BATCH_SIZE = 50;
const STALE_PROCESSING_MINUTES = 5;
const MAX_ATTEMPTS = 5;

const vapidReady = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
if (vapidReady) {
  webpush.setVapidDetails(VAPID_SUBJECT!, VAPID_PUBLIC_KEY!, VAPID_PRIVATE_KEY!);
}

// Constant-time compare so a mistimed response can't leak the secret byte-by-byte.
function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function backoffMinutes(attempts: number): number {
  return Math.min(60, 2 ** attempts);
}

async function markOutboxQueryError(
  supabase: ReturnType<typeof createClient>,
  row: OutboxRow,
): Promise<"failed" | "dead"> {
  const nextAttempts = row.attempts + 1;
  const isDead = nextAttempts >= MAX_ATTEMPTS;
  await supabase
    .from("notification_outbox")
    .update({
      status: isDead ? "dead" : "failed",
      attempts: nextAttempts,
      last_error_safe: "query_error",
      ...(isDead
        ? { processed_at: new Date().toISOString() }
        : {
            next_attempt_at: new Date(Date.now() + backoffMinutes(nextAttempts) * 60_000).toISOString(),
          }),
    })
    .eq("id", row.id);
  return isDead ? "dead" : "failed";
}

type OutboxRow = { id: string; notification_id: string; recipient_user_id: string; attempts: number };

type WebSub = { endpoint: string; p256dh: string; auth_key: string };

async function sendWebPushBatch(
  subs: WebSub[],
  payload: string,
  supabase: ReturnType<typeof createClient>,
): Promise<{ ok: number; failed: number; lastSafeError: string }> {
  let ok = 0;
  let failed = 0;
  let lastSafeError = "";
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
        payload,
      );
      ok++;
    } catch (err: unknown) {
      failed++;
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await supabase.rpc("mark_push_subscription_expired", { p_endpoint: sub.endpoint });
        lastSafeError = lastSafeError || "web_subscription_expired";
      } else {
        lastSafeError = "web_delivery_error";
      }
    }
  }
  return { ok, failed, lastSafeError };
}

async function sendExpoPushBatch(
  tokens: string[],
  title: string,
  body: string,
  deepLink: string,
  tag: string,
  recipient: string,
  outboxId: string,
  supabase: ReturnType<typeof createClient>,
): Promise<{ ok: number; failed: number; lastSafeError: string }> {
  if (!tokens.length) return { ok: 0, failed: 0, lastSafeError: "" };

  let ok = 0;
  let failed = 0;
  let lastSafeError = "";
  for (const batch of chunkExpoMessages(buildExpoPushMessages(tokens, title, body, deepLink, tag, recipient))) {
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: expoHeaders(),
        body: JSON.stringify(batch),
      });
      if (!res.ok) {
        failed += batch.length;
        lastSafeError = `expo_http_${res.status}`;
        continue;
      }
      const json = (await res.json()) as ExpoPushResponse;
      const tickets = json.data ?? [];
      const batchTokens = batch.map((m) => m.to);
      for (const ticket of tickets) {
        if (ticket.status === "ok") ok++;
        else {
          failed++;
          lastSafeError = ticketErrorCode(ticket) ?? "delivery_error";
        }
      }

      const withIds = ticketIdsWithTokens(tickets, batchTokens);
      if (withIds.length) {
        await supabase.from("notification_push_tickets").upsert(
          withIds.map((t) => ({ outbox_id: outboxId, ticket_id: t.ticketId, token: t.token })),
          { onConflict: "ticket_id", ignoreDuplicates: true },
        );
      }

      for (const token of expoTicketsNeedingExpiry(tickets, batchTokens)) {
        await supabase.rpc("mark_device_push_token_expired", { p_token: token });
      }
    } catch {
      failed += batch.length;
      lastSafeError = "expo_request_error";
    }
  }
  return { ok, failed, lastSafeError };
}

function expoHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${EXPO_ACCESS_TOKEN}`;
  return headers;
}

/**
 * Reads Expo receipts for tickets older than RECEIPT_MIN_AGE_MINUTES.
 * An ok ticket only means Expo accepted the message; the receipt says whether
 * Apple/Google accepted it (e.g. InvalidCredentials when the FCM key is not
 * uploaded to EAS, DeviceNotRegistered when the app was removed).
 */
async function checkExpoReceipts(supabase: ReturnType<typeof createClient>): Promise<number> {
  try {
    return await readExpoReceipts(supabase);
  } catch {
    // Receipts are best-effort and must never block sending; the next run retries.
    return 0;
  }
}

async function readExpoReceipts(supabase: ReturnType<typeof createClient>): Promise<number> {
  const olderThan = new Date(Date.now() - RECEIPT_MIN_AGE_MINUTES * 60_000).toISOString();
  const { data: pending } = await supabase
    .from("notification_push_tickets")
    .select("ticket_id, created_at")
    .is("checked_at", null)
    .lte("created_at", olderThan)
    .order("created_at", { ascending: true })
    .limit(300);
  const rows = (pending ?? []) as { ticket_id: string; created_at: string }[];
  if (!rows.length) return 0;

  let applied = 0;
  try {
    const res = await fetch(EXPO_RECEIPTS_URL, {
      method: "POST",
      headers: expoHeaders(),
      body: JSON.stringify({ ids: rows.map((r) => r.ticket_id) }),
    });
    if (!res.ok) return 0;
    const json = (await res.json()) as ExpoReceiptsResponse;
    const receipts = json.data ?? {};
    const giveUpBefore = Date.now() - RECEIPT_GIVE_UP_HOURS * 3_600_000;
    for (const row of rows) {
      const receipt = receipts[row.ticket_id];
      if (receipt) {
        await supabase.rpc("apply_push_ticket_receipt", {
          p_ticket_id: row.ticket_id,
          p_status: receipt.status === "ok" ? "ok" : "error",
          p_error_code: receiptErrorCode(receipt),
        });
        applied++;
      } else if (new Date(row.created_at).getTime() < giveUpBefore) {
        // Expo no longer holds this receipt; stop asking. checked_at without a
        // receipt_status means unknown: neither a delivery nor an error is invented.
        await supabase
          .from("notification_push_tickets")
          .update({ checked_at: new Date().toISOString() })
          .eq("ticket_id", row.ticket_id)
          .is("checked_at", null);
        applied++;
      }
    }
  } catch {
    // Receipts are best-effort; the next run retries.
  }
  return applied;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json", Allow: "POST" },
    });
  }
  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const workerSecret = await getWorkerSecret(supabase);
  if (!workerSecret) {
    return new Response(JSON.stringify({ error: "worker_not_configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
  const presented = req.headers.get("x-worker-secret") || "";
  if (!timingSafeEqual(presented, workerSecret)) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { data: due, error: dueErr } = await supabase.rpc("claim_notification_outbox_batch", {
    p_batch_size: BATCH_SIZE,
    p_stale_minutes: STALE_PROCESSING_MINUTES,
  });

  if (dueErr) {
    return new Response(JSON.stringify({ error: "query_failed" }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
  const receiptsApplied = await checkExpoReceipts(supabase);

  if (!due || due.length === 0) {
    return new Response(JSON.stringify({ processed: 0, ...(receiptsApplied ? { receipts: receiptsApplied } : {}) }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  let noDevice = 0;
  let sent = 0;
  let failed = 0;
  let dead = 0;

  for (const row of due as OutboxRow[]) {
    try {
      const { data: notif } = await supabase
        .from("notifications")
        .select("title_en, title_ar, body_en, body_ar, deep_link")
        .eq("id", row.notification_id)
        .maybeSingle();

      const { data: profile } = await supabase
        .from("profiles")
        .select("locale")
        .eq("id", row.recipient_user_id)
        .maybeSingle();

      const locale = profile?.locale === "en" ? "en" : "ar";
      const title = (locale === "ar" ? notif?.title_ar : notif?.title_en) || notif?.title_en || "Famy";
      const body = (locale === "ar" ? notif?.body_ar : notif?.body_en) || notif?.body_en || "";
      const deepLink = notif?.deep_link || "/";

      const { data: subs, error: subsErr } = await supabase
        .from(PUSH_SUBSCRIPTION_CHANNEL.table)
        .select(PUSH_SUBSCRIPTION_CHANNEL.select)
        .eq("user_id", row.recipient_user_id)
        .is("revoked_at", null);

      const { data: deviceRows, error: deviceErr } = await supabase
        .from(DEVICE_PUSH_TOKEN_CHANNEL.table)
        .select(DEVICE_PUSH_TOKEN_CHANNEL.select)
        .eq("user_id", row.recipient_user_id)
        .is("revoked_at", null);

      if (subsErr || deviceErr) {
        const outcome = await markOutboxQueryError(supabase, row);
        if (outcome === "dead") dead++;
        else failed++;
        continue;
      }

      const webSubs = (subs ?? []) as WebSub[];
      const deviceTokens = deviceTokensFromRows(deviceRows as { token: string | null }[] | null);

      // No active device: the in-app notification still exists, but nothing
      // was pushed. Record that honestly instead of calling it sent.
      if (webSubs.length === 0 && deviceTokens.length === 0) {
        await supabase.from("notification_outbox").update({
          status: "no_device",
          processed_at: new Date().toISOString(),
          attempts: row.attempts + 1,
          last_error_safe: null,
          delivery: { devices: 0, web_ok: 0, web_failed: 0, expo_ok: 0, expo_failed: 0 },
        }).eq("id", row.id);
        noDevice++;
        continue;
      }

      const payload = JSON.stringify({ title, body, deepLink, tag: row.notification_id });
      let lastSafeError = "";
      const delivery = {
        devices: webSubs.length + deviceTokens.length,
        web_ok: 0,
        web_failed: 0,
        expo_ok: 0,
        expo_failed: 0,
      };

      if (webSubs.length > 0) {
        if (vapidReady) {
          const web = await sendWebPushBatch(webSubs, payload, supabase);
          delivery.web_ok = web.ok;
          delivery.web_failed = web.failed;
          lastSafeError = web.lastSafeError;
        } else {
          delivery.web_failed = webSubs.length;
          lastSafeError = "web_push_not_configured";
        }
      }

      if (deviceTokens.length > 0) {
        const native = await sendExpoPushBatch(
          deviceTokens,
          title,
          body,
          deepLink,
          row.notification_id,
          row.recipient_user_id,
          row.id,
          supabase,
        );
        delivery.expo_ok = native.ok;
        delivery.expo_failed = native.failed;
        if (native.lastSafeError) lastSafeError = native.lastSafeError;
      }

      const anySuccess = delivery.web_ok + delivery.expo_ok > 0;
      if (anySuccess) {
        await supabase.from("notification_outbox").update({
          status: "sent",
          processed_at: new Date().toISOString(),
          attempts: row.attempts + 1,
          last_error_safe: delivery.web_failed + delivery.expo_failed > 0 ? lastSafeError || null : null,
          delivery,
        }).eq("id", row.id);
        sent++;
      } else {
        const nextAttempts = row.attempts + 1;
        if (nextAttempts >= MAX_ATTEMPTS) {
          await supabase.from("notification_outbox").update({
            status: "dead", attempts: nextAttempts,
            last_error_safe: lastSafeError || "delivery_error",
            processed_at: new Date().toISOString(),
            delivery,
          }).eq("id", row.id);
          dead++;
        } else {
          await supabase.from("notification_outbox").update({
            status: "failed", attempts: nextAttempts,
            next_attempt_at: new Date(Date.now() + backoffMinutes(nextAttempts) * 60_000).toISOString(),
            last_error_safe: lastSafeError || "delivery_error",
            delivery,
          }).eq("id", row.id);
          failed++;
        }
      }
    } catch {
      const nextAttempts = row.attempts + 1;
      await supabase.from("notification_outbox").update({
        status: nextAttempts >= MAX_ATTEMPTS ? "dead" : "failed",
        attempts: nextAttempts,
        next_attempt_at: new Date(Date.now() + backoffMinutes(nextAttempts) * 60_000).toISOString(),
        last_error_safe: "processing_error",
      }).eq("id", row.id);
      failed++;
    }
  }

  return new Response(JSON.stringify({
    processed: due.length,
    sent,
    noDevice,
    failed,
    dead,
    ...(receiptsApplied ? { receipts: receiptsApplied } : {}),
  }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
