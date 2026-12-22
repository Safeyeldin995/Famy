import { adminErrorText } from "@/lib/admin/adminErrorText";
import { adminDate, adminLabel } from "@/components/admin/adminPresentation";
import { AdminPicker } from "@/components/admin/AdminPicker";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Send, X } from "lucide-react";
import {
  useAdminCampaigns,
  useCreateCampaign,
  useActivateCampaign,
  useCancelCampaign,
  usePreviewCampaignAudience,
  useAdminCampaignDeliveryCount,
  type CampaignTarget,
} from "@/lib/db/admin-queries";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { AdminResponsiveTable } from "@/components/admin/AdminTable";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import type { AdminTone } from "@/components/admin/statusTones";
import {
  ListSkeleton,
  primaryButton,
  rowDangerButton,
  sectionTitle,
  settingsCard,
} from "@/components/admin/settings/ui";

const CAMPAIGN_TARGETS: CampaignTarget[] = [
  "all",
  "customers",
  "customers_online",
  "customers_in_person",
  "providers",
  "providers_tutoring",
  "providers_babysitting",
];

const STATUS_TONE: Record<string, AdminTone> = {
  draft: "neutral",
  scheduled: "warning",
  sending: "warning",
  sent: "success",
  cancelled: "danger",
};

function toDatetimeLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function CampaignForm({ onCreated }: { onCreated: () => void }) {
  const { t, i18n } = useTranslation();
  const create = useCreateCampaign();
  const preview = usePreviewCampaignAudience();
  const [titleEn, setTitleEn] = useState("");
  const [titleAr, setTitleAr] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [bodyAr, setBodyAr] = useState("");
  const [target, setTarget] = useState<CampaignTarget>("all");
  const [channelPush, setChannelPush] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  useEffect(() => {
    setScheduledFor(toDatetimeLocal());
  }, []);

  const valid = titleEn.trim() && titleAr.trim() && bodyEn.trim() && bodyAr.trim();

  const handlePreview = () => {
    preview.mutate(target, {
      onError: (e: any) => toast.error(adminErrorText(t, e, t("admin.campaigns.audienceError"))),
    });
  };

  const handleCreate = () => {
    if (!valid) {
      toast.error(t("admin.campaigns.fillBothLanguages"));
      return;
    }
    let scheduledIso: string | null = null;
    if (scheduled) {
      if (!scheduledFor.trim()) {
        toast.error(t("admin.campaigns.scheduleRequired"));
        return;
      }
      const when = new Date(scheduledFor);
      if (Number.isNaN(when.getTime())) {
        toast.error(t("admin.campaigns.scheduleInvalid"));
        return;
      }
      if (when.getTime() <= Date.now()) {
        toast.error(t("admin.campaigns.scheduleMustBeFuture"));
        return;
      }
      scheduledIso = when.toISOString();
    }
    create.mutate(
      {
        title_en: titleEn.trim(),
        title_ar: titleAr.trim(),
        body_en: bodyEn.trim(),
        body_ar: bodyAr.trim(),
        target,
        channel_push: channelPush,
        scheduled_for: scheduledIso,
      },
      {
        onSuccess: () => {
          setTitleEn("");
          setTitleAr("");
          setBodyEn("");
          setBodyAr("");
          onCreated();
        },
        onError: (e: any) => toast.error(adminErrorText(t, e, t("admin.campaigns.createError"))),
      },
    );
  };

  return (
    <div className={settingsCard}>
      <h2 className={sectionTitle}>{t("admin.campaigns.newCampaign")}</h2>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input
          dir="ltr"
          value={titleEn}
          onChange={(e) => setTitleEn(e.target.value)}
          placeholder={t("admin.campaigns.titleEnPlaceholder")}
          className="h-10 rounded-xl border border-border bg-surface px-3 text-sm"
        />
        <input
          value={titleAr}
          onChange={(e) => setTitleAr(e.target.value)}
          placeholder={t("admin.campaigns.titleArPlaceholder")}
          dir="rtl"
          className="h-10 rounded-xl border border-border bg-surface px-3 text-sm"
        />
        <textarea
          dir="ltr"
          value={bodyEn}
          onChange={(e) => setBodyEn(e.target.value)}
          rows={3}
          placeholder={t("admin.campaigns.bodyEnPlaceholder")}
          className="resize-none rounded-xl border border-border bg-surface p-2 text-sm sm:col-span-1"
        />
        <textarea
          value={bodyAr}
          onChange={(e) => setBodyAr(e.target.value)}
          rows={3}
          dir="rtl"
          placeholder={t("admin.campaigns.bodyArPlaceholder")}
          className="resize-none rounded-xl border border-border bg-surface p-2 text-sm sm:col-span-1"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <AdminPicker
          aria-label={t("admin.campaigns.target")}
          value={target}
          onChange={(e) => setTarget(e.target.value as CampaignTarget)}
          className="focus-ring h-9 rounded-lg border border-border bg-surface px-2 text-[13px] font-semibold"
        >
          {CAMPAIGN_TARGETS.map((value) => (
            <option key={value} value={value}>
              {adminLabel(value, i18n.language)}
            </option>
          ))}
        </AdminPicker>
        <label className="flex min-h-11 items-center gap-2 text-[13px] font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5 accent-brand"
            checked={channelPush}
            onChange={(e) => setChannelPush(e.target.checked)}
          />
          {t("admin.campaigns.alsoSendPush")}
        </label>
        <label className="flex min-h-11 items-center gap-2 text-[13px] font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5 accent-brand"
            checked={scheduled}
            onChange={(e) => setScheduled(e.target.checked)}
          />
          {t("admin.campaigns.scheduleForLater")}
        </label>
        {scheduled && (
          <input
            type="datetime-local"
            value={scheduledFor}
            onChange={(e) => setScheduledFor(e.target.value)}
            className="h-9 rounded-lg border border-border bg-surface px-2 text-[13px]"
          />
        )}
        <button
          onClick={handlePreview}
          disabled={preview.isPending}
          className="focus-ring ms-auto rounded-lg border border-border px-3 py-1.5 text-[13px] font-bold disabled:opacity-50"
        >
          {preview.isPending ? t("admin.campaigns.counting") : t("admin.campaigns.previewAudience")}
        </button>
      </div>
      {preview.data !== undefined && preview.isSuccess && (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {t("admin.campaigns.estimatedRecipients")}{" "}
          <span className="font-bold text-foreground">{preview.data}</span>
        </p>
      )}

      <button
        onClick={handleCreate}
        disabled={create.isPending || !valid}
        className={`${primaryButton} mt-4`}
      >
        {create.isPending ? t("admin.cancellationReasons.saving") : t("admin.campaigns.saveDraft")}
      </button>
    </div>
  );
}

function CampaignActions({ c }: { c: any }) {
  const { t, i18n } = useTranslation();
  const activate = useActivateCampaign();
  const cancel = useCancelCampaign();
  const preview = usePreviewCampaignAudience();
  const [activateOpen, setActivateOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const inputId = useId();
  const confirmWord = t("admin.campaigns.activateConfirmWord");
  const confirmMatches = useMemo(
    () => confirmText.trim() === confirmWord,
    [confirmText, confirmWord],
  );

  const openActivate = () => {
    setConfirmText("");
    setActivateOpen(true);
    preview.mutate(c.target);
  };

  const runActivate = () => {
    if (!confirmMatches) return;
    activate.mutate(c.id, {
      onSuccess: () => {
        setActivateOpen(false);
        setConfirmText("");
      },
      onError: (e: any) => toast.error(adminErrorText(t, e, t("admin.campaigns.activateError"))),
    });
  };

  return (
    <>
      {c.status === "draft" && (
        <button onClick={openActivate} disabled={activate.isPending} className={primaryButton}>
          <Send className="h-3 w-3" /> {t("admin.campaigns.activate")}
        </button>
      )}
      {(c.status === "draft" || c.status === "scheduled") && (
        <button
          onClick={() =>
            cancel.mutate(c.id, {
              onError: (e: any) =>
                toast.error(adminErrorText(t, e, t("admin.campaigns.cancelError"))),
            })
          }
          disabled={cancel.isPending}
          className={rowDangerButton}
        >
          <X className="h-3 w-3" /> {t("common.cancel")}
        </button>
      )}
      <AdminConfirmModal
        open={activateOpen}
        title={t("admin.campaigns.activateConfirmTitle")}
        body={t("admin.campaigns.activateConfirmBody", {
          target: adminLabel(c.target, i18n.language),
          push: c.channel_push ? t("admin.campaigns.yes") : t("admin.campaigns.no"),
          count: preview.data ?? "…",
        })}
        confirmLabel={t("admin.campaigns.activate")}
        busy={activate.isPending}
        confirmDisabled={!confirmMatches}
        onCancel={() => setActivateOpen(false)}
        onConfirm={runActivate}
      >
        <label className="mt-4 block text-[13px] font-semibold" htmlFor={inputId}>
          {t("admin.campaigns.activateTypeConfirm", { word: confirmWord })}
        </label>
        <input
          id={inputId}
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          className="mt-2 h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm"
          autoComplete="off"
        />
        <p className="mt-2 text-[13px] text-muted-foreground">
          {preview.isPending
            ? t("admin.campaigns.counting")
            : t("admin.campaigns.estimatedRecipients")}{" "}
          <span className="font-bold text-foreground">{preview.data ?? "…"}</span>
        </p>
      </AdminConfirmModal>
    </>
  );
}

function CampaignDelivery({ c }: { c: any }) {
  const { t, i18n } = useTranslation();
  const deliveryQ = useAdminCampaignDeliveryCount(c.status === "sent" ? c.id : undefined);
  return (
    <>
      {t("admin.campaigns.push")}:{" "}
      {c.channel_push ? t("admin.campaigns.yes") : t("admin.campaigns.no")}
      {c.scheduled_for &&
        ` · ${t("admin.campaigns.scheduled")}: ${adminDate(c.scheduled_for, i18n.language)}`}
      {c.status === "sent" &&
        ` · ${t("admin.campaigns.delivered")}: ${deliveryQ.data ?? c.recipient_count ?? "…"}`}
    </>
  );
}

/** «إشعار جماعي»: write in Arabic and English, pick who gets it, see the count, confirm. */
export function AdminCampaignsPanel() {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith("ar");
  const q = useAdminCampaigns();

  return (
    <div className="space-y-4 [&_button]:min-h-11 [overflow-wrap:anywhere]">
      <CampaignForm onCreated={() => q.refetch()} />

      <div className={`${settingsCard} space-y-3`}>
        <h2 className={sectionTitle}>{t("adminNotif.broadcast.history")}</h2>
        {q.isLoading ? (
          <ListSkeleton />
        ) : q.isError ? (
          <AdminQueryError
            message={t("admin.campaigns.loadError")}
            error={q.error}
            onRetry={() => q.refetch()}
          />
        ) : (q.data ?? []).length === 0 ? (
          <AdminEmptyState title={t("admin.campaigns.noCampaigns")} />
        ) : (
          <AdminResponsiveTable
            rows={q.data! as any[]}
            rowKey={(c) => c.id}
            columns={[
              {
                key: "title",
                primary: true,
                header: t("adminNotif.col.notification"),
                cell: (c) => (
                  <>
                    <span className="block">{ar ? c.title_ar || c.title_en : c.title_en}</span>
                    <span className="block text-[13px] font-normal text-muted-foreground">
                      {ar ? c.body_ar || c.body_en : c.body_en}
                    </span>
                  </>
                ),
              },
              {
                key: "status",
                badge: true,
                header: t("adminNotif.col.status"),
                nowrap: true,
                cell: (c) => (
                  <AdminStatusBadge tone={STATUS_TONE[c.status] ?? "neutral"}>
                    {adminLabel(c.status, i18n.language)}
                  </AdminStatusBadge>
                ),
              },
              {
                key: "target",
                header: t("admin.campaigns.target"),
                cell: (c) => adminLabel(c.target, i18n.language),
              },
              {
                key: "delivery",
                header: t("adminNotif.col.channel"),
                cell: (c) => <CampaignDelivery c={c} />,
              },
            ]}
            actions={(c) =>
              c.status === "draft" || c.status === "scheduled" ? <CampaignActions c={c} /> : null
            }
          />
        )}
      </div>
    </div>
  );
}
