import { openLegalPage } from "@/lib/legalLinks";
import wordmark from "@/assets/images/famy-wordmark.png";
import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import * as AppleAuthentication from "expo-apple-authentication";
import { useTranslation } from "react-i18next";
import { isValidEgyptMobile, normalizePhoneE164 } from "@shared/otp/normalizePhone";
import { interpretSignupSendForLoginPhoneContinue } from "@shared/auth/loginPhoneContinue";
import {
  phoneOtpFlowErrorMessage,
  startPhoneOtpFlow,
  type PhoneOtpFlowError,
} from "@/lib/auth/phoneOtpFlow";
import { authEmailForPhone } from "@shared/auth/authEmail";
import type { OAuthProvider } from "@shared/auth/oauthShared";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import {
  enabledMobileOAuthProviders,
  resolvePostMobileOAuthRoute,
  showAppleSignInOnMobile,
  signInWithAppleNative,
  signInWithMobileOAuthBrowser,
} from "@/lib/auth/oauth";
import { OAuthCallbackError } from "@/lib/auth/oauthCallbackUrl";
import { claimPostOAuthNavigation } from "@/lib/auth/oauthCallbackSession";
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
import {
  leaveSignIn,
  openStartIfSignedIn,
  replaceAfterLoginNavigation,
} from "@/lib/afterLoginNavigation";
import { customerLandingPath, resolveWorkspace } from "@/lib/session";
import { AuthLabeledField, AuthPasswordField, AuthPhoneField } from "@/ui/auth/AuthFields";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { ErrorBanner } from "@/ui/ErrorBanner";
import { applyDirection, saveLanguage } from "@/lib/i18n";
import { reloadApp } from "@/lib/reloadApp";
import { Languages } from "lucide-react-native";
import { AppleMark, EmailMark, FacebookMark, GoogleMark } from "@/ui/auth/OAuthBrandMarks";
import { colors, radius, space } from "@/ui/theme";

type Role = "customer" | "provider";
type Step = "phone" | "password";

export default function Login() {
  const params = useLocalSearchParams<{ mode?: string; phone?: string; as?: string }>();
  const { t, i18n } = useTranslation();
  const ar = i18n.language === "ar";
  const [role, setRole] = useState<Role>(params.as === "provider" ? "provider" : "customer");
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
    showMobileOAuthProvider({
      provider: "apple",
      enabledProviders: oauthProviders,
      appleSignInReady,
    });
  const appleBrowserOAuth =
    Platform.OS === "android" &&
    oauthProviders.includes("apple") &&
    appleSignInReady &&
    showMobileOAuthProvider({
      provider: "apple",
      enabledProviders: oauthProviders,
      appleSignInReady,
    });
  const emailAuthOn = mobileEmailAuthEnabled();
  const anyOAuthButton = googleOAuth || facebookOAuth || appleNativeOAuth || appleBrowserOAuth;
  const showOAuth = role === "customer" && step === "phone" && (anyOAuthButton || emailAuthOn);

  useEffect(() => {
    const noticeKey = consumePendingLoginNoticeKey();
    if (noticeKey) setError(t(noticeKey));
  }, [t]);

  useEffect(() => {
    if (typeof params.phone === "string" && params.phone.length > 0) {
      setPhone(params.phone);
    }
    if (params.as === "provider") {
      setRole("provider");
    }
  }, [params.as, params.phone]);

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
    let result: Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>;
    try {
      result = await supabase.auth.signInWithPassword({
        email: authEmailForPhone(e164),
        password,
      });
    } catch {
      setLoading(false);
      setError(t("auth.otpOffline"));
      return;
    }
    const { data, error: authError } = result;
    if (authError || !data.user) {
      setLoading(false);
      logAuthFailure("sign_in", authError?.code ?? (authError ? "sign_in_failed" : "no_user"));
      if (authError && isAuthRetryableFetchError(authError)) {
        setError(t("auth.otpOffline"));
        return;
      }
      if (authError && isUserBannedAuthError(authError)) {
        await handleUserBannedSession();
        return;
      }
      setError(t("auth.invalidCredentials"));
      return;
    }
    let resolved: Awaited<ReturnType<typeof resolveWorkspace>>;
    try {
      resolved = await resolveWorkspace(data.user.id);
    } catch {
      setLoading(false);
      setError(t("auth.otpOffline"));
      return;
    }
    const { workspace, roles } = resolved;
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
    let landing: Awaited<ReturnType<typeof customerLandingPath>>;
    try {
      landing = await customerLandingPath(data.user.id);
    } catch {
      setError(t("auth.otpOffline"));
      return;
    }
    await replaceAfterLoginNavigation(workspace, landing);
  };

  const continueWithPhone = async () => {
    if (!phoneValid || loading) return;
    setError(null);
    setLoading(true);
    const e164 = normalizePhoneE164(phone);
    let send: Awaited<ReturnType<typeof startPhoneOtpFlow>>;
    try {
      send = await startPhoneOtpFlow(e164, "signup", role);
    } catch {
      setError(t("auth.otpOffline"));
      return;
    } finally {
      setLoading(false);
    }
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
    // On Android the callback screen handles the same redirect: only one moves on.
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (accessToken && !claimPostOAuthNavigation(accessToken)) return;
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
    if (workspace === "admin") {
      leaveSignIn("/workspace-on-web");
      return;
    }
    const defaultPath = workspace === "provider" ? "/dashboard" : (route.path as string);
    await replaceAfterLoginNavigation(workspace, defaultPath);
  };

  const runOAuth = async (provider: OAuthProvider, action: () => Promise<void>) => {
    if (oauthLoading || loading) return;
    setError(null);
    setOauthLoading(provider);
    let signedIn = false;
    try {
      await action();
      signedIn = true;
      await finishOAuth();
    } catch (e) {
      if (signedIn && (await openStartIfSignedIn().catch(() => false))) return;
      const msg = e instanceof Error ? e.message : "";
      if (msg !== "OAUTH_CANCELLED") {
        logAuthFailure("oauth", msg || "oauth_failed");
        setError(t(e instanceof OAuthCallbackError ? e.messageKey : "oauth.failedBody"));
      }
    } finally {
      setOauthLoading(null);
    }
  };

  const primaryAction =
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

  const switchLanguage = async () => {
    const next = ar ? "en" : "ar";
    await saveLanguage(next);
    await i18n.changeLanguage(next);
    if (applyDirection(next)) await reloadApp();
  };

  return (
    <KeyboardFormScreen contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.side} />
        <Image
          source={wordmark}
          style={styles.wordmark}
          contentFit="contain"
          accessibilityLabel={t("common.appName")}
        />
        <View style={[styles.side, { alignItems: "flex-end" }]}>
          {!providerMode && step === "phone" ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(ar ? "common.switchToEnglish" : "common.switchToArabic")}
              onPress={() => void switchLanguage()}
              testID="login-language"
              style={styles.language}
            >
              <Languages size={14} color={colors.foreground} />
              <Text size="xs" weight="heavy">
                {t(ar ? "common.langShortEn" : "common.langShortAr")}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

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

      <View style={{ gap: space.md }}>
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
        {primaryAction}
      </View>

      {showOAuth ? (
        <View style={{ gap: space.md }}>
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text size="sm" weight="bold" tone="muted">
              {t("oauth.orContinueWith")}
            </Text>
            <View style={styles.dividerLine} />
          </View>
          <View style={{ gap: space.sm }}>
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
                cornerRadius={radius.pill}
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
                <EmailMark />
                <Text weight="heavy">{t("auth.email.continueWithEmail")}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {!providerMode && step === "phone" ? (
        <View style={styles.footerLinks}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("guest.browse")}
            onPress={() => router.push("/guest")}
            style={styles.footerLinkHit}
          >
            <Text size="label" weight="bold" tone="link">
              {t("guest.browse")}
            </Text>
          </Pressable>
          <Text tone="muted">|</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("auth.providerSignupLink")}
            onPress={() => {
              setRole("provider");
              resetPhoneStep();
            }}
            style={styles.footerLinkHit}
          >
            <Text size="label" weight="bold" tone="link">
              {t("auth.providerSignupLink")}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {step === "phone" ? (
        <View style={styles.termsRow}>
          <Text size="xs" tone="muted" style={{ textAlign: "center" }}>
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
        </View>
      ) : null}
    </KeyboardFormScreen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.xxl, gap: space.xxl, paddingBottom: space.xxxl + space.lg },
  header: { flexDirection: "row", alignItems: "center", gap: space.sm },
  side: { flex: 1 },
  language: {
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  wordmark: { width: 120, height: 40 },
  dividerRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  oauthBtn: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
  },
  oauthRow: { flexDirection: "row", gap: space.sm },
  oauthHalf: { flex: 1 },
  oauthGoogle: {
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  oauthSecondary: {
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  oauthApple: { backgroundColor: colors.oauthAppleBackground },
  oauthPressed: { opacity: 0.92 },
  oauthDisabled: { opacity: 0.6 },
  appleBtn: { width: "100%", height: 54 },
  footerLinks: {
    marginTop: "auto",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.lg,
  },
  footerLinkHit: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.sm },
  termsRow: { marginTop: space.sm },
});
