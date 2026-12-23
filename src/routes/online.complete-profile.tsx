import { readFailed } from "@/lib/query/readPolicy";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { PrimaryButton } from "@/components/famio/ui";
import { ContactPhoneVerify } from "@/components/auth/ContactPhoneVerify";
import { SignupGenderChoice } from "@/components/auth/SignupGenderChoice";
import { normalizeAvatarStyle, type AvatarStyle } from "@/lib/avatar/avatarStyle";
import { OnlineAuthCard, OnlineTextField } from "@/components/online/OnlineWebAuthParts";
import { QueryError } from "@/components/famio/QueryError";
import { useAuth } from "@/lib/auth/useAuth";
import { useMyProfile, useUpdateProfile } from "@/lib/db/queries";
import { safeOnlineWebReturnTo } from "@/lib/web/onlineWebSession";
import { ONLINE_WEB_ROUTE_IDS } from "@/lib/web/onlineWebSurface";

export const Route = createFileRoute("/online/complete-profile")({
  validateSearch: (search: Record<string, unknown> = {}): { returnTo?: string } => ({
    returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
  }),
  component: OnlineCompleteProfileRoute,
});

function OnlineCompleteProfileRoute() {
  const { returnTo } = Route.useSearch();
  const target = safeOnlineWebReturnTo(returnTo, ONLINE_WEB_ROUTE_IDS.tutors);
  const nav = useNavigate();
  const { isAuthenticated, loading, signOut } = useAuth();
  // Set while leaving this account for the one that owns the typed number.
  const switchingAccount = useRef(false);

  useEffect(() => {
    if (loading || isAuthenticated || switchingAccount.current) return;
    nav({ to: ONLINE_WEB_ROUTE_IDS.login, search: { returnTo: target }, replace: true });
  }, [loading, isAuthenticated, target, nav]);

  const signInWithPhone = async (phone: string) => {
    switchingAccount.current = true;
    await signOut();
    nav({ to: ONLINE_WEB_ROUTE_IDS.login, search: { returnTo: target, phone }, replace: true });
  };

  if (loading || !isAuthenticated) return null;
  return <OnlineCompleteProfile returnTo={target} onSignInWithPhone={signInWithPhone} />;
}

/**
 * Students who signed up with email or Google add their name and confirm a
 * mobile number by SMS code before booking (tutors call the student, and
 * bookings need a verified phone).
 */
function OnlineCompleteProfile({
  returnTo,
  onSignInWithPhone,
}: {
  returnTo: string;
  onSignInWithPhone: (nationalDigits: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const profileQ = useMyProfile();
  const updateProfile = useUpdateProfile();
  const [fullName, setFullName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [gender, setGender] = useState<AvatarStyle | null>(null);

  const existingName = profileQ.data?.full_name?.trim() ?? "";
  const existingPhone = profileQ.data?.phone?.trim() ?? "";
  const phoneVerified = !!existingPhone && profileQ.data?.phone_verified !== false;
  // «النوع» is asked once, while the account has none (sign-up with Google).
  const needsGender = normalizeAvatarStyle(profileQ.data?.avatar_style) === null;

  useEffect(() => {
    if (existingName) setFullName((v) => v || existingName);
  }, [existingName]);

  useEffect(() => {
    if (profileQ.data && existingName && phoneVerified) nav({ href: returnTo, replace: true });
  }, [profileQ.data, existingName, phoneVerified, returnTo, nav]);

  if (profileQ.isLoading) {
    return (
      <OnlineAuthCard>
        <div className="grid place-items-center py-6">
          <Loader2 className="h-6 w-6 animate-spin text-brand-text" aria-hidden />
        </div>
      </OnlineAuthCard>
    );
  }
  if (readFailed(profileQ)) {
    return (
      <OnlineAuthCard>
        <QueryError onRetry={() => profileQ.refetch()} />
      </OnlineAuthCard>
    );
  }

  const nameValid = fullName.trim().length > 1;
  const formValid = nameValid && (!needsGender || gender !== null);

  const saveName = async (): Promise<boolean> => {
    if (!formValid) return false;
    const newGender = needsGender && gender ? gender : undefined;
    if (fullName.trim() === existingName && !newGender) return true;
    setSavingName(true);
    try {
      await updateProfile.mutateAsync({ full_name: fullName.trim(), avatar_style: newGender });
      return true;
    } catch {
      toast.error(t("common.somethingWentWrong"));
      return false;
    } finally {
      setSavingName(false);
    }
  };

  const finish = async () => {
    await profileQ.refetch();
    nav({ href: returnTo, replace: true });
  };

  return (
    <OnlineAuthCard>
      <div>
        <h1 className="text-pro-24 font-extrabold text-balance">
          {t("onlineWeb.auth.completeTitle")}
        </h1>
        <p className="mt-2 text-pro-14 text-muted-foreground">{t("onlineWeb.auth.completeLead")}</p>
      </div>
      <div className="space-y-4">
        <OnlineTextField
          id="online-complete-name"
          label={t("onlineWeb.auth.fullName")}
          value={fullName}
          onChange={setFullName}
          autoComplete="name"
          placeholder={t("onlineWeb.auth.fullNameHint")}
        />
        {needsGender && (
          <SignupGenderChoice value={gender} onChange={setGender} disabled={savingName} />
        )}
        {phoneVerified ? (
          <PrimaryButton
            type="button"
            disabled={!formValid || savingName}
            className="h-12 w-full"
            onClick={() => void saveName().then((ok) => (ok ? finish() : undefined))}
          >
            {savingName ? t("common.saving") : t("onlineWeb.auth.completeCta")}
          </PrimaryButton>
        ) : (
          <ContactPhoneVerify
            initialPhone={existingPhone}
            canStart={formValid && !savingName}
            beforeSend={saveName}
            onVerified={finish}
            onSignInWithPhone={onSignInWithPhone}
          />
        )}
      </div>
    </OnlineAuthCard>
  );
}
