import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { supabase } from "@/lib/supabase";
import { KeyboardFormScreen } from "@/ui/KeyboardFormScreen";
import { AuthLabeledField, AuthTextField } from "@/ui/auth/AuthFields";
import { ContactPhoneVerify } from "@/ui/auth/ContactPhoneVerify";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { ErrorBanner } from "@/ui/ErrorBanner";
import { colors, space } from "@/ui/theme";

/**
 * After Google/Apple sign-in (or on the next login) when the name is missing or
 * the mobile number is not confirmed by SMS code yet.
 */
export default function OAuthSetupScreen() {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [existingName, setExistingName] = useState("");
  const [existingPhone, setExistingPhone] = useState("");
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [booting, setBooting] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.replace("/login");
        return;
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("phone, full_name, phone_verified")
        .eq("id", user.id)
        .maybeSingle();
      if (cancelled) return;
      const fullName = profile?.full_name?.trim() ?? "";
      setName(fullName);
      setExistingName(fullName);
      setExistingPhone(profile?.phone?.trim() ?? "");
      setPhoneVerified(!!profile?.phone?.trim() && profile?.phone_verified !== false);
      setBooting(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const nameValid = name.trim().length > 1;

  const saveName = useCallback(async (): Promise<boolean> => {
    if (!nameValid) return false;
    if (name.trim() === existingName) return true;
    setSaving(true);
    setError(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      router.replace("/login");
      return false;
    }
    const { error: nameError } = await supabase
      .from("profiles")
      .update({ full_name: name.trim() })
      .eq("id", user.id);
    setSaving(false);
    if (nameError) {
      setError(t("common.tryAgain"));
      return false;
    }
    setExistingName(name.trim());
    return true;
  }, [existingName, name, nameValid, t]);

  const goHome = useCallback(() => {
    router.replace("/home");
  }, []);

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
            disabled={!nameValid}
          />
        ) : existingName ? (
          <Button label={t("phoneVerify.later")} variant="ghost" onPress={goHome} />
        ) : undefined
      }
    >
      <Text size="hero" weight="heavy">
        {phoneVerified ? t("setup.title") : t("phoneVerify.title")}
      </Text>
      <Text tone="muted">{phoneVerified ? t("auth.signUpSubtitle") : t("phoneVerify.lead")}</Text>

      <AuthLabeledField label={t("setup.name")}>
        <AuthTextField
          value={name}
          onChangeText={setName}
          autoComplete="name"
          placeholder={t("setup.namePlaceholder")}
        />
      </AuthLabeledField>

      {error ? <ErrorBanner>{error}</ErrorBanner> : null}

      {phoneVerified ? null : (
        <ContactPhoneVerify
          initialPhone={existingPhone}
          canStart={nameValid && !saving}
          beforeSend={saveName}
          onVerified={goHome}
        />
      )}
    </KeyboardFormScreen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.xxl, gap: space.lg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md },
});
