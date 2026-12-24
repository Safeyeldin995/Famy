import { readWithRetry } from "@/lib/query/readPolicy";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PrimaryButton } from "@/components/famio/ui";
import { AccountTermsNote } from "@/components/auth/AccountTermsNote";
import { AuthHeading, AuthLayout } from "@/components/auth/AuthLayout";
import { OnlinePasswordField, OnlineTextField } from "@/components/online/OnlineWebAuthParts";
import { CustomerOAuthButtons } from "@/components/auth/CustomerOAuthButtons";
import { webEmailAuthEnabledFromEnv } from "@/lib/auth/emailAuthFlags";
import {
  customerEmailAuthErrorKey,
  EMAIL_PASSWORD_MIN_LENGTH,
  isValidEmail,
  signInCustomerWithEmail,
} from "@/lib/auth/customerEmailAuth";
import { resolveRoleLandingForCurrentUser } from "@/lib/auth/landing";
import { resolvePostOAuthNavigationTarget } from "@/lib/auth/oauth";
import { useApp } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth/email-login")({
  component: CustomerEmailLoginRoute,
});

function CustomerEmailLoginRoute() {
  const enabled = webEmailAuthEnabledFromEnv();
  const nav = useNavigate();
  useEffect(() => {
    if (!enabled) nav({ to: "/login", replace: true });
  }, [enabled, nav]);
  if (!enabled) return null;
  return <CustomerEmailLogin />;
}

function CustomerEmailLogin() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { setAuthed, setProfile } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const valid = isValidEmail(email) && password.length >= 1;

  const submit = async () => {
    if (!valid || loading) return;
    setLoading(true);
    setErrorMsg(null);
    const res = await signInCustomerWithEmail(email, password);
    setLoading(false);
    if (!res.ok) {
      const m = t(customerEmailAuthErrorKey(res.error));
      setErrorMsg(m);
      toast.error(m);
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

  return (
    <AuthLayout>
      <div className="flex flex-col">
        <AuthHeading title={t("auth.email.signInTitle")} subtitle={t("auth.email.signInLead")} />
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <OnlineTextField
            id="customer-email-login"
            label={t("auth.email.fieldLabel")}
            value={email}
            onChange={setEmail}
            type="email"
            autoComplete="email"
            ltr
          />
          <OnlinePasswordField
            id="customer-email-login-password"
            label={t("auth.password")}
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
          {errorMsg ? <p className="text-pro-13 font-bold text-destructive">{errorMsg}</p> : null}
          <PrimaryButton
            type="submit"
            disabled={!valid || loading}
            className="h-14 w-full rounded-full shadow-none"
          >
            {loading ? t("common.signingIn") : t("auth.signIn")}
          </PrimaryButton>
        </form>
        <Link
          to="/auth/email-forgot"
          className="focus-ring mt-2 inline-flex min-h-11 items-center self-start text-pro-13 font-extrabold text-brand-text"
        >
          {t("auth.forgot")}
        </Link>
        <div className="mt-6 space-y-5">
          <div className="flex items-center gap-3 text-pro-12 font-semibold text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            {t("oauth.or")}
            <span className="h-px flex-1 bg-border" />
          </div>
          <CustomerOAuthButtons disabled={loading} />
          <AccountTermsNote />
        </div>
        <Link
          to="/auth/signup"
          className="focus-ring mt-6 inline-flex min-h-11 items-center justify-center rounded-2xl bg-[var(--site-soft)] px-4 text-center text-pro-13 font-extrabold text-brand-text ring-1 ring-[var(--site-line)]"
        >
          {t("auth.email.needAccount")}
        </Link>
        <Link
          to="/login"
          className="focus-ring mt-2 inline-flex min-h-11 items-center justify-center text-center text-pro-13 font-bold text-muted-foreground"
        >
          {t("auth.email.backToPhone")}
        </Link>
      </div>
    </AuthLayout>
  );
}
