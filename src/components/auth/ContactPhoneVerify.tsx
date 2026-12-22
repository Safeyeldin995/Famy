import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { PrimaryButton } from "@/components/famio/ui";
import { PhoneNumberField } from "@/components/famio/PhoneNumberField";
import { OtpCodeInput } from "@/components/auth/OtpCodeInput";
import { OTP_LENGTH } from "@/components/auth/otpCodeInputLogic";
import {
  egyptMobileNationalDigits,
  formatEgyptPhoneInternationalDisplay,
} from "@/lib/otp/normalizePhone";
import { formatOtpSecondsDuration } from "@/lib/auth/otpCountdown";
import {
  confirmContactPhoneCode,
  contactPhoneErrorMessage,
  startContactPhoneVerification,
  type ContactPhoneDelivery,
} from "@/lib/otp/contactPhoneFlow";

type Props = {
  /** National digits already known (e.g. an unverified contact phone). */
  initialPhone?: string;
  /** Extra check before sending the code (e.g. the name field is filled). */
  canStart?: boolean;
  /** Runs before the code is sent; return false to stop. */
  beforeSend?: () => Promise<boolean>;
  onVerified: () => void | Promise<void>;
  sendLabel?: string;
  /**
   * «سجل الدخول بهذا الرقم» when the number already has an account. Online web
   * signs out first and opens `/online/login`; without it the link opens `/login`.
   */
  onSignInWithPhone?: (nationalDigits: string) => void | Promise<void>;
};

const emptyCode = () => Array.from({ length: OTP_LENGTH }, () => "");

/**
 * One screen to confirm a mobile number: type the number, get a 6-digit code by
 * SMS, type it (or paste it). Resend unlocks after a countdown.
 */
export function ContactPhoneVerify({
  initialPhone = "",
  canStart = true,
  beforeSend,
  onVerified,
  sendLabel,
  onSignInWithPhone,
}: Props) {
  const { t, i18n } = useTranslation();
  const [phone, setPhone] = useState(initialPhone);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<ContactPhoneDelivery>("server");
  const [code, setCode] = useState<string[]>(emptyCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [triedSend, setTriedSend] = useState(false);
  const [phoneTakenNational, setPhoneTakenNational] = useState<string | null>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const digits = egyptMobileNationalDigits(phone);
  const phoneE164 = digits ? `+20${digits}` : null;

  const send = async () => {
    setTriedSend(true);
    if (!phoneE164 || busy || !canStart) return;
    setBusy(true);
    setError(null);
    try {
      if (beforeSend && !(await beforeSend())) return;
      const res = await startContactPhoneVerification(phoneE164, i18n.language);
      if (!res.ok) {
        if (res.error === "phone_taken" && digits) {
          setPhoneTakenNational(digits);
        } else {
          setPhoneTakenNational(null);
        }
        setError(contactPhoneErrorMessage(t, res.error, res.retryAfter, res.firebaseAuthCode));
        return;
      }
      setPhoneTakenNational(null);
      setDelivery(res.delivery);
      setSentTo(phoneE164);
      setCode(emptyCode());
      setResendIn(res.retryAfter > 0 ? res.retryAfter : 30);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    if (!sentTo || busy || value.length !== OTP_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      const res = await confirmContactPhoneCode(sentTo, value, delivery);
      if (!res.ok) {
        setError(contactPhoneErrorMessage(t, res.error));
        if (res.error === "invalid_code") setCode(emptyCode());
        if (res.error === "session_lost") setSentTo(null);
        return;
      }
      await onVerified();
    } finally {
      setBusy(false);
    }
  };

  if (!sentTo) {
    return (
      <div className="space-y-4" data-testid="contact-phone-verify">
        <PhoneNumberField
          id="contact-phone-verify-number"
          label={t("oauth.phoneLabel")}
          value={phone}
          onChange={setPhone}
          hint={t("phoneVerify.why")}
          showValidation={triedSend}
          onEnter={() => void send()}
        />
        {error ? (
          <p role="alert" className="text-pro-14 font-bold text-destructive">
            {error}
          </p>
        ) : null}
        {phoneTakenNational && onSignInWithPhone ? (
          <button
            type="button"
            onClick={() => void onSignInWithPhone(phoneTakenNational)}
            className="focus-ring flex h-12 w-full items-center justify-center rounded-2xl border border-border bg-white text-pro-14 font-extrabold text-foreground"
            data-testid="contact-phone-sign-in"
          >
            {t("phoneVerify.signInWithThisNumber")}
          </button>
        ) : phoneTakenNational ? (
          <Link
            to="/login"
            search={{ phone: phoneTakenNational }}
            className="focus-ring flex h-12 w-full items-center justify-center rounded-2xl border border-border bg-white text-pro-14 font-extrabold text-foreground"
            data-testid="contact-phone-sign-in"
          >
            {t("phoneVerify.signInWithThisNumber")}
          </Link>
        ) : null}
        <PrimaryButton
          type="button"
          onClick={() => void send()}
          disabled={busy || !canStart}
          className="h-12 w-full"
          data-testid="contact-phone-send"
        >
          {busy ? t("phoneVerify.sending") : (sendLabel ?? t("phoneVerify.sendCode"))}
        </PrimaryButton>
      </div>
    );
  }

  const joined = code.join("");
  return (
    <div className="space-y-4" data-testid="contact-phone-verify-code">
      <div>
        <p className="text-pro-16 font-extrabold">{t("phoneVerify.codeTitle")}</p>
        <p className="mt-1 text-pro-14 text-muted-foreground">
          {t("phoneVerify.codeSentTo")}{" "}
          <span dir="ltr" className="font-bold text-foreground">
            {formatEgyptPhoneInternationalDisplay(sentTo)}
          </span>
        </p>
      </div>
      <OtpCodeInput
        value={code}
        onChange={setCode}
        onComplete={(value) => void verify(value)}
        disabled={busy}
        invalid={!!error}
      />
      {error ? (
        <p role="alert" className="text-center text-pro-14 font-bold text-destructive">
          {error}
        </p>
      ) : null}
      <PrimaryButton
        type="button"
        onClick={() => void verify(joined)}
        disabled={busy || joined.length !== OTP_LENGTH}
        className="h-12 w-full"
        data-testid="contact-phone-confirm"
      >
        {busy ? t("phoneVerify.checking") : t("phoneVerify.confirm")}
      </PrimaryButton>
      <div className="flex flex-wrap items-center justify-between gap-2 text-pro-14">
        <button
          type="button"
          className="min-h-11 font-bold text-brand-text disabled:text-muted-foreground"
          disabled={busy || resendIn > 0}
          onClick={() => void send()}
        >
          {resendIn > 0 ? t("phoneVerify.resendIn", { time: formatOtpSecondsDuration(resendIn, t) }) : t("phoneVerify.resend")}
        </button>
        <button
          type="button"
          className="min-h-11 font-bold text-muted-foreground"
          disabled={busy}
          onClick={() => {
            setSentTo(null);
            setError(null);
          }}
        >
          {t("phoneVerify.changeNumber")}
        </button>
      </div>
    </div>
  );
}
