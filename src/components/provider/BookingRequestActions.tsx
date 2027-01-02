import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CancelBookingDialog, PrimaryButton } from "@/components/famio/ui";
import { useProviderUpdateBookingStatus } from "@/lib/db/provider-queries";
import { useCancelBooking } from "@/lib/db/cancellation-queries";

/** Same mutations, disabled states and decline confirmation as booking detail. */
export function BookingRequestActions({
  id,
  onResponded,
  hideDeclineButton,
  declineOpen,
  onDeclineOpenChange,
}: {
  id: string;
  /** Called after the provider accepted or declined (e.g. to offer browser notifications). */
  onResponded?: () => void;
  /** When true, only the accept button is shown (decline lives elsewhere). */
  hideDeclineButton?: boolean;
  declineOpen?: boolean;
  onDeclineOpenChange?: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const update = useProviderUpdateBookingStatus();
  const cancel = useCancelBooking();
  const [decliningInternal, setDecliningInternal] = useState(false);
  const declining = declineOpen ?? decliningInternal;
  const setDeclining = onDeclineOpenChange ?? setDecliningInternal;
  const onError = (error: Error) => toast.error(error.message || t("common.somethingWentWrong"));
  return (
    <>
      {hideDeclineButton ? (
        <PrimaryButton
          className="h-12 w-full"
          disabled={update.isPending}
          data-testid="online-lesson-accept"
          onClick={() =>
            update.mutate(
              { id, status: "confirmed" },
              { onSuccess: () => onResponded?.(), onError },
            )
          }
        >
          {t("proWork.accept")}
        </PrimaryButton>
      ) : (
        <div className="grid grid-cols-2 gap-2 border-t border-[var(--site-line)] p-3">
          <button
            className="focus-ring min-h-11 rounded-xl border border-brand bg-brand text-pro-14 font-bold text-brand-foreground disabled:opacity-50"
            disabled={update.isPending}
            onClick={() =>
              update.mutate(
                { id, status: "confirmed" },
                { onSuccess: () => onResponded?.(), onError },
              )
            }
          >
            {t("proWork.accept")}
          </button>
          <button
            className="focus-ring min-h-11 rounded-xl border border-coral bg-surface text-pro-14 font-bold text-brand-text disabled:opacity-50"
            disabled={update.isPending || cancel.isPending}
            onClick={() => setDeclining(true)}
          >
            {t("proRound2.decline")}
          </button>
        </div>
      )}
      <CancelBookingDialog
        open={declining}
        actorType="provider"
        bookingStatus="pending"
        title={t("pro.booking.declineConfirm")}
        body={t("pro.booking.irreversible")}
        reasonLabel={t("pro.booking.reasonLabel")}
        notePlaceholder={t("pro.booking.reasonPlaceholder")}
        confirmLabel={t("pro.booking.confirm")}
        cancelLabel={t("pro.booking.keep")}
        pending={cancel.isPending}
        onCancel={() => setDeclining(false)}
        onConfirm={(reasonId, note) =>
          cancel.mutate(
            { bookingId: id, reasonId, note },
            {
              onSuccess: () => {
                setDeclining(false);
                onResponded?.();
              },
              onError,
            },
          )
        }
      />
    </>
  );
}
