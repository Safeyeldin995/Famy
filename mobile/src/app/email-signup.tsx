import { useState } from "react";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { isPasswordValid, isValidEmail } from "@shared/auth/emailAuthCore";
import { passwordRuleErrorKey } from "@shared/auth/passwordRule";
import {
  customerEmailAuthErrorKey,
  EMAIL_PASSWORD_MIN_LENGTH,
  signUpCustomerWithEmailMobile,
} from "@/lib/auth/customerEmailAuth";
import { openLegalPage } from "@/lib/legalLinks";
import { AuthLabeledField, AuthPasswordField, AuthTextField } from "@/ui/auth/AuthFields";
import { SignupGenderChoice } from "@/ui/auth/SignupGenderChoice";
import type { AvatarStyle } from "@shared/avatar/avatarStyle";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { ErrorBanner } from "@/ui/ErrorBanner";

export default function EmailSignupScreen() {
  const { t, i18n } = useTranslation();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [gender, setGender] = useState<AvatarStyle | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const valid =
    fullName.trim().length > 1 &&
    gender !== null &&
    isValidEmail(email) &&
    isPasswordValid(password);

  const submit = async () => {
    if (!valid || loading || !gender) return;
    setLoading(true);
    setError(null);
    const res = await signUpCustomerWithEmailMobile({
      email,
      password,
      fullName,
      avatarStyle: gender,
    });
    setLoading(false);
    if (!res.ok) {
      setError(t(customerEmailAuthErrorKey(res.error)));
      return;
    }
    if (res.needsConfirmation) setSent(true);
    else router.replace("/oauth-setup");
  };

  if (sent) {
    return (
      <KeyboardFormScreen>
        <Text size="hero" weight="heavy">
          {t("auth.email.checkEmailTitle")}
        </Text>
        <Text tone="muted">{t("auth.email.checkEmailBody")}</Text>
        <Button label={t("auth.email.backToSignIn")} onPress={() => router.replace("/email-login")} />
      </KeyboardFormScreen>
    );
  }

  return (
    <KeyboardFormScreen
      footer={
        <Button label={t("auth.signUp")} onPress={submit} loading={loading} disabled={!valid} />
      }
    >
      <Text size="hero" weight="heavy">
        {t("auth.email.signUpTitle")}
      </Text>
      <AuthLabeledField label={t("setup.name")}>
        <AuthTextField value={fullName} onChangeText={setFullName} autoComplete="name" />
      </AuthLabeledField>
      <SignupGenderChoice value={gender} onChange={setGender} disabled={loading} />
      <AuthLabeledField label={t("auth.email.fieldLabel")}>
        <AuthTextField
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />
      </AuthLabeledField>
      <AuthLabeledField label={t("auth.password")}>
        <AuthPasswordField
          value={password}
          onChangeText={setPassword}
          showPassword={showPw}
          onToggleShow={() => setShowPw((v) => !v)}
          showPasswordLabel={t("auth.showPassword")}
          hidePasswordLabel={t("auth.hidePassword")}
          autoComplete="new-password"
        />
      </AuthLabeledField>
      <Text size="sm" tone="muted">
        {t("auth.email.passwordRule", { min: EMAIL_PASSWORD_MIN_LENGTH })}
      </Text>
      {passwordRuleErrorKey(password) ? (
        <Text size="sm" weight="bold" tone="danger">
          {t(passwordRuleErrorKey(password) as string)}
        </Text>
      ) : null}
      <Text size="xs" tone="muted">
        {t("auth.terms")}{" "}
        <Text
          size="xs"
          weight="heavy"
          tone="brand"
          onPress={() => openLegalPage("/terms", i18n.language)}
        >
          {t("auth.termsLink")}
        </Text>{" "}
        {t("auth.and")}{" "}
        <Text
          size="xs"
          weight="heavy"
          tone="brand"
          onPress={() => openLegalPage("/privacy", i18n.language)}
        >
          {t("auth.privacyLink")}
        </Text>
      </Text>
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
    </KeyboardFormScreen>
  );
}