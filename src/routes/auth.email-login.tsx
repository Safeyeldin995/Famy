import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PhoneFrame, PrimaryButton } from "@/components/famio/ui";
import {
  OnlinePasswordField,
  OnlineTextField,
} from "@/components/online/OnlineWebAuthParts";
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

  return (
    <PhoneFrame bg="bg-white">
      <div className="flex flex-1 flex-col px-6 py-8">
        <h1 className="text-pro-24 font-extrabold">{t("auth.email.signInTitle")}</h1>
        <p className="mt-2 text-pro-14 text-muted-foreground">{t("auth.email.signInLead")}</p>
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
          {errorMsg ? (
            <p className="text-pro-13 font-bold text-destructive">{errorMsg}</p>
          ) : null}
          <PrimaryButton type="submit" disabled={!valid || loading} className="h-14 w-full">
            {loading ? t("common.signingIn") : t("auth.signIn")}
          </PrimaryButton>
        </form>
        <Link
          to="/auth/email-forgot"
          className="focus-ring mt-4 inline-flex min-h-11 items-center text-pro-13 font-extrabold text-brand"
        >
          {t("auth.forgot")}
        </Link>
        <div className="mt-8">
          <CustomerOAuthButtons disabled={loading} />
        </div>
        <Link
          to="/auth/signup"
          className="focus-ring mt-6 text-center text-pro-13 font-extrabold text-brand"
        >
          {t("auth.email.needAccount")}
        </Link>
        <Link
          to="/login"
          className="focus-ring mt-4 text-center text-pro-13 font-bold text-muted-foreground"
        >
          {t("auth.email.backToPhone")}
        </Link>
      </div>
    </PhoneFrame>
  );
}