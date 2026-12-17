/**
 * Payment block rules shared by the web and the app (D3, D4, D5).
 * The UI stays separate; these pure functions decide what each block says.
 * Use relative imports only: the app loads this file through @shared.
 */
import { walletAlreadyApplied, walletSplitView, type WalletSplitView } from "../booking/walletCheckout";
import { COMPLETED_PAYMENT_KEY, completedPaymentState } from "./completedPaymentState";
import { walletCheckoutInfo } from "./walletCheckoutInfo";

export type PaymentTranslate = (key: string, opts?: Record<string, unknown>) => string;

/** Every value of the payments.status enum. */
export const PAYMENT_STATUSES = [
  "pending",
  "pending_review",
  "authorized",
  "captured",
  "rejected",
  "failed",
  "refunded",
  "partially_refunded",
] as const;

const KNOWN_STATUSES: ReadonlySet<string> = new Set(PAYMENT_STATUSES);

/** D5: one i18n key per payment status; an unknown or empty status never shows a raw key. */
export function paymentStatusKey(status: unknown): string {
  const key = String(status ?? "").trim().toLowerCase();
  return KNOWN_STATUSES.has(key) ? `money.paymentStatus.${key}` : "money.unknown";
}

export function paymentStatusText(status: unknown, t: PaymentTranslate): string {
  return t(paymentStatusKey(status));
}

/**
 * D5: on a completed booking, the line that says where the payment stands
 * (confirmed, under review, cash after the visit, awaiting). Null otherwise.
 */
export function completedPaymentKey(
  bookingStatus: string | null | undefined,
  payment: { status?: string | null; payment_method_type?: string | null } | null | undefined,
): string | null {
  if (bookingStatus !== "completed") return null;
  const state = completedPaymentState(payment);
  return state ? COMPLETED_PAYMENT_KEY[state] : null;
}

/**
 * D4: the paid-method name. When the wallet paid all or part of the booking,
 * say so instead of only the method the customer picked.
 */
export function paidMethodLabel(
  methodName: string,
  metadata: unknown,
  t: PaymentTranslate,
  lng?: string,
): string {
  const walletPaid = walletCheckoutInfo(metadata);
  if (!walletPaid) return methodName;
  const opts = lng ? { lng } : {};
  return walletPaid.walletOnly
    ? t("payment.walletMethod", opts)
    : t("payment.walletPlusMethod", { ...opts, method: methodName });
}

/**
 * D3: the wallet + card split shown before card checkout. The server spends
 * the available wallet balance first, so the customer sees the same maths.
 */
export function checkoutWalletSplit(input: {
  canPay: boolean;
  methodType: string | null | undefined;
  paymentStatus: string | null | undefined;
  metadata: unknown;
  total: number | null | undefined;
  available: number | null | undefined;
  balanceFetching: boolean;
  balanceOk: boolean;
}): WalletSplitView {
  return walletSplitView({
    eligible:
      input.canPay &&
      input.methodType === "online" &&
      input.paymentStatus === "pending" &&
      !walletAlreadyApplied(input.metadata),
    total: input.total,
    available: input.available,
    balanceFetching: input.balanceFetching,
    balanceOk: input.balanceOk,
  });
}

/** D3: the sentence for a split view, or null when there is nothing to say. */
export function walletSplitLine(
  view: WalletSplitView,
  formatAmount: (n: number) => string,
): { key: string; params: Record<string, string> } | null {
  if (view.kind === "checking") return { key: "payment.walletChecking", params: {} };
  if (view.kind !== "split") return null;
  return view.walletOnly
    ? { key: "payment.walletCoversAll", params: { wallet: formatAmount(view.walletPart) } }
    : {
        key: "payment.walletWillCover",
        params: { wallet: formatAmount(view.walletPart), card: formatAmount(view.cardPart) },
      };
}

/** D3: the checkout button label follows the split (wallet only vs card). */
export function checkoutButtonKey(view: WalletSplitView, cardKey: string): string {
  return view.kind === "split" && view.walletOnly ? "payment.payWithWallet" : cardKey;
}
