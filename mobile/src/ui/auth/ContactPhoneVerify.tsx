import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  egyptMobileE164,
  egyptMobileNationalDigits,
  formatEgyptPhoneInternationalDisplay,
} from "@shared/otp/normalizePhone";
import { formatOtpSecondsDuration } from "@/lib/auth/otpCountdown";
import { subscribeNativeFirebasePhoneAutoVerify } from "@/lib/auth/firebasePhone";
import {
  confirmContactPhoneCode,
  contactPhoneErrorMessage,
  startContactPhoneVerification,
  submitContactPhoneProof,
  type ContactPhoneDelivery,
} from "@/lib/auth/contactPhoneVerify";
import { AuthLabeledField, AuthPhoneField } from "@/ui/auth/AuthFields";
import { Button } from "@/ui/Button";
import { ErrorBanner } from "@/ui/ErrorBanner";
import { OtpCodeInput } from "@/ui/OtpCodeInput";
import { Text } from "@/ui/Text";
import { space } from "@/ui/theme";

const emptyCode = () => ["", "", "", "", "", ""];

type Props = {
  initialPhone?: string;
  canStart?: boolean;
  beforeSend?: () => Promise<boolean>;
  /** Shown under the number field instead of the default explanation. */
  note?: ReactNode;
  onVerified: () => void | Promise<void>;
};

/**
 * One screen to confirm a mobile number: type it, get a 6-digit code by SMS,
 * type it. On Android the code can be read automatically.
 */
export function ContactPhoneVerify({
  initialPhone = "",
  canStart = true,
  beforeSend,
  note,
  onVerified,
}: Props) {
  const { t } = useTranslation();
  const [phone, setPhone] = useState(initialPhone);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<ContactPhoneDelivery>("server");
  const [code, setCode] = useState<string[]>(emptyCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [triedSend, setTriedSend] = useState(false);
  const [phoneTakenNational, setPhoneTakenNational] = useState<string | null>(null);
  const verifying = useRef(false);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  // Android can confirm the SMS by itself: use that token straight away.
  useEffect(() => {
    if (!sentTo || delivery !== "firebase") return;
    return subscribeNativeFirebasePhoneAutoVerify((idToken) => {
      if (verifying.current) return;
      verifying.current = true;
      setBusy(true);
      void submitContactPhoneProof(sentTo, { idToken })
        .then(async (res) => {
          if (res.ok) await onVerified();
          else setError(contactPhoneErrorMessage(t, res.error));
        })
        .finally(() => {
          verifying.current = false;
          setBusy(false);
        });
    });
  }, [sentTo, delivery, onVerified, t]);

  const phoneE164 = egyptMobileE164(phone);

  const send = async () => {
    setTriedSend(true);
    if (!phoneE164 || busy || !canStart) return;
    setBusy(true);
    setError(null);
    try {
      if (beforeSend && !(await beforeSend())) return;
      const res = await startContactPhoneVerification(phoneE164);
      if (!res.ok) {
        if (res.error === "phone_taken") {
          setPhoneTakenNational(egyptMobileNationalDigits(phone) ?? phone);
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
    if (!sentTo || value.length !== 6 || verifying.current) return;
    verifying.current = true;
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
      verifying.current = false;
      setBusy(false);
    }
  };

  if (!sentTo) {
    return (
      <View style={styles.stack} testID="contact-phone-verify">
        <AuthLabeledField label={t("auth.phoneNumber")}>
          <AuthPhoneField
            value={phone}
            onChangeText={setPhone}
            showValidation={triedSend}
            testID="contact-phone-input"
          />
        </AuthLabeledField>
        {note ?? (
          <Text size="sm" tone="muted">
            {t("phoneVerify.why")}
          </Text>
        )}
        {error ? <ErrorBanner>{error}</ErrorBanner> : null}
        {phoneTakenNational ? (
          <Button
            label={t("phoneVerify.signInWithThisNumber")}
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/login", params: { phone: phoneTakenNational } })
            }
            testID="contact-phone-sign-in"
          />
        ) : null}
        <Button
          label={busy ? t("phoneVerify.sending") : t("phoneVerify.sendCode")}
          onPress={send}
          loading={busy}
          disabled={!canStart}
          testID="contact-phone-send"
        />
      </View>
    );
  }

  const joined = code.join("");
  return (
    <View style={styles.stack} testID="contact-phone-verify-code">
      <Text size="lg" weight="heavy">
        {t("phoneVerify.codeTitle")}
      </Text>
      <Text tone="muted">
        {t("phoneVerify.codeSentTo")}{" "}
        <Text weight="heavy">{formatEgyptPhoneInternationalDisplay(sentTo)}</Text>
      </Text>
      <OtpCodeInput
        value={code}
        onChange={setCode}
        onComplete={verify}
        disabled={busy}
        invalid={!!error}
      />
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      <Button
        label={busy ? t("phoneVerify.checking") : t("phoneVerify.confirm")}
        onPress={() => verify(joined)}
        loading={busy}
        disabled={joined.length !== 6}
        testID="contact-phone-confirm"
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          resendIn > 0
            ? t("phoneVerify.resendIn", { time: formatOtpSecondsDuration(resendIn, t) })
            : t("phoneVerify.resend")
        }
        onPress={send}
        disabled={busy || resendIn > 0}
        hitSlop={12}
        style={styles.link}
      >
        <Text size="sm" weight="heavy" tone={resendIn > 0 ? "muted" : "brand"}>
          {resendIn > 0
            ? t("phoneVerify.resendIn", { time: formatOtpSecondsDuration(resendIn, t) })
            : t("phoneVerify.resend")}
        </Text>
      </Pressable>
      <Button
        label={t("phoneVerify.changeNumber")}
        variant="ghost"
        disabled={busy}
        onPress={() => {
          setSentTo(null);
          setError(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  link: { minHeight: 44, justifyContent: "center", alignItems: "center" },
});
