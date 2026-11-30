import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// The RPCs below are added by 20261128161700_push_email_honest_delivery.sql
// and are not in the generated types yet.
type UntypedRpc = (
  fn: string,
  args?: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
const rpc: UntypedRpc = (fn, args) =>
  (supabase.rpc as unknown as UntypedRpc).call(supabase, fn, args);

export type NotificationChannel = "push" | "email" | "in_app";

export type NotificationLogStatus =
  | "queued"
  | "processing"
  | "sent"
  | "failed"
  | "dead"
  | "no_device"
  | "opted_out"
  | "no_email"
  | "not_configured"
  | "read"
  | "unread";

export type NotificationLogRow = {
  id: string;
  channel: NotificationChannel;
  status: NotificationLogStatus;
  error: string | null;
  attempts: number;
  created_at: string;
  processed_at: string | null;
  notification_id: string;
  type: string;
  category: string;
  title_ar: string | null;
  title_en: string | null;
  booking_id: string | null;
  recipient_id: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  delivery: {
    devices?: number;
    web_ok?: number;
    web_failed?: number;
    expo_ok?: number;
    expo_failed?: number;
  };
};

export type NotificationLogFilters = {
  channel: NotificationChannel | null;
  /** A status, or "failures" for failed + dead (the «مشاكل» rule). */
  status: string | null;
  search: string;
  since: string | null;
};

export type NotificationLogPage = { total: number; rows: NotificationLogRow[] };

export type NotificationOverview = {
  devices: {
    android: number;
    ios: number;
    web: number;
    users_reachable: number;
    users_total: number;
  };
  push_7d: Record<string, number>;
  email_7d: Record<string, number>;
  in_app_7d: number;
  failures_7d: number;
  email_status: { configured?: boolean; checked_at?: string | null; from_domain?: string | null };
  push_last_processed_at: string | null;
  email_last_processed_at: string | null;
};

export const adminNotificationKeys = {
  all: ["admin", "notifications"] as const,
  overview: ["admin", "notifications", "overview"] as const,
  log: (filters: NotificationLogFilters, page: number, pageSize: number) =>
    ["admin", "notifications", "log", filters, page, pageSize] as const,
};

export function useAdminNotificationOverview() {
  return useQuery({
    queryKey: adminNotificationKeys.overview,
    queryFn: async (): Promise<NotificationOverview> => {
      const { data, error } = await rpc("admin_notification_overview");
      if (error) throw error;
      return data as NotificationOverview;
    },
    refetchInterval: 60_000,
  });
}

export function useAdminNotificationLog(
  filters: NotificationLogFilters,
  page: number,
  pageSize: number,
) {
  return useQuery({
    queryKey: adminNotificationKeys.log(filters, page, pageSize),
    queryFn: async (): Promise<NotificationLogPage> => {
      const { data, error } = await rpc("admin_notification_log", {
        p_channel: filters.channel,
        p_status: filters.status,
        p_search: filters.search.trim() || null,
        p_since: filters.since,
        p_limit: pageSize,
        p_offset: page * pageSize,
      });
      if (error) throw error;
      const payload = (data ?? {}) as { total?: number; rows?: NotificationLogRow[] };
      return { total: Number(payload.total ?? 0), rows: payload.rows ?? [] };
    },
    placeholderData: keepPreviousData,
  });
}

/** Light client check; the server validates the same way. Empty means "my account email". */
export function isValidTestEmail(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  return v.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
}

export function useAdminSendTestNotification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input?: { email?: string }) => {
      const email = input?.email?.trim() || null;
      const { data, error } = await rpc("admin_send_test_notification", { p_email: email });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: adminNotificationKeys.all }),
  });
}

export type TestChannelResult = { status: NotificationLogStatus; error: string | null } | null;
export type TestNotificationResult = { push: TestChannelResult; email: TestChannelResult };

/** Statuses that will not change any more for a test. */
export function isTestChannelSettled(r: TestChannelResult): boolean {
  if (!r) return true;
  return !["queued", "processing", "failed"].includes(r.status);
}

/** Polls one test notification until both channels settle (or two minutes pass). */
export function useAdminTestNotificationResult(notificationId: string | null, startedAt: number) {
  return useQuery({
    queryKey: ["admin", "notifications", "test", notificationId] as const,
    queryFn: async (): Promise<TestNotificationResult> => {
      const { data, error } = await rpc("admin_test_notification_result", {
        p_notification_id: notificationId,
      });
      if (error) throw error;
      const payload = (data ?? {}) as Partial<TestNotificationResult>;
      return { push: payload.push ?? null, email: payload.email ?? null };
    },
    enabled: !!notificationId,
    refetchInterval: (query) => {
      const d = query.state.data;
      if (d && isTestChannelSettled(d.push) && isTestChannelSettled(d.email)) return false;
      return Date.now() - startedAt > 120_000 ? false : 5_000;
    },
  });
}

export function useAdminRetryNotification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: Pick<NotificationLogRow, "id" | "channel">) => {
      const fn =
        row.channel === "email" ? "admin_retry_email_notification" : "admin_retry_notification";
      const { error } = await rpc(fn, { p_id: row.id });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: adminNotificationKeys.all }),
  });
}

/** Rows an admin can resend: failures on push or email, push with no device, unsent emails. */
export function isRetryable(row: Pick<NotificationLogRow, "channel" | "status">): boolean {
  if (row.channel === "push") return ["failed", "dead", "no_device"].includes(row.status);
  if (row.channel === "email")
    return ["failed", "dead", "not_configured", "no_email"].includes(row.status);
  return false;
}

/** Status tone for the log badge. */
export function notificationStatusTone(status: string): "ok" | "warn" | "bad" | "muted" {
  if (status === "sent" || status === "read") return "ok";
  if (status === "failed" || status === "dead") return "bad";
  if (status === "no_device" || status === "no_email" || status === "not_configured") return "warn";
  return "muted";
}

/** Maps stored safe error codes to an i18n key. Unknown codes fall back to "other". */
export function errorKey(code: string): string {
  if (code.startsWith("receipt:")) {
    const inner = code.slice("receipt:".length);
    if (inner === "InvalidCredentials") return "invalidCredentials";
    if (inner === "DeviceNotRegistered") return "deviceNotRegistered";
    if (inner === "MessageRateExceeded") return "rateLimited";
    return "receiptOther";
  }
  if (code === "DeviceNotRegistered") return "deviceNotRegistered";
  if (code === "InvalidCredentials") return "invalidCredentials";
  if (code === "web_push_not_configured") return "webNotConfigured";
  if (code === "email_not_configured") return "emailNotConfigured";
  if (code === "resend_429") return "emailServiceDown";
  if (code.startsWith("resend_4")) return "emailRejected";
  if (code.startsWith("resend_") || code === "network_error") return "emailServiceDown";
  if (code.startsWith("expo_") || code === "delivery_error" || code === "web_delivery_error")
    return "serviceDown";
  if (code === "web_subscription_expired") return "deviceNotRegistered";
  return "other";
}
