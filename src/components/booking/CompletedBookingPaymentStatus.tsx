import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { useBookingPayment } from "@/lib/db/payment-queries";
import { completedPaymentKey } from "@/lib/payments/paymentBlockModel";
import { formatEGP } from "@/lib/format";

/**
 * Completed booking page: where the payment stands, read-only (no pay or upload buttons).
 * After the visit Famy may still confirm an InstaPay receipt; the customer sees it here.
 */
export function CompletedBookingPaymentStatus({ bookingId }: { bookingId: string }) {
  const { t } = useTranslation();
  const q = useBookingPayment(bookingId);
  const p = q.data as { status?: string; payment_method_type?: string; amount?: number | string } | null | undefined;
  // D5: the same completed-payment line as the app (shared rule).
  const key = completedPaymentKey("completed", p);
  if (!p || !key) return null;
  return (
    <div className="mt-4 rounded-2xl bg-surface-2 px-4 py-3" data-testid="completed-payment-status">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-extrabold">{t("payment.title")}</span>
        <span className="whitespace-nowrap text-sm font-extrabold">{formatEGP(Number(p.amount ?? 0))}</span>
      </div>
      <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold">
        {key === "payment.confirmed" ? <Check className="h-4 w-4 text-success" aria-hidden="true" /> : null}
        {t(key)}
      </p>
    </div>
  );
}
