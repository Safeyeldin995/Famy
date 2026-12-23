import { readWithRetry } from "@/lib/query/readPolicy";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { PrimaryButton } from "@/components/famio/ui";
import { AuthHeading, AuthLayout } from "@/components/auth/AuthLayout";
import { ContactPhoneVerify } from "@/components/auth/ContactPhoneVerify";
import { SignupGenderChoice } from "@/components/auth/SignupGenderChoice";
import { normalizeAvatarStyle, type AvatarStyle } from "@/lib/avatar/avatarStyle";
import { AuthGate } from "@/components/famio/AuthGate";
import { supabase } from "@/integrations/supabase/client";
import { isVerifiedContactPhone } from "@/lib/auth/oauthProfileCompletion";
import { toast } from "sonner";

export const Route = createFileRoute("/auth/phone")({
  component: AuthPhoneRoute,
});

function AuthPhoneRoute() {
  return (
    <AuthGate>
      <AuthPhoneSetup />
    </AuthGate>
  );
}

/**
 * After Apple, Google, Facebook or email sign-up: name plus OTP-verified Egyptian mobile
 * before the customer app is usable (design 2b).
 */
function AuthPhoneSetup() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [existingName, setExistingName] = useState("");
  const [existingPhone, setExistingPhone] = useState("");
  // «النوع» is asked once, while the account has none (sign-up by Google, Apple or Facebook).
  const [savedGender, setSavedGender] = useState<AvatarStyle | null>(null);
  const [gender, setGender] = useState<AvatarStyle | null>(null);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [booting, setBooting] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        nav({ to: "/login", replace: true });
        return;
      }
      const { data: profile } = await readWithRetry(() =>
        supabase
          .from("profiles")
          .select("phone, full_name, phone_verified, avatar_style")
          .eq("id", user.id)
          .maybeSingle(),
      );
      if (cancelled) return;
      const fullName = profile?.full_name?.trim() ?? "";
      const verified = isVerifiedContactPhone({
        profilePhone: profile?.phone,
        profilePhoneVerified: profile?.phone_verified,
      });
      if (verified && fullName) {
        nav({ to: "/home", replace: true });
        return;
      }
      setName(fullName);
      setExistingName(fullName);
      setSavedGender(normalizeAvatarStyle(profile?.avatar_style));
      setExistingPhone(profile?.phone?.trim() ?? "");
      setPhoneVerified(verified);
      setBooting(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [nav]);

  const nameValid = name.trim().length > 1;
  const needsGender = savedGender === null;
  const formValid = nameValid && (!needsGender || gender !== null);

  const saveName = useCallback(async (): Promise<boolean> => {
    if (!formValid) return false;
    const update: { full_name?: string; avatar_style?: AvatarStyle } = {};
    if (name.trim() !== existingName) update.full_name = name.trim();
    if (needsGender && gender) update.avatar_style = gender;
    if (Object.keys(update).length === 0) return true;
    setSaving(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      nav({ to: "/login", replace: true });
      return false;
    }
    const { error } = await supabase.from("profiles").update(update).eq("id", user.id);
    setSaving(false);
    if (error) {
      toast.error(t("common.tryAgain"));
      return false;
    }
    setExistingName(name.trim());
    if (update.avatar_style) setSavedGender(update.avatar_style);
    return true;
  }, [existingName, formValid, gender, name, needsGender, nav, t]);

  const goHome = useCallback(() => {
    nav({ to: "/home", replace: true });
  }, [nav]);

  if (booting) {
    return (
      <AuthLayout>
        <div className="grid place-items-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-brand-text" aria-hidden />
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="space-y-5">
        <AuthHeading
          titleTestId="auth-phone-setup-title"
          title={phoneVerified ? t("setup.title") : t("auth.addPhoneTitle")}
          subtitle={phoneVerified ? t("auth.signUpSubtitle") : t("auth.addPhoneBody")}
        />
        <div>
          <label className="block text-pro-13 font-bold text-muted-foreground">
            {t("setup.name")}
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            placeholder={t("setup.namePlaceholder")}
            className="mt-2 h-14 w-full rounded-2xl border border-[var(--site-line)] bg-[var(--site-soft)] px-4 text-[16px] font-semibold outline-none focus:border-[var(--site-pink)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--site-pink)_15%,transparent)]"
          />
          {needsGender && (
            <SignupGenderChoice
              className="mt-4"
              value={gender}
              onChange={setGender}
              disabled={saving}
            />
          )}
        </div>
        {phoneVerified ? (
          <PrimaryButton
            type="button"
            disabled={!formValid || saving}
            className="h-14 w-full rounded-full shadow-none"
            onClick={() => void saveName().then((ok) => (ok ? goHome() : undefined))}
          >
            {saving ? t("common.saving") : t("common.continue")}
          </PrimaryButton>
        ) : (
          <ContactPhoneVerify
            initialPhone={existingPhone}
            canStart={formValid && !saving}
            beforeSend={saveName}
            onVerified={goHome}
          />
        )}
      </div>
    </AuthLayout>
  );
}
