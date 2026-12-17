import { adminErrorText } from "@/lib/admin/adminErrorText";
import { validateCategoryEdit } from "@/lib/admin/validateCategoryEdit";
import { adminLabel } from "@/components/admin/adminPresentation";
import {
  ConfirmCatalogButton,
  catalogScreen,
  catalogName,
} from "@/components/admin/CatalogControls";
import { adminLocationLabel } from "@/components/admin/adminLocationLabel";
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useBillingSettings,
  useUpdateBillingSettings,
  useServiceAreasSettings,
  useUpdateServiceAreasSettings,
  usePlatformContent,
  useUpdatePlatformContent,
  useElderCareAllowCompanions,
  useUpdateElderCareAllowCompanions,
  useElderCareCompanionPriceRange,
  useUpdateElderCareCompanionPriceRange,
  type PlatformContentKey,
  useBookingExpirySettings,
  useUpdateBookingExpirySettings,
  useProviderSettlementSettingsAdmin,
  useCancellationPolicyAdmin,
  useUpdateCancellationPolicy,
  type CancellationPolicy,
  useUpdateProviderSettlementSettings,
  useReleaseFeatureSettingsAdmin,
  useUpdateReleaseFeatureSettings,
  useAppReleaseSettingsAdmin,
  useUpdateAppReleaseSettings,
  useProviderReviewSlaHoursAdmin,
  useUpdateProviderReviewSlaHours,
  useStoreLinksSettingsAdmin,
  useUpdateStoreLinksSettings,
  useSupportContactAdmin,
  useUpdateSupportContact,
  normalizeSupportPhone,
  type StoreLinksSettings,
  DEFAULT_STORE_LINKS,
} from "@/lib/db/settings-queries";
import { validateStoreLinksSettings } from "@/lib/storeLinks";
import {
  DEFAULT_APP_RELEASE,
  validateAppReleaseSettings,
  validateAppReleaseAdminSave,
  type AppReleaseSettings,
  type AppReleaseValidationError,
} from "@/lib/appRelease";
import {
  useAdminCategories,
  useSetCategoryActive,
  useSetCategoryOnline,
  useUpdateCategoryNames,
  useAdminReminderRules,
  useCreateReminderRule,
  useSetReminderRuleActive,
} from "@/lib/db/admin-queries";
import { toast } from "sonner";
import { Save, Check, ChevronDown } from "lucide-react";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import {
  FirstLessonGuaranteeSettingsSection,
  LaunchCommissionSettingsSection,
} from "@/components/admin/LaunchOffersSettings";

const SETTINGS_TABS = ["money", "booking", "app"] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];

export const Route = createFileRoute("/admin/settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: SettingsTab } =>
    SETTINGS_TABS.includes(search.tab as SettingsTab) ? { tab: search.tab as SettingsTab } : {},
  component: AdminSettings,
});

/**
 * One settings card. The closed card shows the current value, not an
 * explanation (#777); `subtitle` is accepted for old call sites and ignored.
 */
function SectionCard({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  subtitle?: string;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details
      open={defaultOpen || undefined}
      className="group/settings rounded-2xl border border-border/60 bg-surface p-5 shadow-sm"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-sm font-extrabold">{title}</span>
          {summary ? (
            <span className="mt-1 block text-xs font-semibold text-muted-foreground">
              {summary}
            </span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden
          className="h-5 w-5 shrink-0 transition-transform group-open/settings:rotate-180"
        />
      </summary>
      <div className="mt-4 space-y-3">{children}</div>
    </details>
  );
}

function SaveButton({
  onClick,
  pending,
  saved,
  description,
}: {
  onClick: () => void;
  pending: boolean;
  saved: boolean;
  /** A specific warning for risky changes; the generic one is used when it is not set. */
  description?: string;
}) {
  const { t, i18n } = useTranslation();
  return (
    <ConfirmCatalogButton
      description={description ?? t("adminCatalog.settingsImpact")}
      onConfirm={onClick}
      disabled={pending}
      className="focus-ring inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
    >
      {saved ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
      {pending
        ? t("admin.cancellationReasons.saving")
        : saved
          ? t("admin.settings.saved")
          : t("common.save")}
    </ConfirmCatalogButton>
  );
}

function useSavedFlash(pending: boolean, succeeded: boolean) {
  const [saved, setSaved] = useState(false);
  const wasPending = useState(() => ({ prev: false }))[0];
  useEffect(() => {
    if (wasPending.prev && !pending && succeeded) {
      setSaved(true);
      const t = setTimeout(() => setSaved(false), 1800);
      return () => clearTimeout(t);
    }
    wasPending.prev = pending;
  }, [pending, succeeded]);
  return saved;
}

/**
 * «عمولة فامي» first and open (#766): the in-person rate is shown read-only
 * (an owner decision, never changed from this screen), the online rate is
 * editable, and the launch offer is one tap away.
 */
function CommissionSection() {
  const { t } = useTranslation();
  const q = useBillingSettings();
  const update = useUpdateBillingSettings();
  const [onlineCommission, setOnlineCommission] = useState("");
  useEffect(() => {
    if (q.data) {
      setOnlineCommission(
        q.data.commission_percent_online == null ? "" : String(q.data.commission_percent_online),
      );
    }
  }, [q.data]);
  const onlineCommissionNumber = onlineCommission.trim() === "" ? null : Number(onlineCommission);
  const onlineCommissionValid =
    onlineCommission.trim() === "" ||
    (Number.isFinite(onlineCommissionNumber) &&
      onlineCommissionNumber! >= 0 &&
      onlineCommissionNumber! <= 50);
  const changed = !!q.data && (q.data.commission_percent_online ?? null) !== onlineCommissionNumber;
  const inPerson = q.data?.commission_percent;
  const online = q.data?.commission_percent_online ?? inPerson;
  // Only the online rate changes here; everything else is sent back as stored.
  const save = () =>
    q.data &&
    update.mutate(
      {
        vat_percent: Number(q.data.vat_percent),
        platform_fee: Number(q.data.platform_fee),
        commission_percent: q.data?.commission_percent ?? null,
        commission_percent_online: onlineCommissionNumber,
      },
      {
        onSuccess: () => toast.success(t("admin.settings.saved", "Saved")),
        onError: (error) =>
          toast.error(
            String((error as { message?: string })?.message ?? "").includes("BILLING_INVALID_COMMISSION")
              ? t("admin.settings.commissionRequired")
              : t("common.somethingWentWrong"),
          ),
      },
    );
  return (
    <SectionCard
      title={t("admin.settings.commissionTitle")}
      defaultOpen
      summary={
        q.data
          ? t("admin.settings.commissionSummary", {
              inPerson: inPerson == null ? "—" : `${inPerson}%`,
              online: online == null ? "—" : `${online}%`,
            })
          : undefined
      }
    >
      {q.isLoading ? (
        <p>{t("common.loading")}</p>
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.settings.billingLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <div className="space-y-3">
          <div className="space-y-1 rounded-xl bg-surface-2 p-3">
            <div className="flex flex-wrap justify-between gap-3 font-semibold">
              <span>{t("admin.settings.commissionPercent")}</span>
              <bdi dir="ltr" className="font-extrabold">
                {inPerson == null ? "—" : `${inPerson}%`}
              </bdi>
            </div>
            <p className="text-xs text-muted-foreground">{t("adminCatalog.ownerDecision")}</p>
          </div>
          <label className="block space-y-1">
            <span className="text-pro-13 font-semibold">
              {t("admin.settings.commissionPercentOnline")}
            </span>
            <input
              id="online-rate-input"
              inputMode="decimal"
              dir="ltr"
              value={onlineCommission}
              onChange={(e) => setOnlineCommission(e.target.value)}
              aria-invalid={!onlineCommissionValid || undefined}
              className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
            />
            <span
              className={`block text-xs ${onlineCommissionValid ? "text-muted-foreground" : "font-semibold text-destructive"}`}
            >
              {onlineCommissionValid
                ? t("admin.settings.commissionOnlineHint")
                : t("admin.settings.invalidPercent50")}
            </span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <a
              href="#launch-commission"
              onClick={() => {
                const card = document.getElementById("launch-commission");
                if (card instanceof HTMLDetailsElement) card.open = true;
              }}
              className="focus-ring inline-flex min-h-11 items-center text-sm font-bold text-brand"
            >
              {t("admin.settings.commissionLaunchLink")}
            </a>
            <ConfirmCatalogButton
              description={t("adminCatalog.billingConfirm")}
              onConfirm={save}
              disabled={!onlineCommissionValid || !changed || update.isPending}
            >
              {t("common.save")}
            </ConfirmCatalogButton>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

function BillingSection() {
  const { t } = useTranslation();
  const q = useBillingSettings();
  const update = useUpdateBillingSettings();
  const [vat, setVat] = useState("");
  const [fee, setFee] = useState("");
  useEffect(() => {
    if (q.data) {
      setVat(String(q.data.vat_percent ?? ""));
      setFee(String(q.data.platform_fee ?? ""));
    }
  }, [q.data]);
  const vatNumber = Number(vat);
  const feeNumber = Number(fee);
  // #791: say which field is wrong instead of a grey «حفظ».
  const vatError =
    vat.trim() === "" || !Number.isFinite(vatNumber) || vatNumber < 0 || vatNumber > 100
      ? t("admin.settings.invalidPercent100")
      : null;
  const feeError =
    fee.trim() === "" || !Number.isFinite(feeNumber) || feeNumber < 0
      ? t("admin.settings.invalidAmountZeroUp")
      : null;
  const valid =
    vat.trim() !== "" &&
    fee.trim() !== "" &&
    Number.isFinite(vatNumber) &&
    Number.isFinite(feeNumber) &&
    vatNumber >= 0 &&
    vatNumber <= 100 &&
    feeNumber >= 0;
  const changed =
    !!q.data &&
    (vatNumber !== Number(q.data.vat_percent) || feeNumber !== Number(q.data.platform_fee));
  // VAT and the platform fee are editable; both commissions are passed through
  // exactly as stored, so this card can never change them.
  const save = () =>
    update.mutate(
      {
        vat_percent: vatNumber,
        platform_fee: feeNumber,
        commission_percent: q.data?.commission_percent ?? null,
        commission_percent_online: q.data?.commission_percent_online ?? null,
      },
      {
        onSuccess: () => toast.success(t("admin.settings.saved", "Saved")),
        onError: () => toast.error(t("common.somethingWentWrong")),
      },
    );
  return (
    <SectionCard
      title={t("admin.settings.paymentsTitle")}
      summary={
        q.data
          ? t("admin.settings.billingSummary", {
              vat: q.data.vat_percent ?? 0,
              fee: q.data.platform_fee ?? 0,
            })
          : undefined
      }
    >
      {q.isLoading ? (
        <p>{t("common.loading")}</p>
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.settings.billingLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <div className="space-y-3">
          {(
            [
              ["vatPercent", vat, setVat],
              ["platformFee", fee, setFee],
            ] as const
          ).map(([key, value, set]) => {
            const error = key === "vatPercent" ? vatError : feeError;
            return (
              <label key={key} className="block space-y-1">
                <span className="text-pro-13 font-semibold">{t(`admin.settings.${key}`)}</span>
                <input
                  id={`billing-${key}`}
                  inputMode="decimal"
                  dir="ltr"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  aria-invalid={!!error}
                  aria-describedby={error ? `billing-${key}-error` : undefined}
                  className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
                />
                {error ? (
                  <span
                    id={`billing-${key}-error`}
                    className="block text-pro-13 font-semibold text-coral"
                  >
                    {error}
                  </span>
                ) : null}
              </label>
            );
          })}
          <ConfirmCatalogButton
            description={t("adminCatalog.billingConfirm")}
            onConfirm={save}
            disabled={!valid || !changed || update.isPending}
          >
            {t("common.save")}
          </ConfirmCatalogButton>
        </div>
      )}
    </SectionCard>
  );
}

function ProviderReviewSlaSection() {
  const { t } = useTranslation();
  const q = useProviderReviewSlaHoursAdmin();
  const update = useUpdateProviderReviewSlaHours();
  const [hours, setHours] = useState("24");
  const saved = useSavedFlash(update.isPending, update.isSuccess);
  useEffect(() => {
    if (q.data != null) setHours(String(q.data));
  }, [q.data]);
  return (
    <SectionCard
      title={t("admin.settings.providerReviewSlaTitle")}
      subtitle={t("admin.settings.providerReviewSlaSubtitle")}
    >
      {q.isError ? (
        <AdminQueryError
          compact
          message={t("admin.settings.providerReviewSlaLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <label className="block space-y-1">
            <span className="text-pro-13 font-semibold">
              {t("admin.settings.providerReviewSlaHours")}
            </span>
            <input
              type="number"
              min={1}
              max={168}
              dir="ltr"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className="min-h-11 w-32 rounded-xl border bg-surface px-3 text-pro-14"
            />
          </label>
          <SaveButton
            pending={update.isPending}
            saved={saved}
            onClick={() => {
              const next = Number(hours);
              if (!Number.isInteger(next) || next < 1 || next > 168) {
                toast.error(t("admin.settings.providerReviewSlaInvalid"));
                return;
              }
              update.mutate(next, {
                onError: () => toast.error(t("admin.settings.providerReviewSlaSaveError")),
              });
            }}
          />
        </div>
      )}
    </SectionCard>
  );
}

function BookingExpirySection() {
  const { t, i18n } = useTranslation();
  const q = useBookingExpirySettings();
  const update = useUpdateBookingExpirySettings();
  const [ttl, setTtl] = useState("");
  const [minBefore, setMinBefore] = useState("");
  const [autoCompleteHours, setAutoCompleteHours] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const saved = useSavedFlash(update.isPending, update.isSuccess);
  const initialized = useState(() => ({ done: false }))[0];
  useEffect(() => {
    if (q.data && !initialized.done) {
      initialized.done = true;
      setTtl(String(q.data.pending_ttl_hours));
      setMinBefore(String(q.data.min_hours_before_start));
      setAutoCompleteHours(String(q.data.auto_complete_hours));
    }
  }, [q.data, initialized]);

  if (q.isLoading) {
    return (
      <SectionCard
        title={t("admin.settings.bookingExpiryTitle")}
        subtitle={t("admin.settings.bookingExpirySubtitle")}
      >
        <div className="h-16 animate-pulse rounded-xl bg-muted" />
      </SectionCard>
    );
  }
  if (q.isError) {
    return (
      <SectionCard
        title={t("admin.settings.bookingExpiryTitle")}
        subtitle={t("admin.settings.bookingExpirySubtitle")}
      >
        <AdminQueryError
          compact
          message={t("admin.settings.bookingExpiryLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      </SectionCard>
    );
  }

  return (
    <SectionCard
      title={t("admin.settings.bookingExpiryTitle")}
      subtitle={t("admin.settings.bookingExpirySubtitle")}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("admin.settings.pendingTtlHours")}
          </span>
          <input
            value={ttl}
            onChange={(e) => setTtl(e.target.value)}
            type="number"
            min={1}
            step={1}
            className="mt-1 h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm"
          />
          {fieldErrors.ttl ? (
            <p className="mt-1 text-xs font-semibold text-coral">{fieldErrors.ttl}</p>
          ) : null}
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("admin.settings.minHoursBeforeStart")}
          </span>
          <input
            value={minBefore}
            onChange={(e) => setMinBefore(e.target.value)}
            type="number"
            min={0}
            step={1}
            className="mt-1 h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm"
          />
          {fieldErrors.minBefore ? (
            <p className="mt-1 text-xs font-semibold text-coral">{fieldErrors.minBefore}</p>
          ) : null}
        </label>
        <label className="block sm:col-span-1">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("admin.settings.autoCompleteHours")}
          </span>
          <input
            value={autoCompleteHours}
            onChange={(e) => setAutoCompleteHours(e.target.value)}
            type="number"
            min={1}
            max={24}
            step={1}
            className="mt-1 h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm"
          />
        </label>
      </div>
      <SaveButton
        pending={update.isPending}
        saved={saved}
        onClick={() => {
          const errors: Record<string, string> = {};
          const ttlN = Number(ttl);
          const minN = Number(minBefore);
          if (!Number.isFinite(ttlN) || ttlN < 1) {
            errors.ttl = t("admin.settings.pendingTtlMin");
          }
          if (!Number.isFinite(minN) || minN < 0) {
            errors.minBefore = t("admin.services.mustBeZeroOrMore");
          }
          setFieldErrors(errors);
          if (Object.keys(errors).length > 0) return;
          update.mutate(
            {
              pending_ttl_hours: ttlN,
              min_hours_before_start: minN,
              auto_complete_hours: Math.min(24, Math.max(1, Number(autoCompleteHours) || 6)),
            },
            {
              onError: (e: any) =>
                toast.error(adminErrorText(t, e, t("admin.settings.bookingExpirySaveError"))),
            },
          );
        }}
      />
    </SectionCard>
  );
}

function ElderCareLaunchSettingsSection() {
  const { t } = useTranslation();
  const q = useElderCareAllowCompanions();
  const update = useUpdateElderCareAllowCompanions();
  const [companions, setCompanions] = useState(false);
  useEffect(() => {
    if (q.data !== undefined) setCompanions(q.data);
  }, [q.data]);
  const saved = useSavedFlash(update.isPending, update.isSuccess);
  const rangeQ = useElderCareCompanionPriceRange();
  const updateRange = useUpdateElderCareCompanionPriceRange();
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [rangeError, setRangeError] = useState("");
  useEffect(() => {
    if (rangeQ.data) {
      setMinPrice(String(rangeQ.data.min));
      setMaxPrice(String(rangeQ.data.max));
    }
  }, [rangeQ.data]);
  const savedRange = useSavedFlash(updateRange.isPending, updateRange.isSuccess);
  const saveRange = () => {
    const min = Number(minPrice);
    const max = Number(maxPrice);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || min >= max || max > 100000) {
      setRangeError(t("admin.settings.companionPriceInvalid"));
      return;
    }
    setRangeError("");
    updateRange.mutate(
      { min, max },
      {
        onSuccess: () => toast.success(t("admin.settings.saved")),
        onError: (e) =>
          setRangeError(
            /min|max|range|price/i.test((e as { message?: string })?.message ?? "") &&
              !/NOT_SAVED/.test((e as { message?: string })?.message ?? "")
              ? t("admin.settings.companionPriceServerInvalid")
              : t("admin.settings.companionPriceSaveError"),
          ),
      },
    );
  };

  return (
    <SectionCard
      title={t("admin.settings.elderCareTitle")}
      subtitle={t("admin.settings.elderCareSubtitle")}
    >
      {q.isLoading ? (
        <div className="h-12 animate-pulse rounded-xl bg-muted" />
      ) : q.isError ? (
        <AdminQueryError
          compact
          message={t("admin.settings.elderCareLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-surface-2 px-3 py-2">
          <span>
            <span className="block text-sm font-semibold">
              {t("admin.settings.elderCareAllowCompanions")}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {t("admin.settings.elderCareAllowCompanionsHint")}
            </span>
          </span>
          <input
            type="checkbox"
            checked={companions}
            onChange={(e) => setCompanions(e.target.checked)}
            className="h-5 w-5 rounded border-border"
          />
        </label>
      )}
      <SaveButton
        pending={update.isPending}
        saved={saved}
        onClick={() =>
          update.mutate(companions, {
            onSuccess: () => toast.success(t("admin.settings.saved")),
            onError: () => toast.error(t("admin.settings.elderCareSaveError")),
          })
        }
      />
      <div className="mt-4 space-y-2 rounded-xl border border-border/60 p-3" data-testid="companion-price-range">
        <p className="text-sm font-semibold">{t("admin.settings.companionPriceTitle")}</p>
        <p className="text-xs text-muted-foreground">{t("admin.settings.companionPriceHint")}</p>
        <div className="flex gap-3">
          <label className="flex-1 text-xs">
            {t("admin.settings.companionPriceMin")}
            <input
              inputMode="numeric"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value.replace(/\D/g, ""))}
              className="mt-1 h-11 w-full rounded-xl border border-border px-3 text-sm"
            />
          </label>
          <label className="flex-1 text-xs">
            {t("admin.settings.companionPriceMax")}
            <input
              inputMode="numeric"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value.replace(/\D/g, ""))}
              className="mt-1 h-11 w-full rounded-xl border border-border px-3 text-sm"
            />
          </label>
        </div>
        {rangeError ? (
          <p role="alert" className="text-xs font-semibold text-destructive">
            {rangeError}
          </p>
        ) : null}
        <SaveButton pending={updateRange.isPending} saved={savedRange} onClick={saveRange} />
      </div>
    </SectionCard>
  );
}

function CategoriesSection() {
  const { t, i18n } = useTranslation();
  const q = useAdminCategories();
  const setActive = useSetCategoryActive();
  const setOnline = useSetCategoryOnline();
  const updateNames = useUpdateCategoryNames();
  const [editing, setEditing] = useState<string | null>(null);
  const [nameEn, setNameEn] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [sortOrder, setSortOrder] = useState<number | "">("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  return (
    <SectionCard
      title={t("admin.settings.categoriesTitle")}
      subtitle={t("admin.settings.categoriesSubtitle")}
    >
      {q.isLoading ? (
        <div className="h-16 animate-pulse rounded-xl bg-muted" />
      ) : q.isError ? (
        <AdminQueryError
          compact
          message={t("admin.settings.categoriesLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <ul className="space-y-2">
          {(q.data ?? []).map((c: any) => (
            <li key={c.id} className="rounded-xl border border-border/60 p-3">
              {editing === c.id ? (
                <div className="space-y-2">
                  <div>
                    <input
                      dir="ltr"
                      value={nameEn}
                      onChange={(e) => {
                        setNameEn(e.target.value);
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next.name_en;
                          return next;
                        });
                      }}
                      placeholder={t("admin.cancellationReasons.nameEn")}
                      className="h-9 w-full rounded-lg border border-border bg-surface px-2 text-sm"
                    />
                    {fieldErrors.name_en ? (
                      <p className="mt-1 text-xs font-semibold text-coral">{fieldErrors.name_en}</p>
                    ) : null}
                  </div>
                  <div>
                    <input
                      value={nameAr}
                      onChange={(e) => {
                        setNameAr(e.target.value);
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next.name_ar;
                          return next;
                        });
                      }}
                      placeholder={t("admin.cancellationReasons.nameAr")}
                      dir="rtl"
                      className="h-9 w-full rounded-lg border border-border bg-surface px-2 text-sm"
                    />
                    {fieldErrors.name_ar ? (
                      <p className="mt-1 text-xs font-semibold text-coral">{fieldErrors.name_ar}</p>
                    ) : null}
                  </div>
                  <label className="block text-xs font-bold text-muted-foreground">
                    {t("adminCatalog.sortOrder")}
                    <input
                      type="number"
                      inputMode="numeric"
                      dir="ltr"
                      min={0}
                      max={1000}
                      value={sortOrder}
                      onChange={(e) => {
                        setSortOrder(
                          e.target.value === "" ? "" : Math.trunc(Number(e.target.value)),
                        );
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next.sort_order;
                          return next;
                        });
                      }}
                      className="mt-1 h-9 w-24 rounded-lg border border-border bg-surface px-2 text-sm"
                    />
                    {fieldErrors.sort_order ? (
                      <p className="mt-1 text-xs font-semibold text-coral">
                        {fieldErrors.sort_order}
                      </p>
                    ) : null}
                  </label>
                  <div className="flex gap-2">
                    <ConfirmCatalogButton
                      withNote
                      description={t("adminCatalog.settingsImpact")}
                      disabled={
                        updateNames.isPending ||
                        Object.keys(
                          validateCategoryEdit(
                            { name_en: nameEn, name_ar: nameAr, sort_order: sortOrder },
                            t,
                          ),
                        ).length > 0
                      }
                      onConfirm={(note) => {
                        const errors = validateCategoryEdit(
                          { name_en: nameEn, name_ar: nameAr, sort_order: sortOrder },
                          t,
                        );
                        setFieldErrors(errors);
                        if (Object.keys(errors).length > 0) return;
                        updateNames.mutate(
                          {
                            id: c.id,
                            name_en: nameEn.trim(),
                            name_ar: nameAr.trim(),
                            ...(sortOrder === "" ? {} : { sort_order: sortOrder }),
                            note,
                          },
                          {
                            onSuccess: () => {
                              setEditing(null);
                              setFieldErrors({});
                            },
                            onError: (e: any) =>
                              toast.error(
                                adminErrorText(t, e, t("admin.settings.categorySaveError")),
                              ),
                          },
                        );
                      }}
                      className="focus-ring rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground disabled:opacity-50"
                    >
                      {updateNames.isPending
                        ? t("admin.cancellationReasons.saving")
                        : t("common.save")}
                    </ConfirmCatalogButton>
                    <button
                      onClick={() => setEditing(null)}
                      className="focus-ring rounded-lg border border-border px-3 py-1.5 text-xs font-bold"
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      {catalogName(c, i18n.language)}
                      {c.is_active ? null : (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">
                          {t("admin.settings.categoryOff")}
                        </span>
                      )}
                    </p>
                    <p className="text-start text-xs text-muted-foreground">
                      {adminLabel(c.slug, i18n.language)}
                      {" · "}
                      {c.online_allowed
                        ? t("admin.settings.categoryOnlineOn")
                        : t("admin.settings.categoryOnlineOff")}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <ConfirmCatalogButton
                      withNote
                      description={t("adminCatalog.settingsImpact")}
                      disabled={setOnline.isPending}
                      onConfirm={(note) =>
                        setOnline.mutate(
                          { id: c.id, online: !c.online_allowed, note },
                          {
                            onError: (e: any) =>
                              toast.error(
                                adminErrorText(t, e, t("admin.settings.categoryUpdateError")),
                              ),
                          },
                        )
                      }
                      className="focus-ring rounded-lg border border-border px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                    >
                      {c.online_allowed
                        ? t("admin.settings.categoryOnlineDisable")
                        : t("admin.settings.categoryOnlineEnable")}
                    </ConfirmCatalogButton>
                    <button
                      onClick={() => {
                        setEditing(c.id);
                        setNameEn(c.name_en);
                        setNameAr(c.name_ar);
                        setSortOrder(typeof c.sort_order === "number" ? c.sort_order : "");
                        setFieldErrors({});
                      }}
                      className="focus-ring rounded-lg border border-border px-3 py-1.5 text-xs font-semibold"
                    >
                      {t("common.edit")}
                    </button>
                    <ConfirmCatalogButton
                      withNote
                      description={t("adminCatalog.settingsImpact")}
                      disabled={setActive.isPending}
                      onConfirm={(note) =>
                        setActive.mutate(
                          { id: c.id, active: !c.is_active, note },
                          {
                            onError: (e: any) =>
                              toast.error(
                                adminErrorText(t, e, t("admin.settings.categoryUpdateError")),
                              ),
                          },
                        )
                      }
                      className={`focus-ring rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${c.is_active ? "border border-coral text-coral" : "bg-brand text-brand-foreground"}`}
                    >
                      {c.is_active ? t("admin.settings.disable") : t("admin.settings.enable")}
                    </ConfirmCatalogButton>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

function ServiceAreasSection() {
  const { t, i18n } = useTranslation();
  const q = useServiceAreasSettings();
  const update = useUpdateServiceAreasSettings();
  const [areas, setAreas] = useState<{ name: string; enabled: boolean }[]>([]);
  const saved = useSavedFlash(update.isPending, update.isSuccess);
  // Init once — see BillingSection for why re-syncing on every q.data change
  // is unsafe (would silently revert an in-flight toggle).
  const initialized = useState(() => ({ done: false }))[0];
  useEffect(() => {
    if (q.data && !initialized.done) {
      initialized.done = true;
      setAreas(q.data);
    }
  }, [q.data, initialized]);

  const toggle = (name: string) => {
    const previous = areas;
    const next = areas.map((a) => (a.name === name ? { ...a, enabled: !a.enabled } : a));
    setAreas(next);
    update.mutate(next, {
      onError: (e: any) => {
        setAreas(previous);
        void q.refetch();
        toast.error(adminErrorText(t, e, t("admin.settings.serviceAreaError")));
      },
    });
  };

  return (
    <SectionCard
      title={t("admin.settings.serviceAreasTitle")}
      subtitle={t("admin.settings.serviceAreasSubtitle")}
    >
      {q.isLoading ? (
        <div className="h-16 animate-pulse rounded-xl bg-muted" />
      ) : q.isError ? (
        <AdminQueryError
          compact
          message={t("admin.settings.serviceAreasLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <ul className="space-y-2">
          {areas.map((a) => (
            <li
              key={a.name}
              className="flex flex-wrap items-center justify-between rounded-xl border border-border/60 p-3"
            >
              <span className="text-sm font-semibold">
                {adminLocationLabel(a.name, i18n.language, t)}
              </span>
              <ConfirmCatalogButton
                description={t("adminCatalog.settingsImpact")}
                disabled={update.isPending}
                onConfirm={() => toggle(a.name)}
                className={`focus-ring rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${a.enabled ? "border border-coral text-coral" : "bg-brand text-brand-foreground"}`}
              >
                {a.enabled ? t("admin.settings.disable") : t("admin.settings.enable")}
              </ConfirmCatalogButton>
            </li>
          ))}
        </ul>
      )}
      {saved && <p className="text-xs font-semibold text-success">{t("admin.settings.saved")}</p>}
    </SectionCard>
  );
}

function ReminderRulesSection() {
  const { t, i18n } = useTranslation();
  const q = useAdminReminderRules();
  const create = useCreateReminderRule();
  const setActive = useSetReminderRuleActive();
  const [leadMinutes, setLeadMinutes] = useState("");

  const handleAdd = () => {
    const n = Number(leadMinutes);
    if (!Number.isFinite(n) || n <= 0) {
      toast.error(t("admin.settings.leadTimeError"));
      return;
    }
    create.mutate(n, {
      onSuccess: () => setLeadMinutes(""),
      onError: (e: any) => toast.error(adminErrorText(t, e, t("admin.settings.reminderAddError"))),
    });
  };

  return (
    <SectionCard
      title={t("admin.settings.remindersTitle")}
      subtitle={t("admin.settings.remindersSubtitle")}
    >
      {q.isLoading ? (
        <div className="h-16 animate-pulse rounded-xl bg-muted" />
      ) : q.isError ? (
        <AdminQueryError
          compact
          message={t("admin.settings.remindersLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("admin.settings.noReminderRules")}</p>
      ) : (
        <ul className="space-y-2">
          {q.data!.map((r: any) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between rounded-xl border border-border/60 p-3"
            >
              <span className="text-sm font-semibold">
                {t("admin.settings.minutesBefore", { count: r.lead_minutes })}
              </span>
              <ConfirmCatalogButton
                description={t("adminCatalog.settingsImpact")}
                disabled={setActive.isPending}
                onConfirm={() =>
                  setActive.mutate(
                    { id: r.id, active: !r.is_active },
                    {
                      onError: (e: any) =>
                        toast.error(adminErrorText(t, e, t("admin.settings.reminderUpdateError"))),
                    },
                  )
                }
                className={`focus-ring rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${r.is_active ? "border border-coral text-coral" : "bg-brand text-brand-foreground"}`}
              >
                {r.is_active ? t("admin.settings.disable") : t("admin.settings.enable")}
              </ConfirmCatalogButton>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <input
          value={leadMinutes}
          onChange={(e) => setLeadMinutes(e.target.value)}
          type="number"
          min={1}
          placeholder={t("admin.settings.minutesBeforeStart")}
          className="h-9 w-40 rounded-lg border border-border bg-surface px-2 text-xs"
        />
        <ConfirmCatalogButton
          description={t("adminCatalog.settingsImpact")}
          onConfirm={handleAdd}
          disabled={create.isPending}
          className="focus-ring rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground disabled:opacity-50"
        >
          {t("admin.settings.addRule")}
        </ConfirmCatalogButton>
      </div>
    </SectionCard>
  );
}

const CONTENT_KEYS: { key: PlatformContentKey; labelKey: string }[] = [
  { key: "terms", labelKey: "admin.settings.contentTerms" },
  { key: "privacy", labelKey: "admin.settings.contentPrivacy" },
  { key: "terms_elder_care", labelKey: "admin.settings.contentTermsElderCare" },
  { key: "privacy_elder_care", labelKey: "admin.settings.contentPrivacyElderCare" },
  { key: "about", labelKey: "admin.settings.contentAbout" },
  { key: "contact", labelKey: "admin.settings.contentContact" },
];

// Terms and privacy are legal text: both languages are required and saving is confirmed.
const LEGAL_CONTENT_KEYS: PlatformContentKey[] = [
  "terms",
  "privacy",
  "terms_elder_care",
  "privacy_elder_care",
];

function ContentEditor({ contentKey, label }: { contentKey: PlatformContentKey; label: string }) {
  const { t, i18n } = useTranslation();
  const q = usePlatformContent(contentKey);
  const update = useUpdatePlatformContent();
  const [en, setEn] = useState("");
  const [ar, setAr] = useState("");
  const saved = useSavedFlash(update.isPending, update.isSuccess);
  const [confirming, setConfirming] = useState(false);
  const [emptyError, setEmptyError] = useState(false);
  const isLegal = LEGAL_CONTENT_KEYS.includes(contentKey);
  const save = () => {
    setConfirming(false);
    update.mutate(
      { key: contentKey, body_en: en.trim(), body_ar: ar.trim() },
      {
        onSuccess: () => {
          setEn(en.trim());
          setAr(ar.trim());
        },
        onError: (e: any) =>
          toast.error(adminErrorText(t, e, t("admin.settings.contentSaveError"))),
      },
    );
  };
  const requestSave = () => {
    if (isLegal && (!en.trim() || !ar.trim())) {
      setEmptyError(true);
      return;
    }
    setEmptyError(false);
    if (isLegal) setConfirming(true);
    else save();
  };
  // Init once — see BillingSection for why re-syncing on every q.data change
  // is unsafe (would silently discard in-progress edits).
  const initialized = useState(() => ({ done: false }))[0];
  useEffect(() => {
    if (q.data && !initialized.done) {
      initialized.done = true;
      setEn(q.data.body_en);
      setAr(q.data.body_ar);
    }
  }, [q.data, initialized]);

  return (
    <div className="rounded-xl border border-border/60 p-3">
      <p className="text-sm font-semibold">{label}</p>
      {q.isLoading ? (
        <div className="mt-2 h-24 animate-pulse rounded-lg bg-muted" />
      ) : q.isError ? (
        <AdminQueryError
          compact
          message={t("admin.settings.contentLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <>
          <textarea
            dir="ltr"
            value={en}
            onChange={(e) => setEn(e.target.value)}
            rows={16}
            placeholder={t("admin.settings.englishContentPlaceholder")}
            className="mt-2 w-full resize-y rounded-lg border border-border bg-surface p-2 text-xs"
          />
          <textarea
            value={ar}
            onChange={(e) => setAr(e.target.value)}
            rows={16}
            dir="rtl"
            placeholder={t("admin.settings.arabicContentPlaceholder")}
            className="mt-2 w-full resize-y rounded-lg border border-border bg-surface p-2 text-xs"
          />
        </>
      )}
      {!q.isError && (
        <div className="mt-2 space-y-2">
          {emptyError && (
            <p role="alert" className="text-xs text-destructive">
              {t("admin.settings.contentBothLanguagesRequired")}
            </p>
          )}
          {confirming ? (
            <div role="alertdialog" className="rounded-lg border border-border bg-muted/40 p-2">
              <p className="text-xs">{t("admin.settings.contentLegalConfirm")}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={save}
                  disabled={update.isPending}
                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {t("common.confirm")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          ) : (
            <SaveButton pending={update.isPending} saved={saved} onClick={requestSave} />
          )}
        </div>
      )}
    </div>
  );
}

function ProviderSettlementSettingsSection() {
  const { t } = useTranslation();
  const q = useProviderSettlementSettingsAdmin();
  const update = useUpdateProviderSettlementSettings();
  const [limit, setLimit] = useState("");
  const [warn, setWarn] = useState("");
  const [weekday, setWeekday] = useState("0");
  useEffect(() => {
    if (q.data) {
      setLimit(String(q.data.cash_debt_limit));
      setWarn(String(q.data.cash_debt_warn_percent));
      setWeekday(String(q.data.settlement_weekday));
    }
  }, [q.data]);
  const limitN = Number(limit);
  const warnN = Number(warn);
  const weekdayN = Number(weekday);
  const valid =
    limit.trim() !== "" &&
    warn.trim() !== "" &&
    Number.isFinite(limitN) &&
    limitN > 0 &&
    Number.isFinite(warnN) &&
    warnN > 0 &&
    warnN <= 100 &&
    Number.isInteger(weekdayN) &&
    weekdayN >= 0 &&
    weekdayN <= 6;
  const saved = useSavedFlash(update.isPending, update.isSuccess);
  return (
    <SectionCard
      title={t("admin.settings.providerSettlementTitle")}
      subtitle={t("admin.settings.providerSettlementSubtitle")}
    >
      {q.isLoading ? (
        <p>{t("common.loading")}</p>
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.settings.providerSettlementLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-pro-13 font-semibold">{t("admin.settings.cashDebtLimit")}</span>
            <input
              type="number"
              min={1}
              dir="ltr"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-pro-13 font-semibold">
              {t("admin.settings.cashDebtWarnPercent")}
            </span>
            <input
              type="number"
              min={1}
              max={100}
              dir="ltr"
              value={warn}
              onChange={(e) => setWarn(e.target.value)}
              className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-pro-13 font-semibold">
              {t("admin.settings.settlementWeekday")}
            </span>
            <select
              value={weekday}
              onChange={(e) => setWeekday(e.target.value)}
              className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
            >
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <option key={d} value={d}>
                  {t(`admin.settings.settlementWeekday${d}`)}
                </option>
              ))}
            </select>
          </label>
          <SaveButton
            pending={update.isPending}
            saved={saved}
            onClick={() => {
              if (!valid) {
                toast.error(t("admin.settings.providerSettlementInvalid"));
                return;
              }
              update.mutate(
                {
                  cash_debt_limit: limitN,
                  cash_debt_warn_percent: warnN,
                  settlement_weekday: weekdayN,
                },
                {
                  onSuccess: () => toast.success(t("admin.settings.saved")),
                  onError: () => toast.error(t("admin.settings.providerSettlementSaveError")),
                },
              );
            }}
          />
        </div>
      )}
    </SectionCard>
  );
}

type CancellationDraft = { mode: "fixed" | "percent"; value: string; hours: string };

function draftFromPolicy(p: CancellationPolicy): CancellationDraft {
  return { mode: p.fee_mode, value: String(p.fee_value), hours: String(p.free_cancel_hours) };
}

function policyFromDraft(d: CancellationDraft): CancellationPolicy | null {
  const valueN = Number(d.value);
  const hoursN = Number(d.hours);
  const valid =
    d.value.trim() !== "" &&
    d.hours.trim() !== "" &&
    Number.isFinite(valueN) &&
    valueN >= 0 &&
    (d.mode === "fixed" || valueN <= 100) &&
    Number.isFinite(hoursN) &&
    hoursN >= 0;
  return valid ? { fee_mode: d.mode, fee_value: valueN, free_cancel_hours: hoursN } : null;
}

function CancellationModeFields({
  idPrefix,
  title,
  draft,
  onChange,
}: {
  idPrefix: string;
  title: string;
  draft: CancellationDraft;
  onChange: (next: CancellationDraft) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="space-y-3 rounded-xl border p-3">
      <legend className="px-1 text-pro-14 font-bold">{title}</legend>
      <label className="block space-y-1" htmlFor={`${idPrefix}-mode`}>
        <span className="text-pro-13 font-semibold">{t("admin.settings.cancellationFeeMode")}</span>
        <select
          id={`${idPrefix}-mode`}
          value={draft.mode}
          onChange={(e) =>
            onChange({ ...draft, mode: e.target.value === "percent" ? "percent" : "fixed" })
          }
          className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
        >
          <option value="fixed">{t("admin.settings.cancellationFeeFixed")}</option>
          <option value="percent">{t("admin.settings.cancellationFeePercent")}</option>
        </select>
      </label>
      <label className="block space-y-1" htmlFor={`${idPrefix}-value`}>
        <span className="text-pro-13 font-semibold">
          {t(
            draft.mode === "percent"
              ? "admin.settings.cancellationFeeValuePercent"
              : "admin.settings.cancellationFeeValueFixed",
          )}
        </span>
        <input
          id={`${idPrefix}-value`}
          type="number"
          min={0}
          max={draft.mode === "percent" ? 100 : undefined}
          dir="ltr"
          value={draft.value}
          onChange={(e) => onChange({ ...draft, value: e.target.value })}
          className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
        />
      </label>
      <label className="block space-y-1" htmlFor={`${idPrefix}-hours`}>
        <span className="text-pro-13 font-semibold">
          {t("admin.settings.cancellationFreeHours")}
        </span>
        <input
          id={`${idPrefix}-hours`}
          type="number"
          min={0}
          dir="ltr"
          value={draft.hours}
          onChange={(e) => onChange({ ...draft, hours: e.target.value })}
          className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
        />
      </label>
      <p className="text-pro-12 text-muted-foreground">
        {t("admin.settings.cancellationRule1", { hours: Number(draft.hours) || 0 })}
      </p>
    </fieldset>
  );
}

function CancellationPolicySection() {
  const { t } = useTranslation();
  const q = useCancellationPolicyAdmin();
  const update = useUpdateCancellationPolicy();
  const [inPerson, setInPerson] = useState<CancellationDraft>({
    mode: "fixed",
    value: "0",
    hours: "2",
  });
  const [online, setOnline] = useState<CancellationDraft>({
    mode: "fixed",
    value: "0",
    hours: "2",
  });
  useEffect(() => {
    if (q.data) {
      setInPerson(draftFromPolicy(q.data.in_person));
      setOnline(draftFromPolicy(q.data.online));
    }
  }, [q.data]);
  const saved = useSavedFlash(update.isPending, update.isSuccess);
  return (
    <SectionCard
      title={t("admin.settings.cancellationTitle")}
      subtitle={t("admin.settings.cancellationSubtitle")}
    >
      {q.isLoading ? (
        <p>{t("common.loading")}</p>
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.settings.cancellationLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <div className="space-y-3">
          <CancellationModeFields
            idPrefix="cancel-in-person"
            title={t("admin.settings.cancellationInPersonTitle")}
            draft={inPerson}
            onChange={setInPerson}
          />
          <CancellationModeFields
            idPrefix="cancel-online"
            title={t("admin.settings.cancellationOnlineTitle")}
            draft={online}
            onChange={setOnline}
          />
          <ul className="list-disc space-y-1 ps-5 text-pro-12 text-muted-foreground">
            <li>{t("admin.settings.cancellationRule2")}</li>
            <li>{t("admin.settings.cancellationRule3")}</li>
            <li>{t("admin.settings.cancellationRule4")}</li>
          </ul>
          <SaveButton
            pending={update.isPending}
            saved={saved}
            onClick={() => {
              const inPersonPolicy = policyFromDraft(inPerson);
              const onlinePolicy = policyFromDraft(online);
              if (!inPersonPolicy || !onlinePolicy) {
                toast.error(t("admin.settings.cancellationInvalid"));
                return;
              }
              update.mutate(
                { in_person: inPersonPolicy, online: onlinePolicy },
                {
                  onSuccess: () => toast.success(t("admin.settings.saved")),
                  onError: () => toast.error(t("admin.settings.cancellationSaveError")),
                },
              );
            }}
          />
        </div>
      )}
    </SectionCard>
  );
}

function ReleaseFeaturesSection() {
  const { t } = useTranslation();
  const q = useReleaseFeatureSettingsAdmin();
  const update = useUpdateReleaseFeatureSettings();
  const [onlineLessons, setOnlineLessons] = useState(false);
  useEffect(() => {
    if (q.data) setOnlineLessons(q.data.online_lessons_enabled);
  }, [q.data]);
  const saved = useSavedFlash(update.isPending, !update.isError);

  return (
    <SectionCard
      title={t("admin.settings.releaseFeaturesTitle")}
      subtitle={t("admin.settings.releaseFeaturesSubtitle")}
    >
      {q.isLoading ? (
        <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.settings.releaseFeaturesLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-surface-2 px-3 py-2">
          <span>
            <span className="block text-sm font-semibold">
              {t("admin.settings.onlineLessonsToggle")}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {t("admin.settings.onlineLessonsToggleHint")}
            </span>
          </span>
          <input
            type="checkbox"
            checked={onlineLessons}
            onChange={(e) => setOnlineLessons(e.target.checked)}
            className="h-5 w-5 rounded border-border"
          />
        </label>
      )}
      <SaveButton
        pending={update.isPending}
        saved={saved}
        onClick={() => {
          update.mutate(
            { online_lessons_enabled: onlineLessons },
            {
              onSuccess: () => toast.success(t("admin.settings.saved")),
              onError: () => toast.error(t("admin.settings.releaseFeaturesSaveError")),
            },
          );
        }}
      />
    </SectionCard>
  );
}

function AppReleaseSection() {
  const { t } = useTranslation();
  const q = useAppReleaseSettingsAdmin();
  const storeQ = useStoreLinksSettingsAdmin();
  const update = useUpdateAppReleaseSettings();
  const updateStoreLinks = useUpdateStoreLinksSettings();
  const [form, setForm] = useState<AppReleaseSettings>(DEFAULT_APP_RELEASE);
  const [storeForm, setStoreForm] = useState<StoreLinksSettings>(DEFAULT_STORE_LINKS);
  useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);
  useEffect(() => {
    if (storeQ.data) setStoreForm(storeQ.data);
  }, [storeQ.data]);
  const saved = useSavedFlash(update.isPending || updateStoreLinks.isPending, !update.isError);
  const errors = validateAppReleaseAdminSave({
    release: form,
    storeLinks: storeForm,
    previousRelease: q.data ?? null,
  });
  const storeUrlErrors = validateStoreLinksSettings(storeForm);
  // Maintenance mode and the minimum version lock users out: say exactly what changes.
  const riskyChanges: string[] = [];
  if (q.data) {
    if (form.maintenance !== q.data.maintenance) {
      riskyChanges.push(
        form.maintenance
          ? t("admin.settings.appReleaseConfirmMaintenanceOn")
          : t("admin.settings.appReleaseConfirmMaintenanceOff"),
      );
    }
    if (
      form.min_version_android !== q.data.min_version_android ||
      form.min_version_ios !== q.data.min_version_ios
    ) {
      riskyChanges.push(
        t("admin.settings.appReleaseConfirmMinVersion", {
          android: form.min_version_android,
          ios: form.min_version_ios,
        }),
      );
    }
  }
  const errorFor = (field: keyof AppReleaseSettings) =>
    errors.find((e: AppReleaseValidationError) => e.field === field);
  const errorText = (e: AppReleaseValidationError | undefined) =>
    !e
      ? null
      : e.code === "invalid_version"
        ? t("admin.settings.appReleaseInvalidVersion")
        : e.code === "min_above_latest"
          ? t("admin.settings.appReleaseMinAboveLatest")
          : e.code === "store_link_required"
            ? t("admin.settings.appReleaseStoreLinkRequired")
            : t("admin.settings.appReleaseTooLong");
  const storeUrlError = (field: keyof StoreLinksSettings) =>
    storeUrlErrors.some((e) => e.field === field) ? t("admin.settings.storeLinksInvalidUrl") : null;

  const versionField = (field: keyof AppReleaseSettings, labelKey: string) => {
    const err = errorText(errorFor(field));
    return (
      <label className="block space-y-1">
        <span className="text-pro-13 font-semibold">{t(labelKey)}</span>
        <input
          dir="ltr"
          inputMode="decimal"
          value={String(form[field])}
          onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value.trim() }))}
          aria-invalid={!!err}
          className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
        />
        {err ? <span className="block text-xs text-destructive">{err}</span> : null}
      </label>
    );
  };

  const messageField = (
    field: "maintenance_message_ar" | "maintenance_message_en",
    labelKey: string,
  ) => {
    const err = errorText(errorFor(field));
    return (
      <label className="block space-y-1">
        <span className="text-pro-13 font-semibold">{t(labelKey)}</span>
        <textarea
          dir={field === "maintenance_message_ar" ? "rtl" : "ltr"}
          rows={2}
          value={form[field]}
          onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
          aria-invalid={!!err}
          className="w-full rounded-xl border bg-surface px-3 py-2 text-pro-14"
        />
        {err ? <span className="block text-xs text-destructive">{err}</span> : null}
      </label>
    );
  };

  return (
    <SectionCard
      title={t("admin.settings.appReleaseTitle")}
      subtitle={t("admin.settings.appReleaseSubtitle")}
    >
      {q.isLoading || storeQ.isLoading ? (
        <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
      ) : q.isError || storeQ.isError ? (
        <AdminQueryError
          message={t("admin.settings.appReleaseLoadError")}
          error={q.error ?? storeQ.error}
          onRetry={() => {
            void q.refetch();
            void storeQ.refetch();
          }}
        />
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {versionField("min_version_android", "admin.settings.appReleaseMinAndroid")}
            {versionField("latest_version_android", "admin.settings.appReleaseLatestAndroid")}
            {versionField("min_version_ios", "admin.settings.appReleaseMinIos")}
            {versionField("latest_version_ios", "admin.settings.appReleaseLatestIos")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-pro-13 font-semibold">
                {t("admin.settings.storeLinksPlay")}
              </span>
              <input
                dir="ltr"
                inputMode="url"
                value={storeForm.play_url}
                onChange={(e) => setStoreForm((f) => ({ ...f, play_url: e.target.value.trim() }))}
                aria-invalid={!!storeUrlError("play_url")}
                className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
              />
              {storeUrlError("play_url") ? (
                <span className="block text-xs text-destructive">{storeUrlError("play_url")}</span>
              ) : null}
              {errors.some((e) => e.field === "play_url") ? (
                <span className="block text-xs text-destructive">
                  {t("admin.settings.appReleaseStoreLinkRequired")}
                </span>
              ) : null}
            </label>
            <label className="block space-y-1">
              <span className="text-pro-13 font-semibold">
                {t("admin.settings.storeLinksApple")}
              </span>
              <input
                dir="ltr"
                inputMode="url"
                value={storeForm.app_store_url}
                onChange={(e) =>
                  setStoreForm((f) => ({ ...f, app_store_url: e.target.value.trim() }))
                }
                aria-invalid={!!storeUrlError("app_store_url")}
                className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
              />
              {storeUrlError("app_store_url") ? (
                <span className="block text-xs text-destructive">
                  {storeUrlError("app_store_url")}
                </span>
              ) : null}
              {errors.some((e) => e.field === "app_store_url") ? (
                <span className="block text-xs text-destructive">
                  {t("admin.settings.appReleaseStoreLinkRequired")}
                </span>
              ) : null}
            </label>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-surface-2 px-3 py-2">
            <span>
              <span className="block text-sm font-semibold">
                {t("admin.settings.appReleaseMaintenance")}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {t("admin.settings.appReleaseMaintenanceHint")}
              </span>
            </span>
            <input
              type="checkbox"
              checked={form.maintenance}
              onChange={(e) => setForm((f) => ({ ...f, maintenance: e.target.checked }))}
              className="h-5 w-5 rounded border-border"
            />
          </label>
          {messageField("maintenance_message_ar", "admin.settings.appReleaseMessageAr")}
          {messageField("maintenance_message_en", "admin.settings.appReleaseMessageEn")}
        </div>
      )}
      <SaveButton
        pending={update.isPending || updateStoreLinks.isPending}
        saved={saved}
        description={riskyChanges.length ? riskyChanges.join(" · ") : undefined}
        onClick={() => {
          if (errors.length > 0 || storeUrlErrors.length > 0) {
            const first =
              errors[0] ??
              (storeUrlErrors[0]
                ? ({ field: storeUrlErrors[0].field, code: "store_link_required" } as const)
                : undefined);
            toast.error(
              first && "code" in first && first.code === "store_link_required"
                ? t("admin.settings.storeLinksInvalidUrl")
                : (errorText(first as AppReleaseValidationError) ??
                    t("admin.settings.appReleaseSaveError")),
            );
            return;
          }
          update.mutate(form, {
            onSuccess: () => {
              updateStoreLinks.mutate(storeForm, {
                onSuccess: () => toast.success(t("admin.settings.appReleaseSaved")),
                onError: () => toast.error(t("admin.settings.appReleaseSaveError")),
              });
            },
            onError: () => toast.error(t("admin.settings.appReleaseSaveError")),
          });
        }}
      />
    </SectionCard>
  );
}

function SupportContactSection() {
  const { t } = useTranslation();
  const q = useSupportContactAdmin();
  const update = useUpdateSupportContact();
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  useEffect(() => {
    if (q.data) {
      setPhone(q.data.phone);
      setWhatsapp(q.data.whatsapp);
    }
  }, [q.data]);
  const saved = useSavedFlash(update.isPending, update.isSuccess);
  const phoneInvalid = normalizeSupportPhone(phone) === null;
  const whatsappInvalid = normalizeSupportPhone(whatsapp) === null;
  const field = (
    labelKey: string,
    value: string,
    setValue: (next: string) => void,
    invalid: boolean,
  ) => (
    <label className="block space-y-1">
      <span className="text-pro-13 font-semibold">{t(labelKey)}</span>
      <input
        dir="ltr"
        inputMode="tel"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-invalid={invalid}
        className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
      />
      {invalid ? (
        <span className="block text-xs text-destructive">
          {t("admin.settings.supportContactInvalid")}
        </span>
      ) : null}
    </label>
  );
  return (
    <SectionCard
      title={t("admin.settings.supportContactTitle")}
      subtitle={t("admin.settings.supportContactSubtitle")}
    >
      {q.isLoading ? (
        <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
      ) : q.isError ? (
        <AdminQueryError
          compact
          message={t("admin.settings.supportContactLoadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {field("admin.settings.supportContactPhone", phone, setPhone, phoneInvalid)}
            {field("admin.settings.supportContactWhatsapp", whatsapp, setWhatsapp, whatsappInvalid)}
          </div>
          <SaveButton
            pending={update.isPending}
            saved={saved}
            onClick={() => {
              if (phoneInvalid || whatsappInvalid || (!phone.trim() && !whatsapp.trim())) {
                toast.error(t("admin.settings.supportContactInvalid"));
                return;
              }
              update.mutate(
                { phone, whatsapp },
                {
                  onSuccess: () => toast.success(t("admin.settings.saved")),
                  onError: () => toast.error(t("admin.settings.supportContactSaveError")),
                },
              );
            }}
          />
        </div>
      )}
    </SectionCard>
  );
}

function PlatformContentSection() {
  const { t, i18n } = useTranslation();
  return (
    <SectionCard
      title={t("admin.settings.platformContentTitle")}
      subtitle={t("admin.settings.platformContentSubtitle")}
    >
      <div className="space-y-3">
        {CONTENT_KEYS.map((c) => (
          <ContentEditor key={c.key} contentKey={c.key} label={t(c.labelKey)} />
        ))}
      </div>
    </SectionCard>
  );
}

/**
 * Three tabs, money first (#777): the cards a wrong value costs money on are
 * never below developer switches.
 */
function AdminSettings() {
  const { t } = useTranslation();
  // Not strict: the same page also renders under /preview/admin/settings.
  const search = useSearch({ strict: false }) as { tab?: unknown };
  const navigate = useNavigate();
  const tab: SettingsTab = SETTINGS_TABS.includes(search.tab as SettingsTab)
    ? (search.tab as SettingsTab)
    : "money";
  return (
    <div className={catalogScreen}>
      <div
        role="tablist"
        aria-label={t("adminNav.section.settings")}
        className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:-mx-6 sm:px-6"
      >
        {SETTINGS_TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => void navigate({ to: ".", search: { tab: key } as never })}
            className={`focus-ring whitespace-nowrap rounded-full px-4 text-sm font-bold ${
              tab === key ? "bg-brand text-brand-foreground" : "bg-surface-2 text-muted-foreground"
            }`}
          >
            {t(`admin.settings.tabs.${key}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="space-y-4">
        {tab === "money" ? (
          <>
            <CommissionSection />
            <BillingSection />
            <LaunchCommissionSettingsSection />
            <FirstLessonGuaranteeSettingsSection />
            <CancellationPolicySection />
            <ProviderSettlementSettingsSection />
          </>
        ) : tab === "booking" ? (
          <>
            <ElderCareLaunchSettingsSection />
            <CategoriesSection />
            <ServiceAreasSection />
            <BookingExpirySection />
            <ReminderRulesSection />
            <ProviderReviewSlaSection />
          </>
        ) : (
          <>
            <AppReleaseSection />
            <ReleaseFeaturesSection />
            <SupportContactSection />
            <PlatformContentSection />
          </>
        )}
      </div>
    </div>
  );
}
