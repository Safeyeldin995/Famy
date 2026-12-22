import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PrimaryButton } from "@/components/famio/ui";
import { supabase } from "@/integrations/supabase/client";

/**
 * Shown instead of a permission error when an account that cannot book (admin,
 * or an account with no customer role) opens a booking screen. The marketplace
 * search is for customers only (42501 'Customer identity required').
 */
export function CustomerOnlyBookingNotice() {
  const { t } = useTranslation();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <div
      className="space-y-3 rounded-2xl border border-brand/20 bg-brand/5 p-4"
      role="status"
      data-testid="customer-only-booking"
    >
      <p className="text-pro-16 font-bold text-foreground">{t("customerOnlyBooking.title")}</p>
      <p className="text-pro-14 leading-relaxed text-muted-foreground">
        {t("customerOnlyBooking.body")}
      </p>
      <PrimaryButton
        type="button"
        className="h-11 px-6"
        disabled={signingOut}
        onClick={() => {
          setSigningOut(true);
          void supabase.auth.signOut().finally(() => setSigningOut(false));
        }}
      >
        {t("customerOnlyBooking.signOut")}
      </PrimaryButton>
    </div>
  );
}
