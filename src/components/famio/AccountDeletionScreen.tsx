import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { AppShell, PrimaryButton, SecondaryButton } from "@/components/famio/ui";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { useApp } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchAccountDeletionCheck,
  requestAccountDeletion,
} from "@/lib/account/deleteAccountActions";
import type { AccountDeletionCheck } from "@/lib/account/accountDeletion.types";
import { currentLang } from "@/lib/i18n";
import { formatEGP } from "@/lib/format";

/** Reasons with their own message below; any other one gets the general message. */
const REASONS_WITH_OWN_TEXT = [
  "active_bookings",
  "funds_owed_to_user",
  "unpaid_balance",
  "admin",
  "not_authenticated",
];

export function AccountDeletionScreen({
  backTo,
  supportTo = "/help",
}: {
  backTo: string;
  supportTo?: string;
}) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { reset } = useApp();
  const [check, setCheck] = useState<AccountDeletionCheck | null>(null);
  const [loadingCheck, setLoadingCheck] = useState(true);
  const [confirmText, setConfirmText] = useState("");
  const [walletForfeitConfirmed, setWalletForfeitConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const walletForfeitAmount =
    check?.ok && check.wallet_forfeit_amount != null ? Number(check.wallet_forfeit_amount) : 0;
  const needsWalletForfeitConfirm = walletForfeitAmount > 0.005;

  const confirmWord = t("accountDeletion.confirmWord");
  const confirmMatches = useMemo(
    () => confirmText.trim() === confirmWord,
    [confirmText, confirmWord],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoadingCheck(true);
      try {
        const result = await fetchAccountDeletionCheck();
        if (!cancelled) setCheck(result);
      } catch {
        if (!cancelled) setCheck({ ok: false, reason: "not_authenticated" });
      } finally {
        if (!cancelled) setLoadingCheck(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const blockedReason = !check?.ok ? check?.reason : undefined;

  const handleDelete = async () => {
    if (!confirmMatches || !check?.ok) return;
    if (needsWalletForfeitConfirm && !walletForfeitConfirmed) return;
    setBusy(true);
    setErrorKey(null);
    const result = await requestAccountDeletion({
      confirmWalletForfeit: needsWalletForfeitConfirm && walletForfeitConfirmed,
    });
    if (!result.ok) {
      setErrorKey(`accountDeletion.errors.${result.error}`);
      setBusy(false);
      return;
    }
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    reset();
    nav({ to: "/", replace: true });
  };

  return (
    <AppShell>
      <CustomerPageHeader title={t("accountDeletion.title")} backTo={backTo} />
      <div className="space-y-6 px-5 pb-8 pt-4">
        <p className="text-pro-14 font-medium text-muted-foreground">
          {t("accountDeletion.intro")}
        </p>

        <section className="rounded-2xl border border-border/60 bg-white p-4">
          <h2 className="text-pro-14 font-extrabold text-foreground">
            {t("accountDeletion.deletedTitle")}
          </h2>
          <ul className="mt-2 list-disc space-y-1 ps-5 text-pro-13 font-medium text-muted-foreground">
            {(() => {
              const raw = t("accountDeletion.deletedItems", { returnObjects: true });
              return Array.isArray(raw) ? (raw as string[]) : [];
            })().map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-border/60 bg-white p-4">
          <h2 className="text-pro-14 font-extrabold text-foreground">
            {t("accountDeletion.keptTitle")}
          </h2>
          <p className="mt-2 text-pro-13 font-medium text-muted-foreground">
            {t("accountDeletion.keptBody")}
          </p>
        </section>

        {loadingCheck ? (
          <p className="text-pro-13 font-semibold text-muted-foreground">
            {t("accountDeletion.checking")}
          </p>
        ) : null}

        {!loadingCheck && blockedReason === "active_bookings" ? (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-pro-13 font-semibold text-destructive"
          >
            {t("accountDeletion.blockedActiveBookings")}
          </p>
        ) : null}

        {!loadingCheck && blockedReason === "funds_owed_to_user" ? (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-pro-13 font-semibold text-destructive"
          >
            {t("accountDeletion.blockedFundsOwed")}
          </p>
        ) : null}

        {!loadingCheck && blockedReason === "unpaid_balance" ? (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-pro-13 font-semibold text-destructive"
          >
            {t("accountDeletion.blockedUnpaid")}
          </p>
        ) : null}

        {!loadingCheck && blockedReason && !REASONS_WITH_OWN_TEXT.includes(blockedReason) ? (
          <>
            <p
              role="alert"
              className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-pro-13 font-semibold text-destructive"
            >
              {t(
                blockedReason === "under_review"
                  ? "accountDeletion.blockedUnderReview"
                  : "accountDeletion.blockedOther",
              )}
            </p>
            <SecondaryButton onClick={() => nav({ to: supportTo })}>
              {t("bookingUx.contactSupport")}
            </SecondaryButton>
          </>
        ) : null}

        {!loadingCheck && blockedReason === "admin" ? (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-pro-13 font-semibold text-destructive"
          >
            {t("accountDeletion.blockedAdmin")}
          </p>
        ) : null}

        {!loadingCheck && blockedReason === "not_authenticated" ? (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-pro-13 font-semibold text-destructive"
          >
            {t("accountDeletion.errors.unauthorized")}
          </p>
        ) : null}

        {!loadingCheck && check?.ok && needsWalletForfeitConfirm ? (
          <div
            role="alert"
            className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4"
          >
            <p className="text-pro-13 font-semibold text-foreground">
              {t("accountDeletion.walletForfeitWarning", {
                amount: formatEGP(walletForfeitAmount, undefined, currentLang()),
              })}
            </p>
            <label className="flex cursor-pointer items-start gap-3 text-pro-13 font-medium text-foreground">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0"
                checked={walletForfeitConfirmed}
                onChange={(e) => setWalletForfeitConfirmed(e.target.checked)}
              />
              <span>{t("accountDeletion.walletForfeitConfirm")}</span>
            </label>
          </div>
        ) : null}

        {!loadingCheck && check?.ok ? (
          <div className="space-y-3">
            <label className="block text-pro-13 font-bold text-foreground" htmlFor="delete-confirm">
              {t("accountDeletion.typeConfirm", { word: confirmWord })}
            </label>
            <input
              id="delete-confirm"
              dir={currentLang() === "ar" ? "rtl" : "ltr"}
              className="focus-ring w-full rounded-2xl border border-border/70 bg-white px-4 py-3 text-pro-14 font-semibold"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
              aria-describedby="delete-confirm-hint"
            />
            <p id="delete-confirm-hint" className="text-pro-12 font-medium text-muted-foreground">
              {t("accountDeletion.confirmHint")}
            </p>
          </div>
        ) : null}

        {errorKey ? (
          <p role="alert" className="text-pro-13 font-semibold text-destructive">
            {t([errorKey, "accountDeletion.errors.deletion_blocked"])}
          </p>
        ) : null}

        <div className="flex flex-col gap-3 pt-2">
          <PrimaryButton
            className="!bg-destructive hover:!bg-destructive/90"
            disabled={
              !check?.ok ||
              !confirmMatches ||
              busy ||
              (needsWalletForfeitConfirm && !walletForfeitConfirmed)
            }
            onClick={() => void handleDelete()}
          >
            {busy ? t("accountDeletion.deleting") : t("accountDeletion.deleteButton")}
          </PrimaryButton>
          <SecondaryButton onClick={() => nav({ to: backTo })} disabled={busy}>
            {t("common.cancel")}
          </SecondaryButton>
        </div>
      </div>
    </AppShell>
  );
}
