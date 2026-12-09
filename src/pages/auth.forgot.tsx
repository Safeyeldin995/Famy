import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PhoneFrame, PrimaryButton, TopBar } from "@/components/famio/ui";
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
    <PhoneFrame bg="bg-background">
      <TopBar back={{ to: backPath }} transparent />
      <div className="px-6 pt-2">
        <h1 className="text-[26px] font-black leading-tight tracking-tight text-foreground">
          {t("auth.forgotTitle", "Reset password")}
        </h1>
        <p className="mt-2 text-sm font-semibold leading-relaxed text-muted-foreground">
          {t(
            "auth.forgotBody",
            "Enter your phone. We'll send a verification code so you can set a new password.",
          )}
        </p>
      </div>

      <div className="flex-1 px-5 pt-6">
        <PhoneNumberField
          id="forgot-phone"
          label={t("auth.phoneNumber")}
          value={phone}
          onChange={setPhone}
        />
      </div>
      <div className="safe-bottom p-5">
        {errorMsg ? (
          <div className="mb-4 space-y-3 px-1">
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
                className="focus-ring text-sm font-extrabold text-brand"
              >
                {t("auth.signUp")}
              </button>
            ) : null}
          </div>
        ) : null}
        <PrimaryButton onClick={submit} disabled={!valid || loading} className="shadow-float h-14">
          {loading ? t("common.sending", "Sending…") : t("common.sendCode")}
        </PrimaryButton>
      </div>
    </PhoneFrame>
  );
}
