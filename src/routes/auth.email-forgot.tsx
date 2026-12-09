import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PhoneFrame, PrimaryButton } from "@/components/famio/ui";
import { OnlineTextField } from "@/components/online/OnlineWebAuthParts";
import { webEmailAuthEnabledFromEnv } from "@/lib/auth/emailAuthFlags";
import {
  customerEmailAuthErrorKey,
  isValidEmail,
  sendCustomerPasswordResetEmail,
} from "@/lib/auth/customerEmailAuth";

export const Route = createFileRoute("/auth/email-forgot")({
  component: CustomerEmailForgotRoute,
});

function CustomerEmailForgotRoute() {
  const enabled = webEmailAuthEnabledFromEnv();
  const nav = useNavigate();
  useEffect(() => {
    if (!enabled) nav({ to: "/login", replace: true });
  }, [enabled, nav]);
  if (!enabled) return null;
  return <CustomerEmailForgot />;
}

function CustomerEmailForgot() {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const valid = isValidEmail(email);

  const submit = async () => {
    if (!valid || loading) return;
    setLoading(true);
    const res = await sendCustomerPasswordResetEmail(email);
    setLoading(false);
    if (!res.ok) {
      toast.error(t(customerEmailAuthErrorKey(res.error)));
      return;
    }
    setSent(true);
  };

  return (
    <PhoneFrame bg="bg-white">
      <div className="flex flex-1 flex-col px-6 py-8">
        <h1 className="text-pro-24 font-extrabold">{t("auth.email.forgotTitle")}</h1>
        <p
          className="mt-2 text-pro-14 text-muted-foreground"
          data-testid={sent ? "auth-email-forgot-sent" : undefined}
        >
          {sent ? t("auth.email.forgotSent") : t("auth.email.forgotLead")}
        </p>
        {!sent ? (
          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <OnlineTextField
              id="customer-forgot-email"
              label={t("auth.email.fieldLabel")}
              value={email}
              onChange={setEmail}
              type="email"
              autoComplete="email"
              ltr
            />
            <PrimaryButton type="submit" disabled={!valid || loading} className="h-14 w-full">
              {loading ? t("common.sending") : t("auth.email.sendResetLink")}
            </PrimaryButton>
          </form>
        ) : null}
        <Link
          to="/auth/email-login"
          className="focus-ring mt-6 text-pro-13 font-extrabold text-brand"
        >
          {t("auth.email.backToSignIn")}
        </Link>
      </div>
    </PhoneFrame>
  );
}