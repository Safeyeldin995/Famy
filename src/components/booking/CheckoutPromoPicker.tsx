import { useCallback, useState } from "react";
import { Drawer } from "vaul";
import { X, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { latinCustomerText } from "@/components/famio/customerProviders";
import { TextField } from "@/components/famio/TextField";
import { ICON_STROKE } from "@/lib/icons/constants";
import {
  validatePromoCode,
  type FeaturedPromoCode,
  type PromoBookingMode,
} from "@/lib/db/promo-codes-queries";
import { useCheckoutPromoCodes, useCheckoutPromoHistory } from "@/lib/promo/checkoutPromoQueries";
import { cairoDateLabel, famyDateLocale } from "@/lib/format/cairoTime";
import { currentLang } from "@/lib/i18n";
import { promoDescription, promoDiscountLabel } from "@/lib/promo/display";
import { formatEGP } from "@/lib/format";
import { v5BackCircle, v5Card } from "@/lib/web/v5Classes";
import type { AppliedCheckoutPromo } from "@/lib/promo/reconcileAppliedCheckoutPromo";

export type { AppliedCheckoutPromo };

const promoCodeBadge =
  "rounded-lg border-2 border-dashed border-[var(--site-pink)] bg-[var(--site-pink-tint)] px-2.5 py-1.5 font-mono text-pro-14 font-extrabold text-[var(--site-pink-dark)]";

export function CheckoutPromoPicker({
  serviceId,
  serviceMode,
  subtotal,
  applied,
  onApplied,
  bookingError,
  onClearBookingError,
}: {
  serviceId: string;
  /** Booking mode: codes limited to the other mode are hidden and refused. */
  serviceMode: PromoBookingMode;
  subtotal: number;
  applied: AppliedCheckoutPromo | null;
  onApplied: (value: AppliedCheckoutPromo | null) => void;
  bookingError?: string;
  onClearBookingError?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const promos = useCheckoutPromoCodes(serviceId, serviceMode, subtotal);
  const history = useCheckoutPromoHistory(open);
  const offers = promos.data ?? [];
  const [manual, setManual] = useState("");
  const [checking, setChecking] = useState(false);
  const [sheetError, setSheetError] = useState("");
  const [applyingId, setApplyingId] = useState<string | null>(null);

  const applyCode = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) return;
      setChecking(true);
      setSheetError("");
      onClearBookingError?.();
      try {
        const result = await validatePromoCode(trimmed, serviceId, subtotal, serviceMode);
        if (result.ok) {
          onApplied({
            id: result.promo_code_id,
            discount: result.discount_amount,
            code: trimmed,
            validatedSubtotal: subtotal,
          });
          setManual("");
          setOpen(false);
        } else {
          setSheetError(
            t(`bookFlow.promoError.${result.reason}`, t("bookFlow.promoError.not_found")),
          );
        }
      } catch {
        setSheetError(t("common.somethingWentWrong"));
      } finally {
        setChecking(false);
        setApplyingId(null);
      }
    },
    [onApplied, onClearBookingError, serviceId, serviceMode, subtotal, t],
  );

  const remove = () => {
    onApplied(null);
    setManual("");
    setSheetError("");
    onClearBookingError?.();
  };

  return (
    <div className="mb-4">
      {applied ? (
        <div className="flex items-center gap-3 rounded-[1.375rem] border-2 border-[var(--site-pink)] bg-[var(--site-pink-tint)] px-4 py-3">
          <span className={promoCodeBadge} dir="ltr">
            {applied.code}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-pro-14 font-extrabold">{t("bookFlow.promoApplied2")}</p>
            <p className="text-pro-12 text-muted-foreground">
              {t("bookFlow.promoApplied", { amount: formatEGP(applied.discount) })}
            </p>
          </div>
          <button
            type="button"
            onClick={remove}
            aria-label={t("bookFlow.promoRemove")}
            className="focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-full"
          >
            <X className="h-4 w-4" strokeWidth={ICON_STROKE} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          data-testid="promo-open"
          onClick={() => {
            setManual("");
            setSheetError("");
            setOpen(true);
          }}
          className={`focus-ring flex w-full min-h-14 items-center gap-3 rounded-[1.375rem] px-4 py-3 text-start ${v5Card}`}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--site-pink-tint)] text-pro-14 font-extrabold text-brand-text">
            %
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-pro-14 font-extrabold">{t("bookFlow.promoCardTitle")}</span>
            <span className="block text-pro-12 text-muted-foreground">
              {offers.length === 0
                ? t("bookFlow.promoCardHintNone")
                : t("bookFlow.promoCardHint", { count: offers.length })}
            </span>
          </span>
          <span className="shrink-0 text-pro-12 font-extrabold text-brand-text">
            {t("bookFlow.promoShowCodes")}
          </span>
        </button>
      )}
      {bookingError ? (
        <p className="mt-2 text-pro-12 font-semibold text-destructive" role="alert">
          {bookingError}
        </p>
      ) : null}
      <Drawer.Root open={open} onOpenChange={setOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-[rgba(42,15,34,0.45)]" />
          <Drawer.Content
            className="fixed inset-x-0 bottom-0 z-[60] mx-auto grid max-h-[88vh] max-w-[480px] gap-3 overflow-y-auto rounded-t-[1.625rem] bg-white px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-2.5"
            dir={i18n?.dir?.() ?? "rtl"}
            aria-describedby={undefined}
          >
            <div className="mx-auto h-1.5 w-10 rounded-sm bg-[var(--site-line)]" />
            <div className="flex items-center justify-between gap-2">
              <Drawer.Title className="text-pro-18 font-extrabold">
                {t("bookFlow.promoSheetTitle")}
              </Drawer.Title>
              <Drawer.Close
                className={`${v5BackCircle} !h-9 !w-9`}
                aria-label={t("providerApply.close")}
              >
                <X size={18} strokeWidth={ICON_STROKE} />
              </Drawer.Close>
            </div>
            <p className="text-pro-12 font-extrabold uppercase tracking-widest text-muted-foreground">
              {t("bookFlow.promoAvailableTitle")}
            </p>
            <div className="max-h-[42vh] space-y-0 overflow-y-auto">
              {promos.isLoading ? (
                <div className="h-24 animate-pulse rounded-[1.375rem] bg-surface-2" />
              ) : promos.isError ? (
                <p className="text-pro-13 text-muted-foreground">{t("common.tryAgain")}</p>
              ) : !offers.length ? (
                <p className="text-pro-13 text-muted-foreground">
                  {t("promoCodes.availableEmptyBody")}
                </p>
              ) : (
                <div className={`overflow-hidden ${v5Card}`}>
                  {offers.map((offer, index) => (
                    <CheckoutPromoOfferCard
                      key={offer.id}
                      offer={offer}
                      busy={applyingId === offer.id}
                      divider={index < offers.length - 1}
                      onUse={() => {
                        setApplyingId(offer.id);
                        void applyCode(offer.code);
                      }}
                    />
                  ))}
                </div>
              )}
              <p className="pt-4 text-pro-12 font-extrabold uppercase tracking-widest text-muted-foreground">
                {t("bookFlow.promoPreviousTitle")}
              </p>
              {history.isLoading ? (
                <div className="h-12 animate-pulse rounded-[1.375rem] bg-surface-2" />
              ) : history.isError ? (
                <p className="text-pro-13 text-muted-foreground">{t("common.tryAgain")}</p>
              ) : !history.data?.length ? (
                <p className="text-pro-13 text-muted-foreground">
                  {t("promoCodes.historyEmptyBody")}
                </p>
              ) : (
                <div className="space-y-2 opacity-70">
                  {history.data.map((row) => (
                    <div key={`${row.kind}-${row.promo_code_id}-${row.event_at}`}>
                      <p className="font-mono text-pro-14 font-extrabold" dir="ltr">
                        {row.code}
                      </p>
                      <p className="text-pro-12 text-muted-foreground">
                        {cairoDateLabel(row.event_at, famyDateLocale(i18n.language), {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                        {" · "}
                        {row.kind === "used"
                          ? t("promoCodes.used")
                          : t("bookFlow.promoError.expired")}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <p className="text-pro-12 text-muted-foreground">{t("bookFlow.promoOnePerBooking")}</p>
            <div className="space-y-2">
              <TextField
                label={t("bookFlow.promoPlaceholder")}
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder={t("bookFlow.promoPlaceholder")}
                disabled={checking}
              />
              {sheetError ? (
                <p className="text-pro-12 font-semibold text-destructive" role="alert">
                  {sheetError}
                </p>
              ) : null}
              <button
                type="button"
                data-testid="promo-apply"
                disabled={!manual.trim() || checking}
                onClick={() => void applyCode(manual)}
                className="focus-ring flex h-[54px] w-full items-center justify-center rounded-full bg-brand text-pro-14 font-extrabold text-brand-foreground disabled:opacity-50"
              >
                {checking && !applyingId ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  t("bookFlow.promoApply")
                )}
              </button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}

function CheckoutPromoOfferCard({
  offer,
  onUse,
  busy,
  divider,
}: {
  offer: FeaturedPromoCode;
  onUse: () => void;
  busy: boolean;
  divider: boolean;
}) {
  const { t, i18n } = useTranslation();
  const description = promoDescription(offer, i18n.language);
  const discount = promoDiscountLabel(offer, t, currentLang() as string);
  const expires = offer.expires_at
    ? t("promoCodes.expires", {
        date: cairoDateLabel(offer.expires_at, famyDateLocale(i18n.language), {
          day: "numeric",
          month: "long",
        }),
      })
    : null;
  return (
    <>
      <div className="flex items-center gap-3 px-4 py-4">
        <span className={`shrink-0 ${promoCodeBadge}`} dir="ltr">
          {offer.code}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-pro-14 font-extrabold text-brand-text">{discount}</p>
          {description ? (
            <p className="text-pro-13 text-muted-foreground">{latinCustomerText(description)}</p>
          ) : null}
          {expires ? <p className="text-pro-12 text-muted-foreground">{expires}</p> : null}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onUse}
          className="focus-ring tap-scale inline-flex min-h-10 shrink-0 items-center rounded-full bg-brand px-4 text-pro-12 font-extrabold text-brand-foreground disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("bookFlow.promoUse")}
        </button>
      </div>
      {divider ? <hr className="border-0 border-t border-[var(--site-line)]" /> : null}
    </>
  );
}
