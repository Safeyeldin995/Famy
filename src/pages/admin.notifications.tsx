import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { BellRing, Mail, RotateCcw, Send, Smartphone } from "lucide-react";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminCampaignsPanel } from "@/components/admin/AdminCampaignsPanel";
import { adminDate, adminLabel } from "@/components/admin/adminPresentation";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { bookingCode } from "@/components/admin/operations";
import {
  errorKey,
  isRetryable,
  isTestChannelSettled,
  isValidTestEmail,
  notificationStatusTone,
  useAdminNotificationLog,
  useAdminNotificationOverview,
  useAdminRetryNotification,
  useAdminSendTestNotification,
  useAdminTestNotificationResult,
  type TestChannelResult,
  type NotificationChannel,
  type NotificationLogFilters,
  type NotificationLogRow,
} from "@/lib/db/admin-notification-queries";

import {
  ADMIN_NOTIFICATIONS_TABS as TABS,
  ADMIN_NOTIFICATION_CHANNELS as CHANNELS,
  ADMIN_NOTIFICATION_STATUSES as STATUSES,
  type AdminNotificationsSearch as Search,
  type AdminNotificationsTab as Tab,
} from "./admin.notifications.search";

const PAGE_SIZE = 50;

const routeApi = getRouteApi("/admin/notifications");

export function AdminNotificationsRoute() {
  return <AdminNotifications search={routeApi.useSearch()} />;
}

const TONE: Record<ReturnType<typeof notificationStatusTone>, string> = {
  ok: "bg-success/15 text-success",
  warn: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  bad: "bg-coral/15 text-coral",
  muted: "bg-muted text-muted-foreground",
};

export function AdminNotifications({ search }: { search: Search }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const setTab = (tab: Tab) => void navigate({ to: "/admin/notifications", search: { tab } });

  return (
    <main className="space-y-4 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold">{t("adminNotif.title")}</h1>
        {/* #775: the test is reachable from every tab. */}
        <Link
          to="/admin/notifications"
          search={{ tab: "setup" }}
          hash="notification-test"
          className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground"
        >
          <Send className="h-4 w-4" aria-hidden />
          {t("adminNotif.testShortcut")}
        </Link>
      </div>
      <div role="tablist" aria-label={t("adminNotif.title")} className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab}
            role="tab"
            aria-selected={search.tab === tab}
            onClick={() => setTab(tab)}
            className={`focus-ring min-h-11 rounded-full px-4 text-sm font-bold ${
              search.tab === tab
                ? "bg-brand text-brand-foreground"
                : "border border-border bg-surface"
            }`}
          >
            {t(`adminNotif.tabs.${tab}`)}
          </button>
        ))}
      </div>
      {search.tab === "log" ? <LogTab search={search} /> : null}
      {search.tab === "broadcast" ? <AdminCampaignsPanel /> : null}
      {search.tab === "setup" ? <SetupTab /> : null}
    </main>
  );
}

function LogTab({ search }: { search: Search }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const retry = useAdminRetryNotification();

  // "since" is fixed per render of the filter so paging never shifts the window.
  const since = useMemo(
    () => (search.days ? new Date(Date.now() - search.days * 86_400_000).toISOString() : null),
    [search.days],
  );
  const filters: NotificationLogFilters = {
    channel: search.channel ?? null,
    status: search.status ?? null,
    search: query,
    since,
  };
  const q = useAdminNotificationLog(filters, page, PAGE_SIZE);
  const setFilter = (next: Partial<Search>) => {
    setPage(0);
    void navigate({ to: "/admin/notifications", search: { ...search, ...next, tab: "log" } });
  };
  const field = "h-10 rounded-lg border border-border bg-surface px-3 text-sm";

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-[14rem] flex-1 gap-1 text-xs font-semibold">
          {t("adminNotif.log.search")}
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setPage(0);
              setQuery(e.target.value);
            }}
            placeholder={t("adminNotif.log.searchPlaceholder")}
            className={field}
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold">
          {t("adminNotif.log.channel")}
          <select
            value={search.channel ?? ""}
            onChange={(e) =>
              setFilter({
                channel: (e.target.value || undefined) as NotificationChannel | undefined,
              })
            }
            className={field}
          >
            <option value="">{t("adminNotif.log.all")}</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {t(`adminNotif.channel.${c}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">
          {t("adminNotif.log.status")}
          <select
            value={search.status ?? ""}
            onChange={(e) => setFilter({ status: e.target.value || undefined })}
            className={field}
          >
            <option value="">{t("adminNotif.log.all")}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`adminNotif.status.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">
          {t("adminNotif.log.period")}
          <select
            value={search.days ? String(search.days) : ""}
            onChange={(e) =>
              setFilter({ days: e.target.value ? Number(e.target.value) : undefined })
            }
            className={field}
          >
            <option value="">{t("adminNotif.log.allTime")}</option>
            <option value="1">{t("adminNotif.log.lastDay")}</option>
            <option value="7">{t("adminNotif.log.last7")}</option>
            <option value="30">{t("adminNotif.log.last30")}</option>
          </select>
        </label>
      </div>

      {q.isError ? (
        <AdminQueryError
          message={t("adminNotif.log.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : q.isLoading || !q.data ? (
        <div className="h-24 animate-pulse rounded-2xl bg-muted" aria-label={t("common.loading")} />
      ) : q.data.rows.length === 0 ? (
        <p className="rounded-2xl border border-border bg-surface p-5 text-center text-sm">
          {t("adminNotif.log.empty")}
        </p>
      ) : (
        <>
          <p className="text-xs font-semibold text-muted-foreground">
            {t("adminNotif.log.count", { count: q.data.total })}
          </p>
          <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
            <table className="w-full min-w-[820px] text-xs">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border/60">
                  <th className="px-3 py-2 text-start font-semibold">{t("adminNotif.col.date")}</th>
                  <th className="px-3 py-2 text-start font-semibold">
                    {t("adminNotif.col.recipient")}
                  </th>
                  <th className="px-3 py-2 text-start font-semibold">
                    {t("adminNotif.col.notification")}
                  </th>
                  <th className="px-3 py-2 text-start font-semibold">
                    {t("adminNotif.col.channel")}
                  </th>
                  <th className="px-3 py-2 text-start font-semibold">
                    {t("adminNotif.col.status")}
                  </th>
                  <th className="px-3 py-2 text-start font-semibold">
                    {t("adminNotif.col.reason")}
                  </th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {q.data.rows.map((row) => (
                  <LogRow
                    key={`${row.channel}-${row.id}`}
                    row={row}
                    language={i18n.language}
                    retrying={retry.isPending && retry.variables?.id === row.id}
                    onRetry={() =>
                      retry.mutate(row, {
                        onSuccess: () => toast.success(t("adminNotif.log.retryQueued")),
                        onError: (e) =>
                          toast.error(adminErrorText(t, e, t("adminNotif.log.retryError"))),
                      })
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-3">
            <button
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="focus-ring min-h-11 rounded-lg border border-border px-4 text-sm font-semibold disabled:opacity-40"
            >
              {t("adminNotif.log.prev")}
            </button>
            <span className="text-xs tabular-nums text-muted-foreground">
              {t("adminNotif.log.page", {
                page: page + 1,
                pages: Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)),
              })}
            </span>
            <button
              disabled={(page + 1) * PAGE_SIZE >= q.data.total}
              onClick={() => setPage((p) => p + 1)}
              className="focus-ring min-h-11 rounded-lg border border-border px-4 text-sm font-semibold disabled:opacity-40"
            >
              {t("adminNotif.log.next")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function LogRow({
  row,
  language,
  retrying,
  onRetry,
}: {
  row: NotificationLogRow;
  language: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const ar = language.startsWith("ar");
  const title = (ar ? row.title_ar : row.title_en) || row.title_ar || row.title_en || "—";
  return (
    <tr className="border-b border-border/40 align-top">
      <td className="whitespace-nowrap px-3 py-2">{adminDate(row.created_at, language)}</td>
      <td className="px-3 py-2">
        <span className="block font-semibold">{row.recipient_name ?? "—"}</span>
        {row.recipient_phone ? (
          <span dir="ltr" className="block tabular-nums text-muted-foreground">
            {row.recipient_phone}
          </span>
        ) : null}
      </td>
      <td className="max-w-[18rem] break-words px-3 py-2">
        <span className="block font-semibold">{title}</span>
        {row.booking_id ? (
          <Link
            to={"/admin/bookings" as const}
            search={{ booking: row.booking_id } as never}
            className="text-brand hover:underline"
          >
            <bdi dir="ltr">{bookingCode(row.booking_id)}</bdi>
          </Link>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-3 py-2">{t(`adminNotif.channel.${row.channel}`)}</td>
      <td className="whitespace-nowrap px-3 py-2">
        <span
          className={`rounded-full px-2 py-0.5 font-bold ${TONE[notificationStatusTone(row.status)]}`}
        >
          {t(`adminNotif.status.${row.status}`, { defaultValue: adminLabel(row.status, language) })}
        </span>
      </td>
      <td className="max-w-[14rem] break-words px-3 py-2 text-muted-foreground">
        {row.error
          ? t(`adminNotif.error.${errorKey(row.error)}`, {
              defaultValue: t("adminNotif.error.other"),
            })
          : "—"}
      </td>
      <td className="px-3 py-2 text-end">
        {isRetryable(row) ? (
          <button
            onClick={onRetry}
            disabled={retrying}
            className="focus-ring inline-flex min-h-11 items-center gap-1 rounded-lg border border-border px-3 text-xs font-bold disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            {t("adminNotif.log.retry")}
          </button>
        ) : null}
      </td>
    </tr>
  );
}

function TestChannelLine({
  label,
  result,
  loading,
  timedOut,
}: {
  label: string;
  result: TestChannelResult;
  loading: boolean;
  /** Two minutes passed and polling stopped while this channel was still pending. */
  timedOut: boolean;
}) {
  const { t } = useTranslation();
  const status = result?.status ?? null;
  const stillPending = timedOut && !isTestChannelSettled(result);
  const text = loading
    ? t("adminNotif.status.processing")
    : stillPending
      ? t("adminNotif.setup.testStillPending")
      : status
        ? t(`adminNotif.status.${status}`, { defaultValue: status })
        : t("adminNotif.setup.testNotSent");
  const reason = result?.error
    ? t(`adminNotif.error.${errorKey(result.error)}`, {
        defaultValue: t("adminNotif.error.other"),
      })
    : null;
  return (
    <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>{label}</span>
      <span className="flex items-center gap-2">
        {reason ? <span className="text-xs text-muted-foreground">{reason}</span> : null}
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-bold ${
            TONE[status ? notificationStatusTone(status) : "muted"]
          }`}
        >
          {text}
        </span>
      </span>
    </p>
  );
}

function SetupTab() {
  const { t, i18n } = useTranslation();
  const q = useAdminNotificationOverview();
  const sendTest = useAdminSendTestNotification();
  const [testEmail, setTestEmail] = useState("");
  const [testRun, setTestRun] = useState<{ id: string; startedAt: number } | null>(null);
  const testResult = useAdminTestNotificationResult(testRun?.id ?? null, testRun?.startedAt ?? 0);
  const testEmailValid = isValidTestEmail(testEmail);
  // Polling stops after two minutes; flip pending channels to a final word then.
  const [testTimedOut, setTestTimedOut] = useState(false);
  useEffect(() => {
    setTestTimedOut(false);
    if (!testRun) return;
    const left = Math.max(0, testRun.startedAt + 120_000 - Date.now());
    const id = window.setTimeout(() => setTestTimedOut(true), left + 1_000);
    return () => window.clearTimeout(id);
  }, [testRun]);
  const testCardRef = useRef<HTMLDivElement>(null);
  const ready = !!q.data;
  useEffect(() => {
    if (!ready || typeof window === "undefined") return;
    if (window.location.hash !== "#notification-test") return;
    testCardRef.current?.scrollIntoView({ block: "start" });
    document.getElementById("admin-test-email")?.focus({ preventScroll: true });
  }, [ready]);

  if (q.isError) {
    return (
      <AdminQueryError
        message={t("adminNotif.setup.loadError")}
        error={q.error}
        onRetry={() => q.refetch()}
      />
    );
  }
  if (q.isLoading || !q.data) {
    return (
      <div className="h-32 animate-pulse rounded-2xl bg-muted" aria-label={t("common.loading")} />
    );
  }
  const o = q.data;
  const emailChecked = !!o.email_status?.checked_at;
  const emailOn = o.email_status?.configured === true;
  const card = "rounded-2xl border border-border bg-surface p-4";
  const stat = (label: string, value: number | string) => (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="text-sm">{label}</span>
      <span className="text-lg font-extrabold tabular-nums">{value}</span>
    </div>
  );

  return (
    <section className="grid gap-3 md:grid-cols-2">
      <div className={card}>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-extrabold">
          <Smartphone className="h-4 w-4 text-brand" aria-hidden />
          {t("adminNotif.setup.devices")}
        </h2>
        {stat(t("adminNotif.setup.android"), o.devices.android)}
        {stat(t("adminNotif.setup.ios"), o.devices.ios)}
        {stat(t("adminNotif.setup.web"), o.devices.web)}
        {stat(
          t("adminNotif.setup.reachable"),
          t("adminNotif.setup.reachableValue", {
            reachable: o.devices.users_reachable,
            total: o.devices.users_total,
          }),
        )}
      </div>

      <div className={card}>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-extrabold">
          <Mail className="h-4 w-4 text-brand" aria-hidden />
          {t("adminNotif.setup.email")}
        </h2>
        <p className="flex items-center gap-2 text-sm">
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-bold ${
              emailOn ? TONE.ok : emailChecked ? TONE.warn : TONE.muted
            }`}
          >
            {emailOn
              ? t("adminNotif.setup.emailOn")
              : emailChecked
                ? t("adminNotif.setup.emailOff")
                : t("adminNotif.setup.emailUnchecked")}
          </span>
          {emailOn && o.email_status.from_domain ? (
            <span dir="ltr" className="text-xs text-muted-foreground">
              {o.email_status.from_domain}
            </span>
          ) : null}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("adminNotif.setup.lastCheck")}{" "}
          {o.email_status.checked_at ? adminDate(o.email_status.checked_at, i18n.language) : "—"}
        </p>
      </div>

      <div className={card}>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-extrabold">
          <BellRing className="h-4 w-4 text-brand" aria-hidden />
          {t("adminNotif.setup.week")}
        </h2>
        {stat(t("adminNotif.setup.pushSent"), o.push_7d.sent ?? 0)}
        {stat(t("adminNotif.setup.pushNoDevice"), o.push_7d.no_device ?? 0)}
        {stat(t("adminNotif.setup.emailSent"), o.email_7d.sent ?? 0)}
        {stat(t("adminNotif.setup.inApp"), o.in_app_7d)}
        <Link
          to="/admin/notifications"
          search={{ tab: "log", status: "failures", days: 7 }}
          className="mt-1 flex items-baseline justify-between gap-3 rounded-lg py-1 text-coral hover:underline"
        >
          <span className="text-sm font-semibold">{t("adminNotif.setup.failures")}</span>
          <span className="text-lg font-extrabold tabular-nums">{o.failures_7d}</span>
        </Link>
      </div>

      <div id="notification-test" ref={testCardRef} className={`${card} scroll-mt-24`}>
        <h2 className="mb-2 text-sm font-extrabold">{t("adminNotif.setup.test")}</h2>
        <label className="block text-xs font-bold text-muted-foreground" htmlFor="admin-test-email">
          {t("adminNotif.setup.testEmailLabel")}
        </label>
        <input
          id="admin-test-email"
          type="email"
          dir="ltr"
          inputMode="email"
          autoComplete="email"
          value={testEmail}
          onChange={(e) => setTestEmail(e.target.value)}
          placeholder="name@example.com"
          aria-invalid={!testEmailValid}
          className="focus-ring mt-1 h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm"
        />
        {!testEmailValid ? (
          <p className="mt-1 text-xs font-semibold text-coral">
            {t("adminNotif.setup.testEmailInvalid")}
          </p>
        ) : null}
        <button
          onClick={() =>
            sendTest.mutate(
              { email: testEmail },
              {
                onSuccess: (id) => setTestRun({ id, startedAt: Date.now() }),
                onError: (e) => {
                  const message = String((e as { message?: string })?.message ?? "");
                  toast.error(
                    /RATE_LIMIT/.test(message)
                      ? t("adminNotif.setup.testRateLimited")
                      : /EMAIL_INVALID/.test(message)
                        ? t("adminNotif.setup.testEmailInvalid")
                        : adminErrorText(t, e, t("adminNotif.setup.testError")),
                  );
                },
              },
            )
          }
          disabled={sendTest.isPending || !testEmailValid}
          className="focus-ring mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden />
          {sendTest.isPending
            ? t("adminNotif.setup.testSending")
            : t("adminNotif.setup.testButton")}
        </button>
        {testRun ? (
          <div className="mt-3 space-y-1" aria-live="polite">
            {testResult.isError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-coral/10 px-3 py-2 text-sm font-semibold text-coral">
                <span>{t("adminNotif.setup.testResultError")}</span>
                <button
                  type="button"
                  onClick={() => void testResult.refetch()}
                  className="focus-ring min-h-11 rounded-lg border border-border bg-surface px-3 text-xs font-bold text-foreground"
                >
                  {t("adminNotif.setup.testRetry")}
                </button>
              </div>
            ) : (
              <>
                <TestChannelLine
                  label={t("adminNotif.channel.push")}
                  result={testResult.data?.push ?? null}
                  loading={testResult.isLoading}
                  timedOut={testTimedOut}
                />
                <TestChannelLine
                  label={t("adminNotif.channel.email")}
                  result={testResult.data?.email ?? null}
                  loading={testResult.isLoading}
                  timedOut={testTimedOut}
                />
              </>
            )}
          </div>
        ) : null}
        <Link
          to="/admin/notifications"
          search={{ tab: "log", days: 1 }}
          className="mt-3 block text-sm font-semibold text-brand hover:underline"
        >
          {t("adminNotif.setup.testSeeResult")}
        </Link>
      </div>
    </section>
  );
}
