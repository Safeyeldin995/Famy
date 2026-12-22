import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { ConfirmCatalogButton } from "@/components/admin/CatalogControls";
import { useBillingSettings } from "@/lib/db/settings-queries";
import { useCategories } from "@/lib/db/queries";
import {
  useFirstLessonGuaranteeSettings,
  useLaunchCommissionSettings,
  useUpdateFirstLessonGuaranteeSettings,
  useUpdateLaunchCommissionSettings,
} from "@/lib/db/launch-offers-queries";
import { cairoDateOfInstant, cairoStartOfDayIso } from "@/lib/offers/launchOffers";

const OFFER_CATEGORIES = ["tutoring", "quran", "music", "languages", "babysitting"] as const;

function Card({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <details
      id={id}
      className="group/settings scroll-mt-24 rounded-[18px] bg-surface p-5"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="block text-[17px] font-bold">{title}</span>
        <ChevronDown
          aria-hidden
          className="h-5 w-5 shrink-0 transition-transform group-open/settings:rotate-180"
        />
      </summary>
      <div className="mt-4 space-y-3">{children}</div>
    </details>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-surface-2 px-3 py-2">
      <span className="text-sm font-semibold">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 rounded border-border"
      />
    </label>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  error?: string | null;
}) {
  return (
    <label htmlFor={id} className="block space-y-1">
      <span className="text-pro-13 font-semibold">{label}</span>
      <input
        id={id}
        inputMode="decimal"
        dir="ltr"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
      />
      {error ? (
        <span className="block text-[13px] font-semibold text-destructive">{error}</span>
      ) : null}
      {hint ? <span className="block text-[13px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function CategoryPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { t } = useTranslation();
  // #611: a switched-off section (e.g. school tutoring at launch) is hidden here.
  // Its saved choice stays in the setting and counts again once it is back on.
  const activeQ = useCategories();
  const active = new Set((activeQ.data ?? []).map((c) => c.slug));
  const shown = activeQ.data ? OFFER_CATEGORIES.filter((slug) => active.has(slug)) : OFFER_CATEGORIES;
  return (
    <fieldset className="space-y-2">
      <legend className="text-pro-13 font-semibold">
        {t("firstLessonGuarantee.settings.categories")}
      </legend>
      <div className="flex flex-wrap gap-2">
        {shown.map((slug) => {
          const on = value.includes(slug);
          return (
            <button
              key={slug}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((s) => s !== slug) : [...value, slug])}
              className={`focus-ring min-h-10 rounded-full border px-3 text-[13px] font-bold ${
                on ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface"
              }`}
            >
              {t(`offerCategories.${slug}`)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

const wholeIn = (s: string, min: number, max: number) => {
  const n = Number(s);
  return s.trim() !== "" && Number.isInteger(n) && n >= min && n <= max;
};

const percentOrEmpty = (s: string) => {
  if (s.trim() === "") return true;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 50 && Math.round(n * 100) === n * 100;
};

/** «ضمان أول حصة»: on/off, window, monthly cap, sections. */
export function FirstLessonGuaranteeSettingsSection() {
  const { t } = useTranslation();
  const q = useFirstLessonGuaranteeSettings();
  const update = useUpdateFirstLessonGuaranteeSettings();
  const [enabled, setEnabled] = useState(false);
  const [hours, setHours] = useState("");
  const [cap, setCap] = useState("");
  const [tutorCap, setTutorCap] = useState("");
  const [flagPercent, setFlagPercent] = useState("");
  const [flagMin, setFlagMin] = useState("");
  const [cats, setCats] = useState<string[]>([]);
  useEffect(() => {
    if (q.data) {
      setEnabled(q.data.enabled);
      setHours(String(q.data.window_hours));
      setCap(String(q.data.max_per_30_days));
      setTutorCap(String(q.data.max_per_tutor_30_days));
      setFlagPercent(String(Math.round(q.data.tutor_flag_ratio * 100)));
      setFlagMin(String(q.data.tutor_flag_min_first_lessons));
      setCats(q.data.category_slugs);
    }
  }, [q.data]);
  const rangeError = (value: string, min: number, max: number) =>
    wholeIn(value, min, max) ? null : t("adminSettingsUi.wholeRange", { min, max });
  const valid =
    wholeIn(hours, 1, 168) &&
    wholeIn(cap, 1, 10) &&
    wholeIn(tutorCap, 1, 50) &&
    wholeIn(flagPercent, 5, 100) &&
    wholeIn(flagMin, 1, 1000) &&
    cats.length > 0;

  return (
    <Card title={t("firstLessonGuarantee.settings.title")}>
      {q.isLoading ? (
        <p className="text-[13px] text-muted-foreground">{t("common.loading")}</p>
      ) : q.isError ? (
        <AdminQueryError
          message={t("firstLessonGuarantee.settings.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <>
          <Toggle
            label={t("firstLessonGuarantee.settings.enabled")}
            checked={enabled}
            onChange={setEnabled}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              id="guarantee-window-hours"
              label={t("firstLessonGuarantee.settings.windowHours")}
              value={hours}
              error={rangeError(hours, 1, 168)}
              onChange={setHours}
            />
            <NumberField
              id="guarantee-max-30"
              label={t("firstLessonGuarantee.settings.maxPer30Days")}
              value={cap}
              error={rangeError(cap, 1, 10)}
              onChange={setCap}
            />
            <NumberField
              id="guarantee-max-tutor-30"
              label={t("firstLessonGuarantee.settings.maxPerTutor30Days")}
              value={tutorCap}
              error={rangeError(tutorCap, 1, 50)}
              onChange={setTutorCap}
            />
            <NumberField
              id="guarantee-flag-percent"
              label={t("firstLessonGuarantee.settings.tutorFlagPercent")}
              value={flagPercent}
              error={rangeError(flagPercent, 5, 100)}
              onChange={setFlagPercent}
            />
            <NumberField
              id="guarantee-flag-min"
              label={t("firstLessonGuarantee.settings.tutorFlagMin")}
              value={flagMin}
              error={rangeError(flagMin, 1, 1000)}
              onChange={setFlagMin}
            />
          </div>
          <CategoryPicker value={cats} onChange={setCats} />
          {cats.length === 0 ? (
            <p className="text-[13px] font-semibold text-destructive">
              {t("adminSettingsUi.pickCategory")}
            </p>
          ) : null}
          <ConfirmCatalogButton
            description={t("adminCatalog.settingsImpact")}
            disabled={!valid || update.isPending}
            onConfirm={() =>
              update.mutate(
                {
                  enabled,
                  window_hours: Number(hours),
                  max_per_30_days: Number(cap),
                  max_per_tutor_30_days: Number(tutorCap),
                  tutor_flag_ratio: Number(flagPercent) / 100,
                  tutor_flag_min_first_lessons: Number(flagMin),
                  category_slugs: cats,
                },
                {
                  onSuccess: () => toast.success(t("firstLessonGuarantee.settings.saved")),
                  onError: () => toast.error(t("firstLessonGuarantee.settings.saveError")),
                },
              )
            }
          >
            {t("common.save")}
          </ConfirmCatalogButton>
        </>
      )}
    </Card>
  );
}

/** Lower commission for new tutors: on/off, rates, days, start, sections. */
export function LaunchCommissionSettingsSection() {
  const { t } = useTranslation();
  const q = useLaunchCommissionSettings();
  const billing = useBillingSettings();
  const update = useUpdateLaunchCommissionSettings();
  const [enabled, setEnabled] = useState(false);
  const [inPerson, setInPerson] = useState("");
  const [online, setOnline] = useState("");
  const [days, setDays] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [cats, setCats] = useState<string[]>([]);
  useEffect(() => {
    if (q.data) {
      setEnabled(q.data.enabled);
      setInPerson(q.data.percent_in_person == null ? "" : String(q.data.percent_in_person));
      setOnline(q.data.percent_online == null ? "" : String(q.data.percent_online));
      setDays(String(q.data.duration_days));
      setStartsAt(cairoDateOfInstant(q.data.starts_at));
      setCats(q.data.category_slugs);
    }
  }, [q.data]);
  const startIso = cairoStartOfDayIso(startsAt);
  const valid =
    percentOrEmpty(inPerson) &&
    percentOrEmpty(online) &&
    wholeIn(days, 1, 365) &&
    !!startIso &&
    cats.length > 0;
  const percentError = (value: string) =>
    percentOrEmpty(value) ? null : t("admin.settings.invalidPercent50");
  const regularIn = billing.data?.commission_percent ?? null;
  const regularOn = billing.data?.commission_percent_online ?? regularIn;

  return (
    <Card id="launch-commission" title={t("launchCommission.settings.title")}>
      {q.isLoading ? (
        <p className="text-[13px] text-muted-foreground">{t("common.loading")}</p>
      ) : q.isError ? (
        <AdminQueryError
          message={t("launchCommission.settings.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <>
          <Toggle
            label={t("launchCommission.settings.enabled")}
            checked={enabled}
            onChange={setEnabled}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              id="launch-percent-in-person"
              label={t("launchCommission.settings.percentInPerson")}
              value={inPerson}
              error={percentError(inPerson)}
              onChange={setInPerson}
              hint={
                regularIn != null
                  ? t("launchCommission.settings.regular", { percent: regularIn })
                  : undefined
              }
            />
            <NumberField
              id="launch-percent-online"
              label={t("launchCommission.settings.percentOnline")}
              value={online}
              error={percentError(online)}
              onChange={setOnline}
              hint={
                regularOn != null
                  ? t("launchCommission.settings.regular", { percent: regularOn })
                  : undefined
              }
            />
            <NumberField
              id="launch-duration-days"
              label={t("launchCommission.settings.durationDays")}
              value={days}
              error={wholeIn(days, 1, 365) ? null : t("adminSettingsUi.wholeRange", { min: 1, max: 365 })}
              onChange={setDays}
            />
            <label htmlFor="launch-starts-at" className="block space-y-1">
              <span className="text-pro-13 font-semibold">
                {t("launchCommission.settings.startsAt")}
              </span>
              <input
                id="launch-starts-at"
                type="date"
                dir="ltr"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="min-h-11 w-full rounded-xl border bg-surface px-3 text-pro-14"
              />
            </label>
          </div>
          <CategoryPicker value={cats} onChange={setCats} />
          {cats.length === 0 ? (
            <p className="text-[13px] font-semibold text-destructive">
              {t("adminSettingsUi.pickCategory")}
            </p>
          ) : null}
          <ConfirmCatalogButton
            description={t("adminCatalog.settingsImpact")}
            disabled={!valid || update.isPending}
            onConfirm={() =>
              update.mutate(
                {
                  enabled,
                  percent_in_person: inPerson.trim() === "" ? null : Number(inPerson),
                  percent_online: online.trim() === "" ? null : Number(online),
                  duration_days: Number(days),
                  // Keep the exact stored start when the day did not change.
                  starts_at:
                    q.data && cairoDateOfInstant(q.data.starts_at) === startsAt
                      ? q.data.starts_at
                      : startIso!,
                  category_slugs: cats,
                },
                {
                  onSuccess: () => toast.success(t("launchCommission.settings.saved")),
                  onError: () => toast.error(t("launchCommission.settings.saveError")),
                },
              )
            }
          >
            {t("common.save")}
          </ConfirmCatalogButton>
        </>
      )}
    </Card>
  );
}
