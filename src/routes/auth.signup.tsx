import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { resolvePostOAuthNavigationTarget } from "@/lib/auth/oauth";
import { resolveRoleLandingForCurrentUser } from "@/lib/auth/landing";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "@/lib/store";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { MailCheck } from "lucide-react";
import { PhoneFrame, PrimaryButton } from "@/components/famio/ui";
import { OnlinePasswordField, OnlineTextField } from "@/components/online/OnlineWebAuthParts";
import { CustomerOAuthButtons } from "@/components/auth/CustomerOAuthButtons";
import { SignupGenderChoice } from "@/components/auth/SignupGenderChoice";
import type { AvatarStyle } from "@/lib/avatar/avatarStyle";
import { webEmailAuthEnabledFromEnv } from "@/lib/auth/emailAuthFlags";
import {
  customerEmailAuthErrorKey,
  EMAIL_PASSWORD_MIN_LENGTH,
  isValidEmail,
  resendCustomerSignupConfirmation,
  signUpCustomerWithEmail,
} from "@/lib/auth/customerEmailAuth";

export const Route = createFileRoute("/auth/signup")({
  component: CustomerEmailSignupRoute,
});

function CustomerEmailSignupRoute() {
  const enabled = webEmailAuthEnabledFromEnv();
  const nav = useNavigate();
  useEffect(() => {
    if (!enabled) nav({ to: "/login", replace: true });
  }, [enabled, nav]);
  if (!enabled) return null;
  return <CustomerEmailSignup />;
}

function CustomerEmailSignup() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { setAuthed, setProfile } = useApp();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [gender, setGender] = useState<AvatarStyle | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const valid =
    fullName.trim().length > 1 &&
    gender !== null &&
    isValidEmail(email) &&
    password.length >= EMAIL_PASSWORD_MIN_LENGTH;

  const submit = async () => {
    if (!valid || loading || !gender) return;
    setErrorMsg(null);
    setLoading(true);
    const res = await signUpCustomerWithEmail({ email, password, fullName, avatarStyle: gender });
    setLoading(false);
    if (!res.ok) {
      const m = t(customerEmailAuthErrorKey(res.error));
      setErrorMsg(m);
      toast.error(m, { duration: 8000 });
      return;
    }
    if (res.needsConfirmation) {
      setSentTo(email.trim().toLowerCase());
      return;
    }
    const { data: sessionRes } = await supabase.auth.getSession();
    const userId = sessionRes.session?.user.id;
    if (!userId) return;
    const { data: profile } = await supabase
      .from("profiles")
      .select("phone, full_name, phone_verified, email")
      .eq("id", userId)
      .maybeSingle();
    const landing = await resolveRoleLandingForCurrentUser();
    const target = resolvePostOAuthNavigationTarget({
      profilePhone: profile?.phone,
      profileFullName: profile?.full_name,
      profilePhoneVerified: profile?.phone_verified,
      contactEmail: profile?.email ?? sessionRes.session?.user.email,
      landingPath: landing?.landing ?? "/home",
    });
    setProfile({ phone: profile?.phone ?? "" });
    setAuthed(true);
    nav({ to: target, replace: true });
  };

  if (sentTo) {
    return (
      <PhoneFrame bg="bg-white">
        <div className="flex flex-1 flex-col gap-4 px-6 py-8">
          <MailCheck className="h-10 w-10 text-brand" aria-hidden />
          <h1 className="text-pro-24 font-extrabold">{t("auth.email.checkEmailTitle")}</h1>
          <p className="text-pro-14 text-muted-foreground">
            {t("auth.email.checkEmailBody")}{" "}
            <span dir="ltr" className="font-bold text-foreground">
              {sentTo}
            </span>
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={async () => {
              setLoading(true);
              const res = await resendCustomerSignupConfirmation(sentTo);
              setLoading(false);
              if (res.ok) toast.success(t("auth.email.confirmationResent"));
              else toast.error(t(customerEmailAuthErrorKey(res.error)));
            }}
            className="focus-ring text-pro-14 font-extrabold text-brand"
          >
            {t("auth.email.resendConfirmation")}
          </button>
          <Link to="/auth/email-login" className="text-pro-14 font-bold text-muted-foreground">
            {t("auth.email.backToSignIn")}
          </Link>
        </div>
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame bg="bg-white">
      <div className="flex flex-1 flex-col px-6 py-8">
        <h1 className="text-pro-24 font-extrabold" data-testid="auth-email-signup-title">
          {t("auth.email.signUpTitle")}
        </h1>
        <p className="mt-2 text-pro-14 text-muted-foreground">{t("auth.email.signUpLead")}</p>
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <OnlineTextField
            id="customer-signup-name"
            label={t("setup.name")}
            value={fullName}
            onChange={setFullName}
            autoComplete="name"
          />
          <SignupGenderChoice value={gender} onChange={setGender} disabled={loading} />
          <OnlineTextField
            id="customer-signup-email"
            label={t("auth.email.fieldLabel")}
            value={email}
            onChange={setEmail}
            type="email"
            autoComplete="email"
            ltr
          />
          <OnlinePasswordField
            id="customer-signup-password"
            label={t("auth.password")}
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            hint={t("auth.email.passwordRule", { min: EMAIL_PASSWORD_MIN_LENGTH })}
          />
          {errorMsg ? (
            <p className="text-pro-13 font-bold text-destructive">{errorMsg}</p>
          ) : null}
          <PrimaryButton type="submit" disabled={!valid || loading} className="h-14 w-full">
            {loading ? t("common.sending") : t("auth.signUp")}
          </PrimaryButton>
        </form>
        <div className="mt-8">
          <CustomerOAuthButtons disabled={loading} />
        </div>
        <Link to="/login" className="focus-ring mt-6 text-center text-pro-13 font-bold text-muted-foreground">
          {t("auth.email.backToPhone")}
        </Link>
      </div>
    </PhoneFrame>
  );
}