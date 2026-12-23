import { readWithRetry } from "@/lib/query/readPolicy";
import { passwordRuleErrorKey } from "@/lib/auth/passwordRule";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { resolvePostOAuthNavigationTarget } from "@/lib/auth/oauth";
import { resolveRoleLandingForCurrentUser } from "@/lib/auth/landing";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "@/lib/store";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { MailCheck } from "lucide-react";
import { PrimaryButton } from "@/components/famio/ui";
import { AuthHeading, AuthLayout } from "@/components/auth/AuthLayout";
import { OnlinePasswordField, OnlineTextField } from "@/components/online/OnlineWebAuthParts";
import { CustomerOAuthButtons } from "@/components/auth/CustomerOAuthButtons";
import { SignupGenderChoice } from "@/components/auth/SignupGenderChoice";
import type { AvatarStyle } from "@/lib/avatar/avatarStyle";
import { webEmailAuthEnabledFromEnv } from "@/lib/auth/emailAuthFlags";
import {
  customerEmailAuthErrorKey,
  EMAIL_PASSWORD_MIN_LENGTH,
  isPasswordValid,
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
    isPasswordValid(password);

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
    const { data: profile } = await readWithRetry(() =>
      supabase
      .from("profiles")
      .select("phone, full_name, phone_verified, email")
      .eq("id", userId)
      .maybeSingle(),
    );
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
      <AuthLayout>
        <div className="flex flex-col gap-4">
          <AuthHeading
            icon={<MailCheck className="h-7 w-7" aria-hidden />}
            title={t("auth.email.checkEmailTitle")}
            subtitle={
              <>
                {t("auth.email.checkEmailBody")}{" "}
                <span dir="ltr" className="font-bold text-foreground">
                  {sentTo}
                </span>
              </>
            }
          />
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
            className="focus-ring min-h-11 self-start text-pro-14 font-extrabold text-brand-text"
          >
            {t("auth.email.resendConfirmation")}
          </button>
          <Link
            to="/auth/email-login"
            className="focus-ring inline-flex min-h-11 items-center text-pro-14 font-bold text-muted-foreground"
          >
            {t("auth.email.backToSignIn")}
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="flex flex-col">
        <AuthHeading
          titleTestId="auth-email-signup-title"
          title={t("auth.email.signUpTitle")}
          subtitle={t("auth.email.signUpLead")}
        />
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
          {passwordRuleErrorKey(password) ? (
            <p role="alert" className="text-pro-13 font-bold text-destructive">
              {t(passwordRuleErrorKey(password) as string)}
            </p>
          ) : null}
          {errorMsg ? <p className="text-pro-13 font-bold text-destructive">{errorMsg}</p> : null}
          <p className="text-pro-12 leading-6 text-muted-foreground">
            {t("auth.terms")}{" "}
            <Link
              to="/terms"
              className="font-bold text-foreground underline underline-offset-4"
            >
              {t("auth.termsLink")}
            </Link>{" "}
            {t("auth.and")}{" "}
            <Link
              to="/privacy"
              className="font-bold text-foreground underline underline-offset-4"
            >
              {t("auth.privacyLink")}
            </Link>
          </p>
          <PrimaryButton
            type="submit"
            disabled={!valid || loading}
            className="h-14 w-full rounded-full shadow-none"
          >
            {loading ? t("common.sending") : t("auth.signUp")}
          </PrimaryButton>
        </form>
        <div className="mt-6 space-y-5">
          <div className="flex items-center gap-3 text-pro-12 font-semibold text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            {t("oauth.or")}
            <span className="h-px flex-1 bg-border" />
          </div>
          <CustomerOAuthButtons disabled={loading} />
        </div>
        <Link
          to="/login"
          className="focus-ring mt-4 inline-flex min-h-11 items-center justify-center text-center text-pro-13 font-bold text-muted-foreground"
        >
          {t("auth.email.backToPhone")}
        </Link>
      </div>
    </AuthLayout>
  );
}
