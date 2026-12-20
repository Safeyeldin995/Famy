import { passwordRuleErrorKey } from "@/lib/auth/passwordRule";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { PrimaryButton } from "@/components/famio/ui";
import { AuthHeading, AuthLayout } from "@/components/auth/AuthLayout";
import { OnlinePasswordField } from "@/components/online/OnlineWebAuthParts";
import { supabase } from "@/integrations/supabase/client";
import {
  customerEmailAuthErrorKey,
  EMAIL_PASSWORD_MIN_LENGTH,
  isPasswordValid,
} from "@/lib/auth/customerEmailAuth";
import { emailAuthErrorCode } from "@/lib/auth/emailAuthCore";
import { webEmailAuthEnabledFromEnv } from "@/lib/auth/emailAuthFlags";

export const Route = createFileRoute("/auth/reset-password")({
  component: CustomerResetPasswordRoute,
});

function CustomerResetPasswordRoute() {
  const enabled = webEmailAuthEnabledFromEnv();
  const nav = useNavigate();
  useEffect(() => {
    if (!enabled) nav({ to: "/login", replace: true });
  }, [enabled, nav]);
  if (!enabled) return null;
  return <CustomerResetPassword />;
}

function CustomerResetPassword() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "invalid">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) setState(data.session ? "ready" : "invalid");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const valid = isPasswordValid(password) && confirm === password;

  const submit = async () => {
    if (!valid || saving) return;
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      toast.error(t(customerEmailAuthErrorKey(emailAuthErrorCode(error))));
      return;
    }
    toast.success(t("auth.email.passwordUpdated"));
    nav({ to: "/home", replace: true });
  };

  if (state === "checking") {
    return (
      <AuthLayout>
        <div className="grid place-items-center py-10">
          <Loader2 className="h-7 w-7 animate-spin text-brand" aria-hidden />
        </div>
      </AuthLayout>
    );
  }

  if (state === "invalid") {
    return (
      <AuthLayout>
        <div className="flex flex-col gap-4">
          <AuthHeading
            title={t("auth.email.resetInvalidTitle")}
            subtitle={t("auth.email.resetInvalidBody")}
          />
          <Link
            to="/auth/email-forgot"
            className="focus-ring inline-flex min-h-11 items-center self-start text-pro-14 font-extrabold text-[var(--site-pink)]"
          >
            {t("auth.email.sendResetLink")}
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="flex flex-col">
        <AuthHeading title={t("auth.email.resetTitle")} subtitle={t("auth.email.resetLead")} />
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <OnlinePasswordField
            id="customer-reset-password"
            label={t("auth.email.newPassword")}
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
          <OnlinePasswordField
            id="customer-reset-password-confirm"
            label={t("auth.email.confirmPassword")}
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
          />
          <PrimaryButton
            type="submit"
            disabled={!valid || saving}
            className="h-14 w-full rounded-full shadow-none"
          >
            {saving ? t("common.saving") : t("auth.email.savePassword")}
          </PrimaryButton>
        </form>
      </div>
    </AuthLayout>
  );
}
