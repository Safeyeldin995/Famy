import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PrimaryButton } from "@/components/famio/ui";
import { AuthHeading, AuthLayout } from "@/components/auth/AuthLayout";
import { useApp } from "@/lib/store";
import { otpService, normalizePhone } from "@/lib/otp/OtpService";
import { egyptPhoneInputDigits, isValidEgyptMobile } from "@/lib/otp/normalizePhone";
import { PhoneNumberField } from "@/components/famio/PhoneNumberField";
import { startPhoneOtpFlow, phoneOtpFlowErrorMessage } from "@/lib/otp/phoneOtpFlow";

export function Forgot({
  previewMode = false,
  backPath = "/login",
  otpPath = "/otp",
  signupPath = "/login",
  initialPhone = "",
}: {
  previewMode?: boolean;
  /** Back arrow target (online web uses `/online/login`). */
  backPath?: string;
  /** Where the code is entered (online web uses `/online/otp`). */
  otpPath?: string;
  /** «إنشاء حساب» when the number has no account (online web signs up from `/online/login`). */
  signupPath?: string;
  initialPhone?: string;
} = {}) {
  const [phone, setPhone] = useState(() => egyptPhoneInputDigits(initialPhone));
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [flowMismatchSignup, setFlowMismatchSignup] = useState(false);
  const nav = useNavigate();
  const { setProfile } = useApp();
  const { t, i18n } = useTranslation();
  const valid = isValidEgyptMobile(phone);

  const submit = async () => {
    if (previewMode || !valid || loading) return;
    setErrorMsg(null);
    setFlowMismatchSignup(false);
    const e164 = normalizePhone(phone);
    setLoading(true);
    const send = await startPhoneOtpFlow(e164, "reset", undefined, { languageCode: i18n.language });
    if (!send.ok) {
      setLoading(false);
      if (send.error === "flow_mismatch" && send.nextStep === "signup") {
        const m = t("auth.noAccount");
        setErrorMsg(m);
        setFlowMismatchSignup(true);
        toast.error(m, { duration: 8000 });
        return;
      }
      const m = phoneOtpFlowErrorMessage(
        send.error as Exclude<typeof send.error, "flow_mismatch">,
        t,
        send.retryAfter,
        send.firebaseAuthCode,
      );
      setErrorMsg(m);
      toast.error(m, { duration: 8000 });
      return;
    }
    setProfile({ phone: e164 });
    setLoading(false);
    nav({ to: otpPath });
  };

  return (
    <AuthLayout>
      <Link
        to={backPath}
        aria-label={t("common.back")}
        className="focus-ring -ms-1 mb-5 grid h-11 w-11 place-items-center rounded-full bg-[var(--site-soft)] text-[var(--site-ink)] ring-1 ring-[var(--site-line)]"
      >
        <ChevronLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
      </Link>
      <AuthHeading
        title={t("auth.forgotTitle", "Reset password")}
        subtitle={t(
          "auth.forgotBody",
          "Enter your phone. We'll send a verification code so you can set a new password.",
        )}
      />

      <div className="mt-6">
        <PhoneNumberField
          id="forgot-phone"
          label={t("auth.phoneNumber")}
          value={phone}
          onChange={setPhone}
        />
      </div>
      {errorMsg ? (
        <div className="mt-5 space-y-3 rounded-2xl bg-destructive/10 px-4 py-3">
          <p className="text-sm font-bold text-destructive">{errorMsg}</p>
          {flowMismatchSignup ? (
            <button
              type="button"
              onClick={() =>
                nav({
                  href: `${signupPath}?${new URLSearchParams({
                    mode: "signup",
                    phone: normalizePhone(phone),
                  }).toString()}`,
                })
              }
              className="focus-ring min-h-11 text-sm font-extrabold text-[var(--site-pink)]"
            >
              {t("auth.signUp")}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="mt-6">
        <PrimaryButton
          onClick={submit}
          disabled={!valid || loading}
          className="h-14 w-full rounded-full shadow-none"
        >
          {loading ? t("common.sending", "Sending…") : t("common.sendCode")}
        </PrimaryButton>
      </div>
    </AuthLayout>
  );
}
