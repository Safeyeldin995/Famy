import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isValidEmail } from "@shared/auth/emailAuthCore";
import {
  customerEmailAuthErrorKey,
  sendCustomerPasswordResetEmailMobile,
} from "@/lib/auth/customerEmailAuth";
import { AuthLabeledField, AuthTextField } from "@/ui/auth/AuthFields";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { ErrorBanner } from "@/ui/ErrorBanner";

export default function EmailForgotPasswordScreen() {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (!isValidEmail(email) || loading) return;
    setLoading(true);
    setError(null);
    const res = await sendCustomerPasswordResetEmailMobile(email);
    setLoading(false);
    if (!res.ok) {
      setError(t(customerEmailAuthErrorKey(res.error)));
      return;
    }
    setSent(true);
  };

  return (
    <KeyboardFormScreen
      footer={
        sent ? undefined : (
          <Button
            label={t("auth.email.sendResetLink")}
            onPress={submit}
            loading={loading}
            disabled={!isValidEmail(email)}
          />
        )
      }
    >
      <Text size="hero" weight="heavy">
        {t("auth.email.forgotTitle")}
      </Text>
      <Text tone="muted">{sent ? t("auth.email.forgotSent") : t("auth.email.forgotLead")}</Text>
      {!sent ? (
        <AuthLabeledField label={t("auth.email.fieldLabel")}>
          <AuthTextField
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
        </AuthLabeledField>
      ) : null}
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
    </KeyboardFormScreen>
  );
}