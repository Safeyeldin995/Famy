import { readFailed } from "@/lib/query/readPolicy";
import { Link } from "@tanstack/react-router";
import { proPath } from "@/lib/provider/proPath";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Smartphone, Trash2 } from "lucide-react";
import { QueryError } from "@/components/famio/QueryError";
import { Card } from "@/components/famio/ui";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
  useMyPushSubscriptions,
  useRegisterPushSubscription,
  useRevokePushSubscriptionByEndpoint,
  useRevokePushSubscriptionById,
  type NotificationPreferences,
} from "@/lib/db/queries";
import { getPushAvailability, subscribeToPush, unsubscribeFromPush, type PushAvailability } from "@/lib/push";

type ToggleKey = Extract<keyof NotificationPreferences, `${string}_push` | `${string}_email`>;

function Toggle({ on, onClick, disabled, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      aria-label={label}
      className="relative flex min-h-11 shrink-0 items-center gap-2 disabled:opacity-50"
    >
      <span className={`text-pro-12 font-bold ${on ? "text-brand-text" : "text-muted-foreground"}`}>{t(on ? "providerNotificationPolish.on" : "providerNotificationPolish.off")}</span>
      <span className={`relative h-7 w-12 rounded-full transition-colors ${on ? "bg-brand" : "bg-muted"}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-soft transition-all ${on ? "start-[22px]" : "start-0.5"}`} />
      </span>
    </button>
  );
}

function Row({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-sm font-semibold">{label}</div>
        {sub && <div className="text-pro-12 text-muted-foreground">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

export function NotificationPreferencesPanel({ providerMode = false }: { providerMode?: boolean }) {
  const { t } = useTranslation();
  const prefsQ = useNotificationPreferences();
  const updatePrefs = useUpdateNotificationPreferences();
  const devicesQ = useMyPushSubscriptions();
  const registerPush = useRegisterPushSubscription();
  const revokeByEndpoint = useRevokePushSubscriptionByEndpoint();
  const revokeById = useRevokePushSubscriptionById();
  const [availability, setAvailability] = useState<PushAvailability>(() => getPushAvailability());
  const [enabling, setEnabling] = useState(false);

  const prefs = prefsQ.data;

  const toggle = (key: ToggleKey) => {
    if (!prefs) return;
    updatePrefs.mutate({ [key]: !prefs[key] } as Partial<NotificationPreferences>, {
      onError: (e: any) => toast.error(e?.message ?? t("notifPrefs.saveFailed")),
    });
  };

  const handleEnablePush = async () => {
    setEnabling(true);
    try {
      const payload = await subscribeToPush();
      await registerPush.mutateAsync(payload);
      setAvailability(getPushAvailability());
      toast.success(t("notifPrefs.pushEnabled"));
    } catch (e: any) {
      setAvailability(getPushAvailability());
      if (e?.message === "denied") toast.error(t("notifPrefs.pushDenied"));
      else if (e?.message !== "dismissed") toast.error(e?.message ?? t("notifPrefs.pushFailed"));
    } finally {
      setEnabling(false);
    }
  };

  const handleDisablePush = async () => {
    setEnabling(true);
    try {
      const endpoint = await unsubscribeFromPush();
      if (endpoint) await revokeByEndpoint.mutateAsync(endpoint);
      toast.success(t("notifPrefs.pushDisabled"));
    } catch (e: any) {
      toast.error(e?.message ?? t("notifPrefs.pushFailed"));
    } finally {
      setEnabling(false);
    }
  };

  const categories: { key: ToggleKey; label: string; sub: string }[] = [
    { key: "booking_push", label: t("notifPrefs.bookingUpdates"), sub: t("notifPrefs.bookingUpdatesSub") },
    { key: "chat_push", label: t("notifPrefs.chatMessages"), sub: t("notifPrefs.chatMessagesSub") },
    { key: "reminder_push", label: t("notifPrefs.reminders"), sub: t("notifPrefs.remindersSub") },
    { key: "support_push", label: t("notifPrefs.support"), sub: t("notifPrefs.supportSub") },
    { key: "campaign_push", label: t("notifPrefs.marketing"), sub: t("notifPrefs.marketingSub") },
  ];

  const emailCategories: { key: ToggleKey; label: string; sub: string }[] = [
    { key: "booking_email", label: t("notifPrefs.emailBooking"), sub: t("notifPrefs.emailBookingSub") },
    { key: "reminder_email", label: t("notifPrefs.emailReminders"), sub: t("notifPrefs.emailRemindersSub") },
    ...(providerMode
      ? [{ key: "provider_email" as ToggleKey, label: t("notifPrefs.emailAccount"), sub: t("notifPrefs.emailAccountSub") }]
      : []),
  ];

  if (providerMode && (availability === "unconfigured" || availability === "unsupported" || availability === "denied")) {
    return <Card className="space-y-3 p-4">
      <h2 className="text-sm font-bold">{t("providerPushUnavailable.title")}</h2>
      <p className="text-pro-13 text-muted-foreground">{t("providerPushUnavailable.body")}</p>
      <Link to={proPath("/pro/notifications") as "/pro/notifications"} className="inline-flex min-h-11 items-center rounded-xl px-3 text-pro-13 font-bold text-brand-text">
        {t("providerPushUnavailable.open")}
      </Link>
    </Card>;
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="mb-2 px-1 text-pro-13 font-bold text-muted-foreground">{t("notifPrefs.pushSection")}</h2>
        <Card className="p-4">
          {availability === "unconfigured" || availability === "unsupported" ? (
            <p className="text-xs text-muted-foreground">
              {availability === "unsupported" ? t("notifPrefs.pushUnsupported") : t("notifPrefs.pushUnavailable")}
            </p>
          ) : availability === "denied" ? (
            <p className="text-xs text-brand-text">{t("notifPrefs.pushBlocked")}</p>
          ) : availability === "granted" && (devicesQ.data ?? []).length > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">{t("notifPrefs.pushOnThisDevice")}</p>
              <button
                onClick={handleDisablePush}
                disabled={enabling}
                className="min-h-11 shrink-0 rounded-lg border border-brand px-3 py-1.5 text-xs font-bold text-brand-text disabled:opacity-50"
              >
                {t("notifPrefs.disable")}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">{t("providerNotificationPolish.enable")}</p>
              <button
                onClick={handleEnablePush}
                disabled={enabling}
                className="min-h-11 shrink-0 rounded-lg bg-brand px-3.5 py-1.5 text-xs font-extrabold text-brand-foreground disabled:opacity-50"
              >
                {enabling ? t("notifPrefs.enabling") : t("notifPrefs.enable")}
              </button>
            </div>
          )}
        </Card>
      </div>

      {(devicesQ.data ?? []).length > 0 && (
        <div>
          <h2 className="mb-2 px-1 text-pro-13 font-bold text-muted-foreground">{t("notifPrefs.devices")}</h2>
          <Card className="divide-y divide-border">
            {devicesQ.data!.map((d: any) => (
              <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Smartphone className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate text-sm">{d.device_label || t("notifPrefs.unknownDevice")}</span>
                </div>
                <button
                  onClick={() => revokeById.mutate(d.id, { onError: (e: any) => toast.error(e?.message ?? t("notifPrefs.saveFailed")) })}
                  disabled={revokeById.isPending}
                  aria-label={t("notifPrefs.removeDevice")}
                  className="flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </Card>
        </div>
      )}

      <div>
        <h2 className="mb-2 px-1 text-pro-13 font-bold text-muted-foreground">{t("notifPrefs.categories")}</h2>
        {prefsQ.isLoading ? (
          <div className="h-32 animate-pulse rounded-3xl bg-surface-2" />
        ) : readFailed(prefsQ) ? (
          <QueryError compact onRetry={() => { void prefsQ.refetch(); }} />
        ) : (
          <Card className="divide-y divide-border">
            {categories.map((c) => (
              <Row key={c.key} label={c.label} sub={c.sub}>
                <Toggle label={c.label} on={!!prefs?.[c.key]} onClick={() => toggle(c.key)} disabled={updatePrefs.isPending || !prefs} />
              </Row>
            ))}
          </Card>
        )}
        <p className="mt-2 px-1 text-pro-12 text-muted-foreground">{t("providerNotificationPolish.footer")}</p>
      </div>

      <div>
        <h2 className="mb-2 px-1 text-pro-13 font-bold text-muted-foreground">{t("notifPrefs.emailSection")}</h2>
        {prefsQ.isLoading ? (
          <div className="h-24 animate-pulse rounded-3xl bg-surface-2" />
        ) : readFailed(prefsQ) ? null : (
          <Card className="divide-y divide-border">
            {emailCategories.map((c) => (
              <Row key={c.key} label={c.label} sub={c.sub}>
                <Toggle label={c.label} on={!!prefs?.[c.key]} onClick={() => toggle(c.key)} disabled={updatePrefs.isPending || !prefs} />
              </Row>
            ))}
          </Card>
        )}
        <p className="mt-2 px-1 text-pro-12 text-muted-foreground">{t("notifPrefs.emailNote")}</p>
      </div>
    </div>
  );
}
