import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import * as Linking from "expo-linking";
import { useTranslation } from "react-i18next";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";
import { resolvePostMobileOAuthRoute } from "@/lib/auth/oauth";
import { replaceAfterLoginNavigation } from "@/lib/afterLoginNavigation";
import { customerLandingPath, resolveWorkspace } from "@/lib/session";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";

/** Handles OAuth and email-confirmation links (universal link or famy://auth/callback). */
export default function AuthCallbackScreen() {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const initial = await Linking.getInitialURL();
      const url = initial ?? (await new Promise<string | null>((resolve) => {
        const sub = Linking.addEventListener("url", (e) => {
          sub.remove();
          resolve(e.url);
        });
        setTimeout(() => {
          sub.remove();
          resolve(null);
        }, 500);
      }));
      if (cancelled) return;
      if (url?.includes("code=") || url?.includes("access_token")) {
        const { error } = await supabase.auth.exchangeCodeForSession(url);
        if (error) {
          setFailed(true);
          return;
        }
      }
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setFailed(true);
        return;
      }
      const route = await resolvePostMobileOAuthRoute();
      if (cancelled) return;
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
      const defaultPath =
        workspace === "provider" ? "/dashboard" : await customerLandingPath(user.id);
      await replaceAfterLoginNavigation(workspace, defaultPath);
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      {failed ? (
        <View style={styles.center}>
          <Text size="lg" weight="heavy">
            {t("oauth.failedTitle")}
          </Text>
          <Text tone="muted">{t("oauth.failedBody")}</Text>
          <Button label={t("oauth.backToLogin")} onPress={() => router.replace("/login")} />
        </View>
      ) : (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brand} />
          <Text tone="muted">{t("oauth.signingIn")}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.xxl },
});