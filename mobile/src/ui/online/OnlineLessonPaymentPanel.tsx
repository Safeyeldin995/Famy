import { readFailed } from "@shared/query/readPolicy";
import { useEffect, useMemo, useRef, useState } from "react";
import { space } from "../theme";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useActivePaymentMethods, useCreatePayment } from "@/lib/bookingQueries";
import { useBookingPayment } from "@/lib/queries";
import { supabase } from "@/lib/supabase";
import { useWalletBalances } from "@/lib/walletQueries";
import { startPaymob, peekPayment, stashPayment, clearPayment } from "@/lib/mobilePayments";
import type { PendingPaymentSelection } from "@/lib/bookingPure";
import { appliedWalletCheckout } from "@shared/booking/walletCheckout";
import { moneyHeld } from "@shared/payments/refundOwed";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { QueryState, ui, moneyTextStyle } from "@/ui/Page";
import { money } from "@/lib/presentation";
import { hapticSuccess } from "@/ui/haptics";

type Props = {
  bookingId: string;
  total: number;
  onPaid: () => void;
  /** In-person care and home services: «visit» wording instead of «lesson». */
  visit?: boolean;
};

export function OnlineLessonPaymentPanel({ bookingId, total, onPaid, visit }: Props) {
  const { t, i18n } = useTranslation();
  const paymentQ = useBookingPayment(bookingId);
  const methods = useActivePaymentMethods();
  const wallet = useWalletBalances();
  const create = useCreatePayment();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const prepared = useRef(false);

  const onlineMethod = useMemo(
    () =>
      methods.data?.find((m) => m.is_default && m.method_type === "online") ??
      methods.data?.find((m) => m.method_type === "online"),
    [methods.data],
  );

  // After a first attempt the wallet is already debited: show what is left, not the full total.
  const applied = appliedWalletCheckout(paymentQ.data);
  const available = applied ? applied.walletPart : Number(wallet.data?.available_amount ?? 0);
  const cardDue = applied ? applied.cardDue : Math.max(0, total - available);
  const walletOnly = !applied && cardDue <= 0.01;

  useEffect(() => {
    if (prepared.current || !onlineMethod) return;
    void peekPayment(bookingId).then((sel) => {
      if (!sel) {
        const payload: PendingPaymentSelection = {
          paymentMethodId: onlineMethod.id,
          methodType: "online",
        };
        void stashPayment(bookingId, payload);
      }
      prepared.current = true;
    });
  }, [bookingId, onlineMethod]);

  const captured = moneyHeld({
    paymentStatus: paymentQ.data?.status,
    methodType: paymentQ.data?.payment_method_type,
    proofPath: paymentQ.data?.proof_path,
  });

  if (captured || paymentQ.isLoading) return null;
  // Not knowing the payment is not the same as having none: never offer to pay again.
  if (readFailed(paymentQ)) return <QueryState query={paymentQ} />;

  async function payOnce() {
    if (!onlineMethod) {
      setError(t("onlineLesson.payNoMethod"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      // Reuse only a card payment that can still be paid; any other (an InstaPay
      // transfer, a rejected attempt) is left alone and a new card payment is made.
      const existing = paymentQ.data;
      let paymentId =
        existing?.payment_method_type === "online" && existing.status === "pending"
          ? existing.id
          : undefined;
      if (!paymentId) {
        const { count } = await supabase
          .from("payments")
          .select("id", { count: "exact", head: true })
          .eq("booking_id", bookingId)
          .eq("status", "rejected");
        if (count && count > 0) {
          await supabase.rpc("customer_release_booking_checkout_wallet", {
            p_booking_id: bookingId,
          });
        }
        const payment = await create.mutateAsync({
          bookingId,
          paymentMethodId: onlineMethod.id,
          methodType: "online",
        });
        paymentId = payment.id;
        await clearPayment(bookingId);
      }
      const { data: walletResult, error: walletErr } = await supabase.rpc(
        "customer_apply_wallet_at_checkout",
        { p_payment_id: paymentId },
      );
      if (walletErr) throw walletErr;
      const payload =
        walletResult && typeof walletResult === "object"
          ? (walletResult as { paid_via_wallet_only?: boolean; card_amount?: number })
          : null;
      const captured =
        payload?.paid_via_wallet_only === true ||
        (payload?.card_amount != null && Number(payload.card_amount) <= 0.01);
      if (captured) {
        await paymentQ.refetch();
        hapticSuccess();
        onPaid();
        return;
      }
      await startPaymob(bookingId, paymentId, "card");
      const refetched = await paymentQ.refetch();
      if (
        moneyHeld({
          paymentStatus: refetched.data?.status,
          methodType: refetched.data?.payment_method_type,
          proofPath: refetched.data?.proof_path,
        })
      ) {
        hapticSuccess();
        onPaid();
      }
    } catch {
      setError(t("onlineLesson.payFailedNext"));
    } finally {
      // A checkout may have spent wallet balance: never show a stale balance elsewhere.
      void qc.invalidateQueries({ queryKey: ["customer-wallet-balances"] });
      void qc.invalidateQueries({ queryKey: ["customer-wallet-entries"] });
      setBusy(false);
    }
  }

  return (
    <View style={[ui.card, { gap: space.md }]}>
      <Text size="xl" weight="heavy">
        {t(visit ? "onlineLesson.payTitleVisit" : "onlineLesson.payTitle")}
      </Text>
      {available > 0 ? (
        <Text size="sm" tone="muted">
          {t("onlineLesson.walletApplied", { amount: money(available, i18n.language) })}
        </Text>
      ) : null}
      {walletOnly ? (
        <Text style={moneyTextStyle(i18n.language)} size="lg" weight="bold">
          {t(visit ? "onlineLesson.walletCoversTotalVisit" : "onlineLesson.walletCoversTotal")}
        </Text>
      ) : null}
      {error ? <Text tone="danger">{error}</Text> : null}
      <Button
        label={
          walletOnly
            ? t("onlineLesson.confirmWalletPay")
            : t("onlineLesson.payAmount", { amount: money(cardDue, i18n.language) })
        }
        loading={busy}
        onPress={() => void payOnce()}
      />
    </View>
  );
}
