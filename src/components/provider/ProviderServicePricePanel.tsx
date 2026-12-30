import {
  ServicePricePicker,
  isPriceInRange,
  isSavedPriceOutOfRange,
} from "@/components/provider/ServicePricePicker";
import { profilePriceDirty } from "@/lib/provider/profilePriceDirty";
import {
  providerPriceChangeDirty,
  providerPriceNeedsAdminReview,
  providerServicePriceEditingBlocked,
} from "@/lib/provider/providerPriceChangeRequest";
import { useTranslation } from "react-i18next";

type Props = {
  serviceId: string;
  onboardingStatus: string;
  serviceStatus: string;
  min: number | null;
  max: number | null;
  livePrice: number | null;
  pendingPrice: number | null;
  rejectionReason: string | null;
  draft: number | null | undefined;
  unitLabel: string;
  onDraftChange: (price: number) => void;
  rangePending?: boolean;
  rangeError?: boolean;
  onRetryRange?: () => void;
  onSaveDirect: () => void;
  onRequestChange: () => void;
  onCancelRequest: () => void;
  savePending: boolean;
  cancelPending: boolean;
  errorMessage?: string;
};

export function ProviderServicePricePanel({
  serviceId,
  onboardingStatus,
  serviceStatus,
  min,
  max,
  livePrice,
  pendingPrice,
  rejectionReason,
  draft,
  unitLabel,
  onDraftChange,
  rangePending = false,
  rangeError = false,
  onRetryRange,
  onSaveDirect,
  onRequestChange,
  onCancelRequest,
  savePending,
  cancelPending,
  errorMessage,
}: Props) {
  const { t } = useTranslation();
  const priceLocked = providerServicePriceEditingBlocked(serviceStatus);
  const needsReview = providerPriceNeedsAdminReview(onboardingStatus, serviceStatus);
  const pickerValue = draft ?? pendingPrice ?? livePrice ?? null;

  return (
    <div id={`price-${serviceId}`} className="mt-2 min-w-0 scroll-mt-4 space-y-2">
      {isSavedPriceOutOfRange(livePrice, min, max) && (
        <p className="rounded-xl bg-amber-100 p-2 text-xs font-semibold text-amber-800">
          {t("pricePicker.outOfRange")}
        </p>
      )}
      {rejectionReason && !pendingPrice ? (
        <p className="rounded-xl bg-coral/10 p-2 text-xs font-semibold text-brand-text">
          {t("pro.profile.priceChangeRejected", { reason: rejectionReason })}
        </p>
      ) : null}
      {pendingPrice != null ? (
        <p className="rounded-xl bg-brand/10 p-2 text-xs font-semibold text-brand-text">
          {t("pro.profile.priceChangePending", {
            requested: pendingPrice,
            current: livePrice ?? "—",
          })}
        </p>
      ) : null}
      {priceLocked ? (
        <p className="rounded-xl bg-muted/50 p-2 text-xs font-semibold text-muted-foreground">
          {t("pro.serviceLifecycle.priceResumeFirst")}
        </p>
      ) : null}
      {rangeError ? (
        <p role="alert" className="text-[13px] font-semibold text-destructive">
          {t("proHome.loadError")}{" "}
          <button type="button" onClick={onRetryRange} className="min-h-12 font-bold underline">
            {t("common.tryAgain")}
          </button>
        </p>
      ) : null}
      <label className="block">
        <span className="block text-base font-bold">{unitLabel}</span>
        <input
          type="number"
          inputMode="numeric"
          min={min ?? undefined}
          max={max ?? undefined}
          value={pickerValue ? pickerValue : ""}
          disabled={pendingPrice != null || priceLocked || rangePending}
          onChange={(e) => onDraftChange(Number(e.target.value) || 0)}
          className="mt-1 min-h-12 w-full rounded-xl border border-border px-3 text-base"
        />
        {min != null &&
        max != null &&
        draft != null &&
        draft > 0 &&
        !isPriceInRange(draft, min, max) ? (
          <span role="alert" className="mt-1 block text-[13px] font-bold text-destructive">
            {t("proHome.priceOutOfRange", { min, max })}
          </span>
        ) : null}
        {min != null && max != null ? (
          <span className="mt-1 block text-[13px] text-muted-foreground">
            {t("proHome.priceHint", { min, max })}
          </span>
        ) : null}
      </label>
      {!priceLocked && needsReview ? (
        <>
          {pendingPrice != null ? (
            <button
              type="button"
              onClick={onCancelRequest}
              disabled={cancelPending}
              className="min-h-11 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-50"
            >
              {t("pro.profile.cancelPriceChange")}
            </button>
          ) : providerPriceChangeDirty(draft, livePrice, pendingPrice) ? (
            <button
              type="button"
              onClick={onRequestChange}
              disabled={savePending || rangePending || !isPriceInRange(draft, min, max)}
              className="min-h-11 rounded-lg bg-brand px-3 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {t("pro.profile.requestPriceChange")}
            </button>
          ) : null}
        </>
      ) : !priceLocked && profilePriceDirty(draft ?? undefined, livePrice) ? (
        <button
          type="button"
          onClick={onSaveDirect}
          disabled={savePending || rangePending || !isPriceInRange(draft, min, max)}
          className="min-h-11 rounded-lg bg-brand px-3 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
        >
          {t("common.save")}
        </button>
      ) : null}
      {errorMessage ? (
        <p className="text-pro-12 font-semibold text-brand-text">{errorMessage}</p>
      ) : null}
    </div>
  );
}
