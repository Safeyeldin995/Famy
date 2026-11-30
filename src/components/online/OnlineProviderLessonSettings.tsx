import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PriceStepper } from "@/components/famio/PriceStepper";
import { PrimaryButton } from "@/components/famio/ui";
import {
  useCancelServiceOnlinePriceChange,
  useSaveCapabilityOnlinePrice,
  useSaveOfferingMode,
  useSaveServiceOnlinePrice,
  type OnlineSettingsCapabilityRow,
  type OnlineSettingsServiceRow,
} from "@/lib/db/online-lesson-settings-queries";
import { formatMoneyNumber } from "@/lib/format";
import { currentLang } from "@/lib/i18n";
import {
  isOfferingModeOptionDisabled,
  isOfferingModeSaveAllowed,
  isOnlineReadyProviderService,
  normalizeOfferingMode,
  type ProviderOfferingMode,
} from "@/lib/online/offeringMode";
import { isPriceInRange } from "@/lib/provider/priceOptions";
import { isTutoringCategorySlug, localizedTaxonomyName } from "@/lib/tutoring/teachingCapabilities";

const MODE_OPTIONS: { value: ProviderOfferingMode; key: string }[] = [
  { value: "in_person", key: "pro.onlineLessons.modeInPerson" },
  { value: "online", key: "pro.onlineLessons.modeOnline" },
  { value: "both", key: "pro.onlineLessons.modeBoth" },
];

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 rounded-3xl bg-white p-5 shadow-sm sm:p-6">
      {children}
    </section>
  );
}

/**
 * «الحصص الأونلاين» on the website (#712): the same rules as the app screen.
 * Only services whose section allows online lessons and is switched on get an
 * online price (#685): music is at home only and school tutoring is off.
 */
export function OnlineProviderLessonSettings({
  providerId,
  isVerified,
  isApproved,
  offeringMode,
  services,
  capabilities,
}: {
  providerId: string;
  isVerified: boolean;
  isApproved: boolean;
  offeringMode: string | null | undefined;
  services: OnlineSettingsServiceRow[];
  capabilities: OnlineSettingsCapabilityRow[];
}) {
  const { t } = useTranslation();
  const lang = currentLang() === "ar" ? "ar" : "en";
  const [mode, setMode] = useState<ProviderOfferingMode>(normalizeOfferingMode(offeringMode));
  const [priceDrafts, setPriceDrafts] = useState<Record<string, number>>({});
  const [capDrafts, setCapDrafts] = useState<Record<string, number>>({});
  const [success, setSuccess] = useState("");
  const [failed, setFailed] = useState(false);
  const saveMode = useSaveOfferingMode();
  const saveServicePrice = useSaveServiceOnlinePrice();
  const cancelServicePrice = useCancelServiceOnlinePriceChange();
  const saveCapPrice = useSaveCapabilityOnlinePrice();

  const onlineReady = useMemo(
    () => services.filter((row) => isOnlineReadyProviderService(row)),
    [services],
  );
  const approvedCaps = useMemo(
    () =>
      capabilities.filter(
        (cap) =>
          cap.status === "approved" && onlineReady.some((row) => row.service_id === cap.service_id),
      ),
    [capabilities, onlineReady],
  );
  const canEnableOnline = isVerified && isApproved && onlineReady.length > 0;

  const run = async (action: () => Promise<unknown>, okMessage: string) => {
    setFailed(false);
    setSuccess("");
    try {
      await action();
      setSuccess(okMessage);
    } catch {
      setFailed(true);
    }
  };

  if (onlineReady.length === 0) {
    return (
      <Card>
        <h2 className="text-pro-16 font-extrabold">{t("pro.onlineLessons.emptyTitle")}</h2>
        <p className="text-pro-14 text-muted-foreground">{t("pro.onlineLessons.emptyBody")}</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <h2 className="text-pro-16 font-extrabold">{t("pro.onlineLessons.modeLabel")}</h2>
        <p className="text-pro-13 text-muted-foreground">{t("pro.onlineLessons.modeHint")}</p>
        {!canEnableOnline ? (
          <p className="text-pro-13 text-muted-foreground">
            {t("pro.onlineLessons.verifyRequired")}
          </p>
        ) : null}
        <div
          className="flex flex-wrap gap-2"
          role="radiogroup"
          aria-label={t("pro.onlineLessons.modeLabel")}
        >
          {MODE_OPTIONS.map((option) => {
            const disabled = isOfferingModeOptionDisabled(option.value, canEnableOnline);
            const active = mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => setMode(option.value)}
                className={`focus-ring min-h-11 rounded-full border px-4 py-2 text-pro-13 font-bold disabled:opacity-40 ${
                  active
                    ? "border-navy bg-navy text-navy-foreground"
                    : "border-border bg-white text-foreground"
                }`}
              >
                {t(option.key)}
              </button>
            );
          })}
        </div>
        <PrimaryButton
          className="h-11 px-6"
          disabled={saveMode.isPending || !isOfferingModeSaveAllowed(mode, canEnableOnline)}
          onClick={() =>
            void run(() => saveMode.mutateAsync(mode), t("pro.onlineLessons.modeSaved"))
          }
        >
          {t("pro.onlineLessons.saveMode")}
        </PrimaryButton>
      </Card>

      {approvedCaps.map((cap) => {
        const service = onlineReady.find((row) => row.service_id === cap.service_id)?.service;
        const min = service?.minimum_price ?? null;
        const max = service?.maximum_price ?? null;
        const label = [cap.subject, cap.level]
          .map((row) => (row ? localizedTaxonomyName(row, lang) : ""))
          .filter(Boolean)
          .join(" · ");
        const current = capDrafts[cap.id] ?? cap.online_session_price ?? cap.session_price;
        return (
          <Card key={cap.id}>
            <h3 className="text-pro-15 font-extrabold">{label}</h3>
            {cap.online_session_price == null ? (
              <p className="text-pro-13 text-muted-foreground">
                {t("pro.onlineLessons.usesInPersonPrice", {
                  price: formatMoneyNumber(cap.session_price),
                })}
              </p>
            ) : null}
            <PriceStepper
              min={min}
              max={max}
              value={current}
              unitLabel={t("pricePicker.sessionUnit")}
              onChange={(next) => setCapDrafts((d) => ({ ...d, [cap.id]: next }))}
            />
            <PrimaryButton
              className="h-11 px-6"
              variant="outline"
              disabled={saveCapPrice.isPending || !isPriceInRange(current, min ?? 0, max)}
              onClick={() =>
                void run(
                  () =>
                    saveCapPrice.mutateAsync({
                      providerId,
                      capabilityId: cap.id,
                      // Unchanged and never set: keep following the at-home price.
                      price:
                        cap.online_session_price == null && current === cap.session_price
                          ? null
                          : current,
                    }),
                  t("pro.onlineLessons.onlinePriceSaved"),
                )
              }
            >
              {t("pro.common.save")}
            </PrimaryButton>
          </Card>
        );
      })}

      {onlineReady
        .filter((row) => !isTutoringCategorySlug(row.service?.category?.slug))
        .map((row) => {
          const service = row.service!;
          const id = row.service_id;
          const min = service.minimum_price ?? null;
          const max = service.maximum_price ?? null;
          const live = row.online_price_override ?? row.price_override;
          const pending = row.pending_online_price_override;
          const current = priceDrafts[id] ?? pending ?? live ?? min ?? null;
          return (
            <Card key={id}>
              <h3 className="text-pro-15 font-extrabold">{localizedTaxonomyName(service, lang)}</h3>
              {pending != null && live != null ? (
                <p className="text-pro-13 text-muted-foreground">
                  {t("pro.onlineLessons.onlinePricePending", {
                    requested: formatMoneyNumber(pending),
                    current: formatMoneyNumber(live),
                  })}
                </p>
              ) : null}
              <PriceStepper
                min={min}
                max={max}
                value={current}
                unitLabel={t("pricePicker.sessionUnit")}
                onChange={(next) => setPriceDrafts((d) => ({ ...d, [id]: next }))}
              />
              <div className="flex flex-wrap gap-2">
                <PrimaryButton
                  className="h-11 px-6"
                  variant="outline"
                  disabled={saveServicePrice.isPending || !isPriceInRange(current, min ?? 0, max)}
                  onClick={() =>
                    current != null &&
                    void run(
                      () =>
                        saveServicePrice.mutateAsync({
                          providerId,
                          serviceId: id,
                          price: current,
                          asRequest: isApproved,
                        }),
                      isApproved
                        ? t("pro.onlineLessons.onlinePriceChangeSubmitted")
                        : t("pro.onlineLessons.onlinePriceSaved"),
                    )
                  }
                >
                  {isApproved
                    ? t("pro.onlineLessons.requestOnlinePriceChange")
                    : t("pro.common.save")}
                </PrimaryButton>
                {pending != null ? (
                  <PrimaryButton
                    className="h-11 px-6"
                    variant="outline"
                    disabled={cancelServicePrice.isPending}
                    onClick={() =>
                      void run(
                        () => cancelServicePrice.mutateAsync({ providerId, serviceId: id }),
                        t("pro.onlineLessons.onlinePriceChangeCancelled"),
                      )
                    }
                  >
                    {t("pro.onlineLessons.cancelOnlinePriceChange")}
                  </PrimaryButton>
                ) : null}
              </div>
            </Card>
          );
        })}

      <div aria-live="polite">
        {success ? <p className="text-pro-14 font-bold text-success">{success}</p> : null}
        {failed ? <p className="text-pro-14 font-bold text-coral">{t("common.error")}</p> : null}
      </div>
    </div>
  );
}
