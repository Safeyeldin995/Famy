import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Clock, MessageSquare } from "lucide-react-native";
import { shouldAbandonOtpOnExpiry } from "@/lib/cacheInvalidation";
import { formatOtpExpiryClock, formatOtpSecondsDuration } from "@/lib/auth/otpCountdown";
import { fetchMobileOtpContext } from "@/lib/auth/mobileOtpApi";
import {
  setPendingLoginNoticeKey,
  setPendingLoginNoticeLiteral,
} from "@/lib/auth/bannedAccountSession";
import { readOtpFlowPhone } from "@/lib/auth/mobileOtpFlowPhone";
import { logAuthFailure } from "@/lib/auth/authDiagnostics";
import {
  abandonPhoneOtpFlow,
  completeNativeFirebaseAutoVerification,
  phoneOtpFlowErrorMessage,
  recoverNativeFirebaseOtpSession,
  resendPhoneOtpFlow,
  shouldAutoResendFirebaseOtpOnMount,
  verifyPhoneOtpCode,
  verifyPhoneOtpWithFirebase,
  type PhoneOtpFlowError,
} from "@/lib/auth/phoneOtpFlow";
import {
  hasNativeFirebasePhoneSession,
  subscribeNativeFirebasePhoneAutoVerify,
} from "@/lib/auth/firebasePhone";
import { Button } from "@/ui/Button";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { OtpCodeInput } from "@/ui/OtpCodeInput";
import { Text } from "@/ui/Text";
import { ErrorBanner } from "@/ui/ErrorBanner";
import { colors, fonts, radius, space } from "@/ui/theme";

type OtpContext = {
  maskedPhone: string;
  purpose: "signup" | "reset";
  role?: "customer" | "provider";
  otpExpiresIn: number;
  resendAvailableIn: number;
  delivery: "firebase" | "server";
};

function leaveOtp(contextPurpose: OtpContext["purpose"] | undefined) {
  router.replace(contextPurpose === "reset" ? "/forgot-password" : "/login");
}

export default function OtpScreen() {
  const params = useLocalSearchParams<{ purpose?: string; phone?: string }>();
  const { t, i18n } = useTranslation();
  const inputFont = (i18n.language === "en" ? fonts.en : fonts.ar).bold;
  const [context, setContext] = useState<OtpContext | null>(null);
  const [phoneE164, setPhoneE164] = useState("");
  const [loadingContext, setLoadingContext] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const [otpExpiresIn, setOtpExpiresIn] = useState(0);
  const [resendAvailableIn, setResendAvailableIn] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [recoveringSession, setRecoveringSession] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verifyLock = useRef(false);
  const recoveryAttempted = useRef(false);
  const paramPhone = typeof params.phone === "string" ? params.phone : "";

  // Offline or a dropped request must never leave «جار التحميل…» on screen forever (issue 796).
  const [contextFailed, setContextFailed] = useState(false);
  const [contextAttempt, setContextAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let res: Awaited<ReturnType<typeof fetchMobileOtpContext>>;
      try {
        res = await fetchMobileOtpContext();
      } catch {
        if (cancelled) return;
        setContextFailed(true);
        return;
      }
      if (cancelled) return;
      if (!res.ok && res.status === 0) {
        setContextFailed(true);
        return;
      }
      setContextFailed(false);
      setLoadingContext(false);
      if (
        !res.ok ||
        !res.data ||
        typeof res.data !== "object" ||
        !(res.data as { ok?: boolean }).ok
      ) {
        setPendingLoginNoticeKey("auth.sessionExpired");
        router.replace(params.purpose === "reset" ? "/forgot-password" : "/login");
        return;
      }
      const ctx = res.data as OtpContext & { ok: true };
      setContext(ctx);
      setOtpExpiresIn(ctx.otpExpiresIn);
      setResendAvailableIn(ctx.resendAvailableIn);
      const stored = paramPhone || (await readOtpFlowPhone()) || "";
      setPhoneE164(stored);
    })();
    return () => {
      cancelled = true;
    };
  }, [paramPhone, params.purpose, contextAttempt]);

  useEffect(() => {
    const id = setInterval(() => {
      setOtpExpiresIn((v) => Math.max(0, v - 1));
      setResendAvailableIn((v) => Math.max(0, v - 1));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (
      !shouldAbandonOtpOnExpiry({
        otpExpiresIn,
        loadingContext,
        verifying: loading || verifyLock.current,
        resending,
      })
    ) {
      return;
    }
    void abandonPhoneOtpFlow().then(() => {
      // The notice must live on the screen we go to, not on this one that is being removed.
      setPendingLoginNoticeKey("auth.otpExpiredStartAgain");
      router.replace(context?.purpose === "reset" ? "/forgot-password" : "/login");
    });
  }, [context?.purpose, loading, loadingContext, otpExpiresIn, resending, t]);

  const finishVerified = () => {
    verifyLock.current = false;
    router.replace("/set-password");
  };

  const verify = async (value: string) => {
    if (value.length !== 6 || loading || verifyLock.current || !context) return;
    verifyLock.current = true;
    setLoading(true);
    setError(null);
    try {
      const res =
        context.delivery === "firebase"
          ? await verifyPhoneOtpWithFirebase(value, phoneE164)
          : await verifyPhoneOtpCode(value);
      if (!res.ok) {
        logAuthFailure("otp_verify", res.error);
        if (res.error === "flow_mismatch") {
          setPendingLoginNoticeKey(
            res.nextStep === "signup" ? "auth.verifyUseSignup" : "auth.verifyUseSignin",
          );
          router.replace("/login");
          return;
        }
        if (res.error === "firebase_session_lost") {
          setError(phoneOtpFlowErrorMessage("firebase_session_lost", t));
          setCode(["", "", "", "", "", ""]);
          recoveryAttempted.current = false;
          return;
        }
        if (res.error === "network_error") {
          setError(t("auth.otpOffline"));
          return;
        }
        if (res.error === "server_error") {
          setError(t("auth.verifyServerError"));
          return;
        }
        if (res.error === "rate_limited") {
          setError(t("auth.verifyRateLimited"));
          return;
        }
        if (res.error === "session_expired") {
          setPendingLoginNoticeKey("auth.sessionExpired");
          setCode(["", "", "", "", "", ""]);
          void abandonPhoneOtpFlow().then(() => {
            router.replace(context?.purpose === "reset" ? "/forgot-password" : "/login");
          });
          return;
        }
        if (res.error === "code_expired" || res.error === "max_attempts") {
          setError(t(res.error === "code_expired" ? "auth.codeExpired" : "auth.codeMaxAttempts"));
          setCode(["", "", "", "", "", ""]);
          return;
        }
        setError(t("auth.invalidCode"));
        setCode(["", "", "", "", "", ""]);
        return;
      }
      finishVerified();
    } catch {
      setError(t("auth.otpOffline"));
    } finally {
      setLoading(false);
      verifyLock.current = false;
    }
  };

  useEffect(() => {
    if (!context || context.delivery !== "firebase" || loadingContext || !phoneE164) return;
    return subscribeNativeFirebasePhoneAutoVerify(async () => {
      if (verifyLock.current || loading) return;
      verifyLock.current = true;
      setLoading(true);
      setError(null);
      try {
        const res = await completeNativeFirebaseAutoVerification(phoneE164);
        if (!res.ok) {
          logAuthFailure("otp_auto_verify", res.error);
          if (res.error === "network_error") setError(t("auth.otpOffline"));
          return;
        }
        finishVerified();
      } catch {
        setError(t("auth.otpOffline"));
      } finally {
        setLoading(false);
        verifyLock.current = false;
      }
    });
  }, [context, loading, loadingContext, phoneE164, t]);

  useEffect(() => {
    if (
      !context ||
      context.delivery !== "firebase" ||
      loadingContext ||
      recoveryAttempted.current
    ) {
      return;
    }
    if (!phoneE164) {
      setError(t("auth.sessionExpired"));
      return;
    }
    if (!shouldAutoResendFirebaseOtpOnMount(hasNativeFirebasePhoneSession(), resendAvailableIn)) {
      return;
    }
    recoveryAttempted.current = true;
    let cancelled = false;
    void (async () => {
      setRecoveringSession(true);
      setError(null);
      let recovered: Awaited<ReturnType<typeof recoverNativeFirebaseOtpSession>>;
      try {
        recovered = await recoverNativeFirebaseOtpSession(phoneE164);
      } catch {
        if (!cancelled) {
          setRecoveringSession(false);
          setError(t("auth.otpOffline"));
        }
        return;
      }
      if (cancelled) return;
      setRecoveringSession(false);
      if (!recovered.ok) {
        logAuthFailure("otp_recover", recovered.error);
        setError(
          phoneOtpFlowErrorMessage(
            recovered.error as PhoneOtpFlowError,
            t,
            recovered.retryAfter,
            recovered.firebaseAuthCode,
          ),
        );
        if (recovered.flowAbandoned) {
          const recoverMsg = phoneOtpFlowErrorMessage(
            recovered.error as PhoneOtpFlowError,
            t,
            recovered.retryAfter,
            recovered.firebaseAuthCode,
          );
          setPendingLoginNoticeLiteral(recoverMsg);
          router.replace(context.purpose === "reset" ? "/forgot-password" : "/login");
        }
        if (recovered.retryAfter) setResendAvailableIn(recovered.retryAfter);
        return;
      }
      setResendAvailableIn((prev) => (prev > 0 ? prev : 0));
    })();
    return () => {
      cancelled = true;
    };
  }, [context, loadingContext, phoneE164, resendAvailableIn, t]);

  const resend = async () => {
    if (!context || resendAvailableIn > 0 || resending || loading) return;
    if (context.delivery === "firebase" && !phoneE164) {
      setPendingLoginNoticeKey("auth.sessionExpired");
      router.replace(context.purpose === "reset" ? "/forgot-password" : "/login");
      return;
    }
    setResending(true);
    setError(null);
    recoveryAttempted.current = true;
    let res: Awaited<ReturnType<typeof resendPhoneOtpFlow>>;
    try {
      res = await resendPhoneOtpFlow(phoneE164);
    } catch {
      setError(t("auth.otpOffline"));
      return;
    } finally {
      setResending(false);
    }
    if (!res.ok) {
      logAuthFailure("otp_resend", res.error);
      if (res.error === "flow_mismatch") {
        setPendingLoginNoticeKey(
          res.nextStep === "signup" ? "auth.noAccount" : "auth.alreadyRegistered",
        );
        router.replace(res.nextStep === "signup" ? "/forgot-password" : "/login");
        return;
      }
      const msg = phoneOtpFlowErrorMessage(
        res.error as PhoneOtpFlowError,
        t,
        res.retryAfter,
        res.firebaseAuthCode,
      );
      if (res.flowAbandoned) {
        setPendingLoginNoticeLiteral(msg);
        router.replace(context.purpose === "reset" ? "/forgot-password" : "/login");
        return;
      }
      setError(msg);
      if (res.retryAfter) setResendAvailableIn(res.retryAfter);
      return;
    }
    setResendAvailableIn(res.retryAfter ?? 30);
    setOtpExpiresIn(5 * 60);
  };

  if (contextFailed) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={[styles.center, { gap: 12, paddingHorizontal: 24 }]}>
          <Text weight="bold" style={{ textAlign: "center" }}>
            {t("auth.otpOffline")}
          </Text>
          <Button
            label={t("common.retry")}
            onPress={() => {
              setContextFailed(false);
              setContextAttempt((n) => n + 1);
            }}
          />
          <Button
            variant="secondary"
            label={t("auth.otpChangeNumber")}
            onPress={() =>
              router.replace(params.purpose === "reset" ? "/forgot-password" : "/login")
            }
          />
        </View>
      </SafeAreaView>
    );
  }

  if (loadingContext || !context) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text tone="muted">{t("auth.otpLoading")}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const title =
    context.purpose === "reset" ? t("auth.resetVerifyTitle") : t("auth.signupVerifyTitle");
  const body = context.purpose === "reset" ? t("auth.resetVerifyBody") : t("auth.signupVerifyBody");

  const changePhone = async () => {
    // One tap only: a slow network used to let repeated taps stack several screens.
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    // Don't keep the user waiting on the server; the flow also expires on its own.
    await Promise.race([
      abandonPhoneOtpFlow().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    router.replace(context.purpose === "reset" ? "/forgot-password" : "/login");
  };

  const rtl = i18n.language === "ar";
  const BackIcon = rtl ? ArrowRight : ArrowLeft;

  return (
    <KeyboardFormScreen
      style={styles.safe}
      contentContainerStyle={styles.content}
      footer={
        <Button
          testID="auth-verify"
          label={loading ? t("common.verifying") : t("common.verify")}
          onPress={() => verify(code.join(""))}
          loading={loading}
          disabled={code.join("").length !== 6 || recoveringSession}
        />
      }
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.back")}
        onPress={() => leaveOtp(context.purpose)}
        style={styles.back}
      >
        <BackIcon size={22} color={colors.foreground} />
      </Pressable>
      <View style={styles.iconTile} accessible={false}>
        <MessageSquare size={34} color={colors.brand} />
      </View>
      <View style={{ gap: space.xs }}>
        <Text size="display" weight="bold">
          {title}
        </Text>
        <Text tone="muted">{body}</Text>
        <View style={styles.phoneRow}>
          <Text weight="heavy" style={styles.ltr}>
            {context.maskedPhone}
          </Text>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t("auth.changePhone")}
            disabled={leaving}
            onPress={() => void changePhone()}
            hitSlop={12}
            style={styles.changeLink}
          >
            <Text weight="bold" tone="brand">
              {t("auth.otpChange")}
            </Text>
          </Pressable>
        </View>
      </View>

      {recoveringSession ? (
        <Text size="sm" tone="muted">
          {t("common.sending")}
        </Text>
      ) : null}

      <OtpCodeInput
        value={code}
        onChange={setCode}
        onComplete={verify}
        disabled={loading || recoveringSession}
        invalid={!!error}
        inputFont={inputFont}
      />

      <View style={styles.timerRow}>
        <Clock size={16} color={colors.muted} />
        <Text size="sm" tone="muted">
          {otpExpiresIn > 0
            ? t("auth.codeExpiresIn", { time: formatOtpExpiryClock(otpExpiresIn) })
            : t("auth.sessionExpired")}
        </Text>
      </View>

      {error ? <ErrorBanner>{error}</ErrorBanner> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          resendAvailableIn > 0
            ? t("auth.resendIn", { time: formatOtpSecondsDuration(resendAvailableIn, t) })
            : t("auth.resend")
        }
        onPress={resend}
        disabled={resendAvailableIn > 0 || resending || recoveringSession}
        hitSlop={12}
        style={{ alignSelf: "center" }}
      >
        <Text
          size="sm"
          weight="heavy"
          tone={resendAvailableIn > 0 ? "muted" : "brand"}
          style={{ textAlign: "center" }}
        >
          {resendAvailableIn > 0
            ? t("auth.resendIn", { time: formatOtpSecondsDuration(resendAvailableIn, t) })
            : t("auth.resend")}
        </Text>
      </Pressable>
    </KeyboardFormScreen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  content: { padding: space.xl, gap: space.lg, alignItems: "stretch" },
  back: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  ltr: { direction: "ltr" },
  iconTile: {
    width: 72,
    height: 72,
    borderRadius: radius.tile,
    backgroundColor: colors.brandTint,
    alignItems: "center",
    justifyContent: "center",
  },
  phoneRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  changeLink: { minHeight: 44, minWidth: 44, justifyContent: "center" },
  timerRow: { flexDirection: "row", alignItems: "center", gap: space.xs, justifyContent: "center" },
});
