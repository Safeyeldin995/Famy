import { readWithRetry } from "@shared/query/readPolicy";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Shield } from "lucide-react-native";
import { isAuthRetryableFetchError, type User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { isNetworkError } from "@/lib/networkError";
import { signOutOrClearLocal } from "@/lib/signOutSafe";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { AuthLabeledField, AuthPhoneField, AuthTextField } from "@/ui/auth/AuthFields";
import { ContactPhoneVerify } from "@/ui/auth/ContactPhoneVerify";
import { SignupGenderChoice } from "@/ui/auth/SignupGenderChoice";
import { normalizeAvatarStyle, type AvatarStyle } from "@shared/avatar/avatarStyle";
import { AppleMark, EmailMark, FacebookMark, GoogleMark } from "@/ui/auth/OAuthBrandMarks";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { ErrorBanner } from "@/ui/ErrorBanner";
import { ProgressSteps } from "@/ui/v2/ProgressSteps";
import { colors, radius, space } from "@/ui/theme";
import { headerBackIcon } from "@/ui/rtlNavigation";

function oauthProviderLabel(user: User | null, t: (k: string) => string): string | null {
  if (!user) return null;
  const provider = (user.app_metadata?.provider as string | undefined)?.toLowerCase();
  if (provider === "google") return t("oauth.signedInWithGoogle");
  if (provider === "apple") return t("oauth.signedInWithApple");
  if (provider === "facebook") return t("oauth.signedInWithFacebook");
  if (provider === "email") return t("oauth.signedInWithEmail");
  return null;
}

function OAuthProviderMark({ provider }: { provider?: string }) {
  const p = provider?.toLowerCase();
  if (p === "google") return <GoogleMark size={18} />;
  if (p === "facebook") return <FacebookMark size={18} />;
  if (p === "apple") return <AppleMark size={16} />;
  if (p === "email") return <EmailMark size={16} />;
  return <GoogleMark size={18} />;
}

/**
 * After Google/Apple/Facebook/email sign-in when the name is missing or
 * the mobile number is not confirmed by SMS code yet.
 */
export default function OAuthSetupScreen() {
  const { t, i18n } = useTranslation();
  // Opened from a booking: return there when done instead of going Home.
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();
  const BackIcon = headerBackIcon(i18n.language);
  const [user, setUser] = useState<User | null>(null);
  const [name, setName] = useState("");
  const [existingName, setExistingName] = useState("");
  const [existingPhone, setExistingPhone] = useState("");
  // «النوع» is asked once, while the account has none (sign-up by Google, Apple or Facebook).
  const [savedGender, setSavedGender] = useState<AvatarStyle | null>(null);
  const [gender, setGender] = useState<AvatarStyle | null>(null);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [booting, setBooting] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bootFailed, setBootFailed] = useState(false);
  const [bootOffline, setBootOffline] = useState(false);
  const [bootAttempt, setBootAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setBootFailed(false);
    (async () => {
      const {
        data: { user: u },
        error: userError,
      } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!u) {
        // A network failure is not a signed-out user: offer a retry instead of login.
        if (userError && isAuthRetryableFetchError(userError)) {
          setBootOffline(true);
          setBootFailed(true);
          setBooting(false);
          return;
        }
        router.replace("/login");
        return;
      }
      const { data: profile, error: profileError } = await readWithRetry(() =>
        supabase
          .from("profiles")
          .select("phone, full_name, phone_verified, avatar_style")
          .eq("id", u.id)
          .maybeSingle(),
      );
      if (cancelled) return;
      if (profileError) {
        setBootOffline(isNetworkError(profileError));
        setBootFailed(true);
        setBooting(false);
        return;
      }
      setUser(u);
      setSavedGender(normalizeAvatarStyle(profile?.avatar_style));
      const fullName = profile?.full_name?.trim() ?? "";
      // Not saved to the profile yet: Apple's name kept on the account (auth/oauth.ts).
      setName(fullName || String(u.user_metadata?.full_name ?? "").trim());
      setExistingName(fullName);
      setExistingPhone(profile?.phone?.trim() ?? "");
      setPhoneVerified(!!profile?.phone?.trim() && profile?.phone_verified !== false);
      setBooting(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [bootAttempt]);

  const nameValid = name.trim().length > 1;
  const needsGender = savedGender === null;
  const formValid = nameValid && (!needsGender || gender !== null);
  const providerLine = useMemo(() => oauthProviderLabel(user, t), [user, t]);
  const accountHint = useMemo(() => {
    const email = user?.email?.trim();
    if (providerLine && email) return `${providerLine} · ${email}`;
    return providerLine ?? email ?? "";
  }, [providerLine, user?.email]);

  const saveName = useCallback(async (): Promise<boolean> => {
    if (!formValid) return false;
    const update: { full_name?: string; avatar_style?: AvatarStyle } = {};
    if (name.trim() !== existingName) update.full_name = name.trim();
    if (needsGender && gender) update.avatar_style = gender;
    if (Object.keys(update).length === 0) return true;
    setSaving(true);
    setError(null);
    const {
      data: { user: u },
    } = await supabase.auth.getUser();
    if (!u) {
      setSaving(false);
      router.replace("/login");
      return false;
    }
    const { error: nameError } = await supabase.from("profiles").update(update).eq("id", u.id);
    setSaving(false);
    if (nameError) {
      setError(t("common.tryAgain"));
      return false;
    }
    setExistingName(name.trim());
    if (update.avatar_style) setSavedGender(update.avatar_style);
    return true;
  }, [existingName, formValid, gender, name, needsGender, t]);

  const goHome = useCallback(() => {
    if (returnTo === "back" && router.canGoBack()) router.back();
    else router.replace("/home");
  }, [returnTo]);

  if (booting) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.brand} />
          <Text tone="muted">{t("common.loading")}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (bootFailed) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text tone="danger">
            {t(bootOffline ? "auth.otpOffline" : "common.somethingWentWrong")}
          </Text>
          <Button
            label={t("common.retry")}
            variant="secondary"
            onPress={() => {
              setBooting(true);
              setBootAttempt((n) => n + 1);
            }}
          />
          <Button
            label={t("profile.logout")}
            variant="secondary"
            onPress={() => {
              void signOutOrClearLocal().then(() => router.replace("/login"));
            }}
          />
        </View>
      </SafeAreaView>
    );
  }

  const phoneStep = !phoneVerified;

  return (
    <KeyboardFormScreen
      contentContainerStyle={styles.content}
      footer={
        phoneVerified ? (
          <Button
            label={t("common.continue")}
            onPress={async () => {
              if (await saveName()) goHome();
            }}
            loading={saving}
            disabled={!formValid}
          />
        ) : undefined
      }
    >
      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
          onPress={() => {
            if (router.canGoBack()) router.back();
            // Right after sign-in nothing is underneath: Back means another account.
            else void signOutOrClearLocal().then(() => router.replace("/login"));
          }}
          style={styles.backBtn}
        >
          <BackIcon size={20} color={colors.ink} />
        </Pressable>
        <ProgressSteps step={phoneStep ? 1 : 2} total={2} accentColor={colors.brand} />
      </View>

      {accountHint ? (
        <View style={styles.accountChip}>
          <OAuthProviderMark provider={user?.app_metadata?.provider as string | undefined} />
          <Text size="caption" style={{ flex: 1 }}>
            {accountHint}
          </Text>
        </View>
      ) : null}

      {phoneStep ? (
        <>
          <Text size="display" weight="bold">
            {t("auth.addPhoneTitle")}
          </Text>
          <Text tone="muted">{t("auth.addPhoneBody")}</Text>
          {!existingName ? (
            <AuthLabeledField label={t("setup.name")}>
              <AuthTextField
                value={name}
                onChangeText={setName}
                autoComplete="name"
                placeholder={t("setup.namePlaceholder")}
              />
            </AuthLabeledField>
          ) : null}
          {needsGender ? (
            <SignupGenderChoice value={gender} onChange={setGender} disabled={saving} />
          ) : null}
          {error ? <ErrorBanner>{error}</ErrorBanner> : null}
          <ContactPhoneVerify
            initialPhone={existingPhone}
            canStart={formValid && !saving}
            beforeSend={saveName}
            onVerified={goHome}
            note={
              <View style={styles.privacyRow}>
                <Shield size={18} color={colors.success} />
                <Text size="caption" tone="muted" style={{ flex: 1 }}>
                  {t("auth.addPhonePrivacy")}
                </Text>
              </View>
            }
          />
        </>
      ) : (
        <>
          <Text size="hero" weight="heavy">
            {t("setup.title")}
          </Text>
          <Text tone="muted">{t("auth.signUpSubtitle")}</Text>
          <AuthLabeledField label={t("setup.name")}>
            <AuthTextField
              value={name}
              onChangeText={setName}
              autoComplete="name"
              placeholder={t("setup.namePlaceholder")}
            />
          </AuthLabeledField>
          {needsGender ? (
            <SignupGenderChoice value={gender} onChange={setGender} disabled={saving} />
          ) : null}
          <AuthLabeledField label={t("auth.phoneNumber")}>
            <AuthPhoneField value={existingPhone} onChangeText={() => {}} editable={false} />
          </AuthLabeledField>
          {error ? <ErrorBanner>{error}</ErrorBanner> : null}
        </>
      )}
    </KeyboardFormScreen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.xxl, gap: space.lg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 56,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface2,
    alignItems: "center",
    justifyContent: "center",
  },
  accountChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    alignSelf: "flex-start",
    backgroundColor: colors.surface2,
    borderRadius: radius.iconTile,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  privacyRow: { flexDirection: "row", gap: space.sm, alignItems: "flex-start" },
});
