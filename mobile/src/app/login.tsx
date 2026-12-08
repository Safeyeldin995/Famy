import wordmark from "@/assets/images/famy-wordmark.png";
import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import * as AppleAuthentication from "expo-apple-authentication";
import { useTranslation } from "react-i18next";
import Svg, { Path } from "react-native-svg";
import { isValidEgyptMobile, normalizePhoneE164 } from "@shared/otp/normalizePhone";
import { interpretSignupSendForLoginPhoneContinue } from "@shared/auth/loginPhoneContinue";
import {
  phoneOtpFlowErrorMessage,
  startPhoneOtpFlow,
  type PhoneOtpFlowError,
} from "@/lib/auth/phoneOtpFlow";
import { authEmailForPhone } from "@shared/auth/authEmail";
import type { OAuthProvider } from "@shared/auth/oauthShared";
import { supabase } from "@/lib/supabase";
import {
  enabledMobileOAuthProviders,
  resolvePostMobileOAuthRoute,
  showAppleSignInOnMobile,
  signInWithAppleNative,
  signInWithMobileOAuthBrowser,
} from "@/lib/auth/oauth";
import { mobileEmailAuthEnabled } from "@/lib/auth/emailAuthEnabled";
import {
  mobileAppleSignInReadyFromExtra,
  showMobileOAuthProvider,
} from "@/lib/auth/mobileOAuthVisibility";
import Constants from "expo-constants";
import { logAuthFailure } from "@/lib/auth/authDiagnostics";
import {
  consumePendingLoginNoticeKey,
  handleUserBannedSession,
  isUserBannedAuthError,
} from "@/lib/auth/bannedAccountSession";
import { replaceAfterLoginNavigation } from "@/lib/afterLoginNavigation";
import { customerLandingPath, resolveWorkspace } from "@/lib/session";
import { AuthLabeledField, AuthPasswordField, AuthPhoneField } from "@/ui/auth/AuthFields";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { ErrorBanner } from "@/ui/ErrorBanner";
import { colors, radius, space } from "@/ui/theme";

type Role = "customer" | "provider";
type Step = "phone" | "password";

export default function Login() {
  const params = useLocalSearchParams<{ mode?: string; phone?: string }>();
  const { t } = useTranslation();
  const [role, setRole] = useState<Role>(params.mode === "signup" ? "provider" : "customer");
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const oauthProviders = enabledMobileOAuthProviders();
  const extra = Constants.expoConfig?.extra as { appleSignInReady?: boolean | string } | undefined;
  const appleSignInReady = mobileAppleSignInReadyFromExtra(extra ?? {});
  const googleOAuth = showMobileOAuthProvider({
    provider: "google",
    enabledProviders: oauthProviders,
    appleSignInReady,
  });
  const facebookOAuth = showMobileOAuthProvider({
    provider: "facebook",
    enabledProviders: oauthProviders,
    appleSignInReady,
  });
  const appleNativeOAuth =
    showAppleSignInOnMobile() &&
    showMobileOAuthProvider({ provider: "apple", enabledProviders: oauthProviders, appleSignInReady });
  const appleBrowserOAuth =
    Platform.OS === "android" &&
    oauthProviders.includes("apple") &&
    appleSignInReady &&
    showMobileOAuthProvider({ provider: "apple", enabledProviders: oauthProviders, appleSignInReady });
  const emailAuthOn = mobileEmailAuthEnabled();
  const anyOAuthButton = googleOAuth || facebookOAuth || appleNativeOAuth || appleBrowserOAuth;
  const showOAuth =
    role === "customer" && step === "phone" && (anyOAuthButton || emailAuthOn);

  useEffect(() => {
    const noticeKey = consumePendingLoginNoticeKey();
    if (noticeKey) setError(t(noticeKey));
  }, [t]);

  useEffect(() => {
    if (typeof params.phone === "string" && params.phone.length > 0) {
      setPhone(params.phone);
    }
    if (params.mode === "signup") {
      setRole("provider");
    }
  }, [params.mode, params.phone]);

  const phoneValid = isValidEgyptMobile(phone);

  const resetPhoneStep = () => {
    setStep("phone");
    setPassword("");
    setError(null);
  };

  const signIn = async () => {
    if (!phoneValid || !password || loading) return;
    setError(null);
    setLoading(true);
    const e164 = normalizePhoneE164(phone);
    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: authEmailForPhone(e164),
      password,
    });
    if (authError || !data.user) {
      setLoading(false);
      logAuthFailure("sign_in", authError?.code ?? (authError ? "sign_in_failed" : "no_user"));
      if (authError && isUserBannedAuthError(authError)) {
        await handleUserBannedSession();
        return;
      }
      setError(t("auth.invalidCredentials"));
      return;
    }
    const { workspace, roles } = await resolveWorkspace(data.user.id);
    setLoading(false);
    if (role === "provider" && !roles.includes("provider")) {
      logAuthFailure("sign_in", "no_provider_role");
      setError(t("auth.noProviderAccount"));
      return;
    }
    if (workspace === "admin") {
      router.replace("/workspace-on-web");
      return;
    }
    if (workspace === "provider") {
      await replaceAfterLoginNavigation(workspace, "/dashboard");
      return;
    }
    await replaceAfterLoginNavigation(workspace, await customerLandingPath(data.user.id));
  };

  const continueWithPhone = async () => {
    if (!phoneValid || loading) return;
    setError(null);
    setLoading(true);
    const e164 = normalizePhoneE164(phone);
    const send = await startPhoneOtpFlow(e164, "signup", role);
    setLoading(false);
    const interpreted = interpretSignupSendForLoginPhoneContinue(
      send.ok
        ? { ok: true }
        : {
            ok: false,
            error: send.error,
            nextStep: send.nextStep,
            retryAfter: send.retryAfter,
            firebaseAuthCode: send.firebaseAuthCode,
          },
    );
    if (interpreted.kind === "flow_mismatch_signup") {
      setError(t("auth.noAccount"));
      return;
    }
    if (interpreted.kind === "registered") {
      setStep("password");
      return;
    }
    if (interpreted.kind === "proceed_signup_otp") {
      router.push({ pathname: "/otp", params: { purpose: "signup", phone: e164, role } });
      return;
    }
    if (!send.ok) {
      logAuthFailure("signup_send", send.error);
    }
    setError(
      phoneOtpFlowErrorMessage(
        interpreted.error as PhoneOtpFlowError,
        t,
        interpreted.retryAfter,
        interpreted.firebaseAuthCode,
      ),
    );
  };

  const finishOAuth = async () => {
    const route = await resolvePostMobileOAuthRoute();
    if (route.kind === "setup") {
      router.replace("/oauth-setup");
      return;
    }
    if (route.kind === "web_admin") {
      router.replace("/workspace-on-web");
      return;
    }
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      router.replace(route.path as "/home");
      return;
    }
    const { workspace } = await resolveWorkspace(user.id);
    if (workspace === "admin") {
      router.replace("/workspace-on-web");
      return;
    }
    const defaultPath = workspace === "provider" ? "/dashboard" : (route.path as string);
    await replaceAfterLoginNavigation(workspace, defaultPath);
  };

  const runOAuth = async (provider: OAuthProvider, action: () => Promise<void>) => {
    if (oauthLoading || loading) return;
    setError(null);
    setOauthLoading(provider);
    try {
      await action();
      await finishOAuth();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg !== "OAUTH_CANCELLED") {
        logAuthFailure("oauth", msg || "oauth_failed");
        setError(t("oauth.failedBody"));
      }
    } finally {
      setOauthLoading(null);
    }
  };

  const primaryFooter =
    step === "password" ? (
      <Button
        testID="auth-sign-in"
        label={t("auth.signIn")}
        onPress={signIn}
        loading={loading}
        disabled={!phoneValid || !password || oauthLoading !== null}
      />
    ) : (
      <Button
        testID="auth-continue"
        label={t("auth.continue")}
        loading={loading}
        disabled={!phoneValid || oauthLoading !== null}
        onPress={continueWithPhone}
      />
    );

  const providerMode = role === "provider";

  return (
    <KeyboardFormScreen contentContainerStyle={styles.content} footer={primaryFooter}>
      <Image
        source={wordmark}
        style={styles.wordmark}
        contentFit="contain"
        accessibilityLabel={t("common.appName")}
      />

      {providerMode ? (
        <View style={{ gap: space.sm }}>
          <Text size="hero" weight="heavy">
            {t("auth.providerSignupTitle")}
          </Text>
          <Text tone="muted">{t("auth.signUpSubtitle")}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("auth.backToCustomerLogin")}
            onPress={() => {
              setRole("customer");
              resetPhoneStep();
            }}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text size="sm" weight="heavy" tone="brand">
              {t("auth.backToCustomerLogin")}
            </Text>
          </Pressable>
          <Text size="sm" tone="muted">
            {t("auth.providerNote")}
          </Text>
        </View>
      ) : step === "password" ? (
        <View style={{ gap: space.sm }}>
          <Text size="hero" weight="heavy">
            {t("auth.welcomeBack")}
          </Text>
          <Text tone="muted">{t("auth.signInSubtitle")}</Text>
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          <Text size="display" weight="bold">
            {t("auth.welcomeTitle")}
          </Text>
          <Text tone="muted">{t("auth.welcomeBody")}</Text>
        </View>
      )}

      <AuthLabeledField label={t("auth.phoneNumber")}>
        <AuthPhoneField
          value={phone}
          onChangeText={(value) => {
            setPhone(value);
            if (step === "password") resetPhoneStep();
          }}
        />
      </AuthLabeledField>

      {step === "password" ? (
        <AuthLabeledField
          label={t("auth.password")}
          labelAccessory={
            <Pressable onPress={() => router.push("/forgot-password")} hitSlop={12}>
              <Text size="sm" weight="heavy" tone="brand">
                {t("auth.forgot")}
              </Text>
            </Pressable>
          }
        >
          <AuthPasswordField
            value={password}
            onChangeText={setPassword}
            showPassword={showPw}
            onToggleShow={() => setShowPw((v) => !v)}
            showPasswordLabel={t("auth.showPassword")}
            hidePasswordLabel={t("auth.hidePassword")}
            autoComplete="current-password"
            textContentType="password"
            testID="auth-password-input"
            placeholder="••••••••"
            onSubmitEditing={signIn}
          />
        </AuthLabeledField>
      ) : null}

      {error ? <ErrorBanner>{error}</ErrorBanner> : null}

      {showOAuth ? (
        <View style={{ gap: space.md }}>
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text size="sm" weight="bold" tone="muted">
              {t("oauth.or")}
            </Text>
            <View style={styles.dividerLine} />
          </View>
          {googleOAuth ? (
            <Pressable
              testID="auth-google"
              accessibilityRole="button"
              disabled={loading || oauthLoading !== null}
              onPress={() => runOAuth("google", () => signInWithMobileOAuthBrowser("google"))}
              style={({ pressed }) => [
                styles.oauthBtn,
                styles.oauthGoogle,
                pressed && styles.oauthPressed,
                (loading || oauthLoading !== null) && styles.oauthDisabled,
              ]}
            >
              <GoogleMark />
              <Text weight="heavy">
                {oauthLoading === "google"
                  ? t("oauth.redirectingGoogle")
                  : t("oauth.continueWithGoogle")}
              </Text>
            </Pressable>
          ) : null}
          {facebookOAuth ? (
            <Pressable
              testID="auth-facebook"
              accessibilityRole="button"
              disabled={loading || oauthLoading !== null}
              onPress={() => runOAuth("facebook", () => signInWithMobileOAuthBrowser("facebook"))}
              style={({ pressed }) => [
                styles.oauthBtn,
                styles.oauthGoogle,
                pressed && styles.oauthPressed,
                (loading || oauthLoading !== null) && styles.oauthDisabled,
              ]}
            >
              <FacebookMark />
              <Text weight="heavy">
                {oauthLoading === "facebook"
                  ? t("oauth.redirectingFacebook")
                  : t("oauth.continueWithFacebook")}
              </Text>
            </Pressable>
          ) : null}
          {appleNativeOAuth ? (
            <AppleAuthentication.AppleAuthenticationButton
              testID="auth-apple"
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={radius.lg}
              style={styles.appleBtn}
              onPress={() => runOAuth("apple", signInWithAppleNative)}
            />
          ) : appleBrowserOAuth ? (
            <Pressable
              testID="auth-apple"
              accessibilityRole="button"
              disabled={loading || oauthLoading !== null}
              onPress={() => runOAuth("apple", () => signInWithMobileOAuthBrowser("apple"))}
              style={({ pressed }) => [
                styles.oauthBtn,
                styles.oauthApple,
                pressed && styles.oauthPressed,
                (loading || oauthLoading !== null) && styles.oauthDisabled,
              ]}
            >
              <AppleMark color={colors.paymentMarkForeground} />
              <Text weight="heavy" style={{ color: colors.paymentMarkForeground }}>
                {oauthLoading === "apple"
                  ? t("oauth.redirectingApple")
                  : t("oauth.continueWithApple")}
              </Text>
            </Pressable>
          ) : null}
          {emailAuthOn ? (
            <Pressable
              testID="auth-email"
              accessibilityRole="button"
              disabled={loading || oauthLoading !== null}
              onPress={() => router.push("/email-login")}
              style={({ pressed }) => [
                styles.oauthBtn,
                styles.oauthGoogle,
                pressed && styles.oauthPressed,
                (loading || oauthLoading !== null) && styles.oauthDisabled,
              ]}
            >
              <Text weight="heavy">{t("auth.email.continueWithEmail")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {!providerMode && step === "phone" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("auth.providerSignupLink")}
          onPress={() => {
            setRole("provider");
            resetPhoneStep();
          }}
          style={styles.providerLink}
        >
          <Text size="sm" weight="heavy" tone="brand" style={{ textAlign: "center" }}>
            {t("auth.providerSignupLink")}
          </Text>
        </Pressable>
      ) : null}

      {!providerMode && step === "phone" ? (
        <Button
          variant="secondary"
          label={t("guest.browse")}
          onPress={() => router.push("/guest")}
          style={{ marginTop: space.md }}
        />
      ) : null}

      {providerMode && step === "phone" ? (
        <View style={styles.termsRow}>
          <Text size="xs" tone="muted" style={{ textAlign: "center" }}>
            {t("auth.terms")}{" "}
            <Text
              size="xs"
              weight="heavy"
              tone="brand"
              onPress={() => router.push({ pathname: "/content/[key]", params: { key: "terms" } })}
            >
              {t("auth.termsLink")}
            </Text>{" "}
            {t("auth.and")}{" "}
            <Text
              size="xs"
              weight="heavy"
              tone="brand"
              onPress={() =>
                router.push({ pathname: "/content/[key]", params: { key: "privacy" } })
              }
            >
              {t("auth.privacyLink")}
            </Text>
          </Text>
        </View>
      ) : null}
    </KeyboardFormScreen>
  );
}

function GoogleMark() {
  return (
    <Svg width={20} height={20} viewBox="0 0 48 48" accessibilityRole="image">
      <Path
        fill={colors.brandGoogleYellow}
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <Path
        fill={colors.brandGoogleRed}
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <Path
        fill={colors.brandGoogleGreen}
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <Path
        fill={colors.brandGoogleBlue}
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </Svg>
  );
}

function FacebookMark() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityRole="image">
      <Path
        fill={colors.brandFacebook}
        d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07c0 6.02 4.39 11.01 10.13 11.91v-8.42H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.23 2.68.23v2.95h-1.51c-1.49 0-1.95.92-1.95 1.87v2.24h3.32l-.53 3.49h-2.79v8.42C19.61 23.08 24 18.09 24 12.07z"
      />
    </Svg>
  );
}

function AppleMark({ color = colors.foreground }: { color?: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityRole="image">
      <Path
        fill={color}
        d="M17.05 20.28c-.98.95-2.05 1.88-3.08 1.88-1.02 0-1.31-.63-2.42-.63-1.11 0-1.45.64-2.43.66-1 .02-1.76-.93-2.74-1.88C4.25 17.2 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.03-.02 2 .69 2.65.69.63 0 1.81-.85 3.06-.73.52.02 1.98.21 2.92 1.58-.08.05-1.74 1.02-1.72 2.98.03 2.36 2.06 3.15 2.09 3.17-.02.06-.32 1.11-1.05 2.18zM12.03 7.25c.57-.69 1.03-1.65.92-2.61-.89.04-1.96.59-2.6 1.33-.53.61-1 1.58-.88 2.51.93.07 1.88-.47 2.56-1.23z"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.xxl, gap: space.xxl, paddingBottom: space.xxxl + space.lg },
  wordmark: { width: 120, height: 38, alignSelf: "flex-start" },
  dividerRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  oauthBtn: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
  },
  oauthGoogle: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  oauthApple: { backgroundColor: colors.oauthAppleBackground },
  oauthPressed: { opacity: 0.92 },
  oauthDisabled: { opacity: 0.6 },
  appleBtn: { width: "100%", height: 48 },
  providerLink: {
    marginTop: space.md,
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: space.sm,
  },
  termsRow: { marginTop: space.sm },
});
