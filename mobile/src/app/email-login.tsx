import { useState } from "react";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { isValidEmail } from "@shared/auth/emailAuthCore";
import {
  customerEmailAuthErrorKey,
  EMAIL_PASSWORD_MIN_LENGTH,
  signInCustomerWithEmailMobile,
} from "@/lib/auth/customerEmailAuth";
import { resolvePostMobileOAuthRoute } from "@/lib/auth/oauth";
import {
  leaveSignIn,
  openStartIfSignedIn,
  replaceAfterLoginNavigation,
} from "@/lib/afterLoginNavigation";
import { customerLandingPath, resolveWorkspace } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { AuthLabeledField, AuthPasswordField, AuthTextField } from "@/ui/auth/AuthFields";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { ErrorBanner } from "@/ui/ErrorBanner";
import { space } from "@/ui/theme";

export default function EmailLoginScreen() {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = isValidEmail(email) && password.length >= 1;

  const submit = async () => {
    if (!valid || loading) return;
    setLoading(true);
    setError(null);
    const res = await signInCustomerWithEmailMobile(email, password);
    if (!res.ok) {
      setLoading(false);
      setError(t(customerEmailAuthErrorKey(res.error)));
      return;
    }
    try {
      const route = await resolvePostMobileOAuthRoute();
      if (route.kind === "setup") {
        leaveSignIn("/oauth-setup");
        return;
      }
      if (route.kind === "web_admin") {
        leaveSignIn("/workspace-on-web");
        return;
      }
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        leaveSignIn(route.path as "/home");
        return;
      }
      const { workspace } = await resolveWorkspace(user.id);
      const defaultPath =
        workspace === "provider" ? "/dashboard" : await customerLandingPath(user.id);
      await replaceAfterLoginNavigation(workspace, defaultPath);
    } catch {
      if (!(await openStartIfSignedIn().catch(() => false))) setError(t("auth.otpOffline"));
    } finally {
      // Busy until the next screen is chosen: a second tap would sign in twice.
      setLoading(false);
    }
  };

  return (
    <KeyboardFormScreen
      footer={
        <Button label={t("auth.signIn")} onPress={submit} loading={loading} disabled={!valid} />
      }
    >
      <Text size="hero" weight="heavy">
        {t("auth.email.signInTitle")}
      </Text>
      <Text tone="muted">{t("auth.email.signInLead")}</Text>
      <AuthLabeledField label={t("auth.email.fieldLabel")}>
        <AuthTextField
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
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
          autoComplete="current-password"
        />
      </AuthLabeledField>
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      <Button
        variant="ghost"
        label={t("auth.forgot")}
        onPress={() => router.push("/email-forgot-password")}
        style={{ marginTop: space.sm }}
      />
    </KeyboardFormScreen>
  );
}
